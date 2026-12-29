import { hasherJetonCallback } from "../orangeMoney.js";
import { adaptateurNotificationCommande, TABLE_COMMANDES, TABLE_JOURNAL } from "./commandes.js";
import { evaluerReponseFournisseur } from "./evaluation.js";

// Traitement des notifications (webhooks) SIGNÉES d'un fournisseur de paiement qui n'est PAS Orange direct (celui-ci garde son traitement,
// src/lib/webhookOrange.js, inchangé). Règles :
//
//   1. une notification n'est qu'un DÉCLENCHEUR : « payée » ne vient jamais du contenu reçu. Le statut est redemandé au fournisseur
//      (verifierPaiement) et jugé face à la commande : référence, montant ET devise ;
//   2. authentification : signature du fournisseur OBLIGATOIRE, contrôlée sur le corps brut avant toute lecture ;
//   3. la notification désigne une transaction, pas notre commande : on retrouve la commande en demandant au fournisseur quelle session
//      de paiement porte cette transaction ;
//   4. idempotence : journal (clé UNIQUE) écrit AVANT le traitement, et transition de la commande atomique ;
//   5. réponses : 200 = reçu, 4xx = refus définitif, 5xx = problème passager (le fournisseur réessaie) ;
//   6. aucune valeur sensible (secret, signature, corps brut) dans les journaux d'exécution.
//
// `adaptateur` : { nom, fournisseurId, verifierSignature(corpsBrut, entetes), lireNotification(evenement, entetes) →
//   { statut, transactionId, montantXof?, devise? } ou null, lireSession(sessionId) → { transactionId }, verifierPaiement(commande, dependances) }.

const COMMANDES_EXAMINEES_MAX = 20;
const reponse = (statut, corps) => (corps === undefined ? new Response(null, { status: statut }) : new Response(JSON.stringify(corps), { status: statut, headers: { "content-type": "application/json" } }));
const accepte = () => reponse(200, { recu: true });
const refusDefinitif = (statut, message) => reponse(statut, { error: message });
const problemePassager = (statut = 503) => reponse(statut, { error: "Indisponible, réessayez." });
export const STATUT_PAIEMENT_EN_DOUBLE = "DOUBLE_PAIEMENT";

async function alerteReelle(...args) {
  try {
    const { captureCriticalPaymentError } = await import("@/lib/sentryAlert");
    captureCriticalPaymentError(...args);
  } catch {
    console.error("[Webhook paiement] alerte :", ...args);
  }
}

async function retirerJournal(admin, cle) {
  try {
    await admin.from(TABLE_JOURNAL).delete().eq("idempotency_key", cle);
  } catch (erreur) {
    console.error("[Webhook paiement] Impossible de retirer l'événement du journal :", erreur?.message);
  }
}

/** Commande de ce fournisseur liée à la transaction : déjà enregistrée comme payeuse, sinon retrouvée par sa session de paiement. */
async function trouverCommandeParTransaction(admin, adaptateur, transactionId) {
  const { data, error } = await admin
    .from(TABLE_COMMANDES)
    .select("id, user_id, total_xof, devise, statut, fournisseur, reference_fournisseur, transaction_fournisseur_id")
    .eq("fournisseur", adaptateur.fournisseurId)
    .order("created_at", { ascending: false })
    .limit(COMMANDES_EXAMINEES_MAX);
  if (error) throw new Error(error.message);
  const commandes = data ?? [];
  const connue = commandes.find((c) => c.transaction_fournisseur_id === transactionId);
  if (connue) return connue;
  for (const c of commandes) {
    if (!c.reference_fournisseur) continue;
    if ((await adaptateur.lireSession(c.reference_fournisseur)).transactionId === transactionId) return c;
  }
  return null;
}

// `dependances` (tests) : { admin, alerter } remplacent la base et l'alerte réelles ; le reste passe au fournisseur (verifierPaiement).
export async function traiterNotificationFournisseur(req, adaptateur, dependances = {}) {
  const { nom, fournisseurId } = adaptateur;
  const alerter = dependances.alerter ?? alerteReelle;
  // NOMS des en-têtes reçus (jamais leurs valeurs) : sert à voir ce que le fournisseur envoie réellement.
  console.info(`[${nom}] en-têtes reçus :`, [...req.headers.keys()].sort().join(", "));

  const corpsBrut = await req.text();

  // Signature OBLIGATOIRE, contrôlée sur le corps brut AVANT toute lecture du contenu.
  let valide = false;
  try {
    valide = (await adaptateur.verifierSignature(corpsBrut, req.headers)) === true;
  } catch {
    valide = false;
  }
  if (!valide) {
    console.error(`[${nom}] Signature absente ou invalide : notification refusée.`);
    return refusDefinitif(401, "Non autorisé.");
  }

  let evenement;
  try {
    evenement = JSON.parse(corpsBrut);
  } catch {
    return refusDefinitif(400, "Corps de requête invalide.");
  }
  if (!evenement || typeof evenement !== "object") return refusDefinitif(400, "Corps de requête invalide.");

  let lu;
  try {
    lu = adaptateur.lireNotification(evenement, req.headers);
  } catch {
    lu = null;
  }
  if (!lu) return accepte(); // événement non suivi (webhook.test, retrait…) : reçu, rien à faire

  let admin;
  try {
    admin = dependances.admin ?? (await import("@/lib/supabaseAdmin")).getSupabaseAdmin();
  } catch (erreur) {
    console.error(`[${nom}]`, erreur.message);
    alerter(`[${nom}] Service role manquant`, { message: erreur.message });
    return problemePassager(503);
  }

  const base = adaptateurNotificationCommande(nom, { alerter });
  let commande;
  try {
    commande = await trouverCommandeParTransaction(admin, adaptateur, lu.transactionId);
  } catch (erreur) {
    console.error(`[${nom}] Recherche de la commande impossible :`, erreur?.message);
    return problemePassager(503);
  }
  if (!commande) {
    // Pas (encore) rattachable : le fournisseur réessaie ; la page vérifie aussi de son côté.
    console.error(`[${nom}] Aucune commande pour cette transaction.`);
    return problemePassager(503);
  }

  // Journal AVANT traitement (idempotence). Clé du fournisseur si elle en fournit une, sinon dérivée de l'événement.
  const cle = `${fournisseurId}:${hasherJetonCallback(`${lu.transactionId}|${lu.statut}`)}`;
  const { error: erreurJournal } = await admin.from(TABLE_JOURNAL).insert({
    idempotency_key: cle,
    commande_id: commande.id,
    fournisseur: fournisseurId,
    status: lu.statut || null,
    transaction_fournisseur_id: lu.transactionId || null,
    reference: commande.id,
    raw_payload: evenement,
  });
  if (erreurJournal) {
    if (erreurJournal.code === "23505") return accepte(); // déjà reçue et traitée
    console.error(`[${nom}] Échec de la journalisation :`, erreurJournal.message);
    alerter(`[${nom}] Échec de la journalisation`, { message: erreurJournal.message });
    return problemePassager(500);
  }

  // Ce que la notification DÉCLARE (montant, devise) doit déjà correspondre à la commande : sinon notification suspecte, rien n'est payé.
  const montantDeclareFaux = lu.statut === "succes" && lu.montantXof !== undefined && lu.montantXof !== commande.total_xof;
  const deviseDeclareeFausse = lu.statut === "succes" && typeof lu.devise === "string" && lu.devise.toUpperCase() !== "XOF";
  if (montantDeclareFaux || deviseDeclareeFausse) {
    console.error(`[${nom}] Notification incohérente avec la commande (montant ou devise déclarés).`);
    alerter(`[${nom}] Notification incohérente avec la commande`, { commandeId: commande.id, motif: montantDeclareFaux ? "montant" : "devise" });
    return accepte();
  }

  // Vérité terrain : on REDEMANDE le statut au fournisseur et on le juge face à la commande (référence, montant, devise).
  let confirmation;
  try {
    confirmation = await adaptateur.verifierPaiement({ id: commande.id, total_xof: commande.total_xof, reference_fournisseur: commande.reference_fournisseur ?? null }, dependances);
  } catch (erreur) {
    console.error(`[${nom}] Vérification auprès du fournisseur impossible :`, erreur?.message);
    await retirerJournal(admin, cle);
    return problemePassager(502);
  }

  if (confirmation.etat === "incoherent") {
    console.error(`[${nom}] Confirmation incohérente —`, confirmation.raison);
    alerter(`[${nom}] Confirmation incohérente avec la commande`, { commandeId: commande.id, motif: confirmation.raison });
    return accepte();
  }
  if (confirmation.etat === "attente") {
    await retirerJournal(admin, cle);
    // La notification annonce un succès que le fournisseur ne confirme pas (encore) : passager → 5xx pour qu'il réessaie.
    return lu.statut === "succes" ? problemePassager(503) : accepte();
  }

  const { resultat } = await base.appliquer(admin, commande, confirmation, confirmation.transactionId ?? lu.transactionId ?? null);
  if (resultat === "erreur") {
    await retirerJournal(admin, cle);
    return problemePassager(500);
  }

  // « Déjà traité » alors que le fournisseur confirme un succès exact : si la commande a été payée par une AUTRE transaction, la personne a payé
  // deux fois. Jamais de second passage ; le doublon est journalisé (DOUBLE_PAIEMENT), signalé, et visible en administration pour être remboursé.
  if (resultat === "deja_traite" && confirmation.etat === "succes" && confirmation.transactionId) {
    const crediteur = await base.transactionCrediteur(admin, commande).catch(() => null);
    if (crediteur && crediteur !== confirmation.transactionId) {
      console.error(`[${nom}] PAIEMENT EN DOUBLE : commande ${commande.id} déjà payée par une autre transaction.`);
      alerter(`[${nom}] Paiement en double à rembourser`, { commandeId: commande.id, transactionIdPayeur: crediteur, transactionIdEnDouble: confirmation.transactionId });
      await admin.from(TABLE_JOURNAL).update({ status: STATUT_PAIEMENT_EN_DOUBLE }).eq("idempotency_key", cle);
    }
  }
  if (resultat === "doublon_transaction") alerter(`[${nom}] transactionId déjà utilisé par une autre commande`, { commandeId: commande.id });
  return accepte();
}

export { evaluerReponseFournisseur };
