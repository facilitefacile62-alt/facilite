import { hasherJetonCallback, jetonCallbackValide, secretCallbackGlobalValide } from "../orangeMoney.js";
import { adaptateurNotificationCommande, TABLE_JOURNAL } from "./commandes.js";
import { evaluerReponseFournisseur } from "./evaluation.js";

// Traitement commun des notifications (webhooks) d'un fournisseur de paiement qui n'est PAS Orange direct (celui-ci a son traitement propre,
// src/lib/webhookOrange.js, inchangé). Règles tenues ici, quel que soit le fournisseur :
//
//   1. une notification n'est qu'un DÉCLENCHEUR : « payée » ne vient jamais du seul contenu reçu. Le statut est redemandé au fournisseur
//      (verifierPaiement) et jugé face à la commande : référence, montant ET devise ;
//   2. authentification : signature du fournisseur SI le fournisseur en documente une (verifierSignature), puis jeton secret propre à la
//      commande dans l'adresse de rappel (?t=, empreinte seule en base, comparaison en temps constant) ou secret global (?s=) ;
//   3. idempotence : le journal des événements (clé UNIQUE) est écrit AVANT le traitement ; le même événement reçu deux fois ne passe la
//      commande à « payée » qu'une fois (et la transition de la commande est elle-même atomique) ;
//   4. réponses : 202 = reçu (corps vide), 4xx = refus définitif (jamais de nouvel essai utile), 5xx = problème passager (le fournisseur réessaie) ;
//   5. aucune valeur sensible (jeton, secret, signature, corps brut) dans les journaux d'exécution.
//
// `adaptateur` décrit le fournisseur : { nom, fournisseurId, lireNotification(evenement, entetes), verifierSignature?(corpsBrut, entetes),
// verifierPaiement(commande, dependances) }.
//   lireNotification retourne { reference, statut, transactionId, montantXof?, devise?, cleIdempotence? } (forme normalisée de evaluation.js) ou null.

const REFERENCE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const reponse = (statut, corps) => (corps === undefined ? new Response(null, { status: statut }) : new Response(JSON.stringify(corps), { status: statut, headers: { "content-type": "application/json" } }));
const accepte = () => reponse(202);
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

// `dependances` (tests) : { admin, alerter } remplacent la base et l'alerte réelles ; le reste passe au fournisseur (verifierPaiement).
export async function traiterNotificationFournisseur(req, adaptateur, dependances = {}) {
  const { nom, fournisseurId } = adaptateur;
  const alerter = dependances.alerter ?? alerteReelle;
  // NOMS des en-têtes reçus (jamais leurs valeurs) : sert à voir ce que le fournisseur envoie réellement.
  console.info(`[${nom}] en-têtes reçus :`, [...req.headers.keys()].sort().join(", "));

  const corpsBrut = await req.text();

  // Signature du fournisseur (seulement s'il en documente une) : contrôlée AVANT toute lecture du contenu.
  if (typeof adaptateur.verifierSignature === "function") {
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
  if (!lu || typeof lu.reference !== "string" || !REFERENCE_UUID.test(lu.reference)) {
    console.error(`[${nom}] Notification sans référence de commande valable.`);
    return refusDefinitif(404, "Introuvable."); // pas une des nôtres : définitif, sans toucher à la base ni au fournisseur
  }

  let admin;
  try {
    admin = dependances.admin ?? (await import("@/lib/supabaseAdmin")).getSupabaseAdmin();
  } catch (erreur) {
    console.error(`[${nom}]`, erreur.message);
    alerter(`[${nom}] Service role manquant`, { message: erreur.message });
    return problemePassager(503);
  }

  const base = adaptateurNotificationCommande(nom, { alerter });
  const { commande, erreur: erreurLecture } = await base.trouverCommande(admin, lu.reference);
  if (erreurLecture) {
    console.error(`[${nom}] Lecture de la commande impossible :`, erreurLecture.message);
    return problemePassager(503);
  }

  // Première barrière : jeton propre à la commande (?t=) ou secret global (?s=). 404 sans détail, et JAMAIS d'appel au fournisseur sans elle.
  const parametres = new URL(req.url).searchParams;
  const filtreOk =
    jetonCallbackValide(parametres.get("t"), commande ? base.empreinteJeton(commande) : null) ||
    secretCallbackGlobalValide(parametres.get("s"), dependances.secretGlobal ?? process.env.SASPAY_WEBHOOK_SECRET);
  // Une commande créée pour un AUTRE moyen de paiement ne se règle jamais par la notification de celui-ci.
  if (!commande || commande.fournisseur !== fournisseurId || !filtreOk) {
    console.error(`[${nom}] Notification refusée (commande inconnue ou rappel non authentifié).`);
    return refusDefinitif(404, "Introuvable.");
  }

  // Journal AVANT traitement (idempotence). Clé du fournisseur si elle en fournit une, sinon dérivée de l'événement.
  const cle = `${fournisseurId}:${lu.cleIdempotence || hasherJetonCallback(`${lu.reference}|${lu.transactionId || ""}|${lu.statut || ""}`)}`;
  const { error: erreurJournal } = await admin.from(TABLE_JOURNAL).insert({
    idempotency_key: cle,
    commande_id: commande.id,
    fournisseur: fournisseurId,
    status: lu.statut || null,
    transaction_fournisseur_id: lu.transactionId || null,
    reference: lu.reference,
    raw_payload: evenement,
  });
  if (erreurJournal) {
    if (erreurJournal.code === "23505") return accepte(); // déjà reçue et traitée
    console.error(`[${nom}] Échec de la journalisation :`, erreurJournal.message);
    alerter(`[${nom}] Échec de la journalisation`, { message: erreurJournal.message });
    return problemePassager(500);
  }

  // Ce que la notification DÉCLARE (montant, devise) doit déjà correspondre à la commande : sinon notification suspecte, rien n'est payé.
  const montantDeclareFaux = lu.montantXof !== undefined && lu.montantXof !== null && lu.montantXof !== commande.total_xof;
  const deviseDeclareeFausse = typeof lu.devise === "string" && lu.devise.toUpperCase() !== "XOF";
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
