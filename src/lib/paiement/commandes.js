import { LIVRAISON, STATUTS_COMMANDE, STATUTS_OUVERTS, STATUTS_PAYABLES } from "./statuts.js";

// Accès base de la table commandes_paiement (serveur uniquement : rôle service, aucune policy pour les applications).
// Chaque fonction reçoit le client admin en paramètre : testable sans réseau, et aucune fonction ne choisit elle-même une commande
// sans la nommer (id, et user_id quand c'est la personne qui demande).

export const TABLE_COMMANDES = "commandes_paiement";
export const TABLE_JOURNAL = "commandes_paiement_evenements";

// Colonnes jamais renvoyées au navigateur : l'empreinte du jeton de rappel et la charge brute du fournisseur.
const COLONNES_PUBLIQUES = "id, service_id, service_libelle, total_xof, devise, statut, livraison_statut, fournisseur, created_at, paye_le, expire_le";

// Alerte chargée à la demande (comme webhookOrange.js) : le module se teste sous Node, hors du serveur Next ; les tests injectent la leur.
async function alerteReelle(...args) {
  try {
    const { captureCriticalPaymentError } = await import("@/lib/sentryAlert");
    captureCriticalPaymentError(...args);
  } catch {
    console.error("[Commandes paiement] alerte :", ...args);
  }
}

/** Crée la commande (statut « creee »). Les montants viennent du catalogue SERVEUR, déjà calculés par l'appelant. */
export async function creerCommande(admin, { userId, service, montants, fournisseur, details }) {
  const { data, error } = await admin
    .from(TABLE_COMMANDES)
    .insert({
      user_id: userId,
      service_id: service.id,
      service_libelle: service.libelle,
      montant_xof: montants.montantXof,
      frais_xof: montants.fraisXof,
      total_xof: montants.totalXof,
      devise: "XOF",
      fournisseur,
      statut: STATUTS_COMMANDE.CREEE,
      details: details ?? {},
    })
    .select(COLONNES_PUBLIQUES)
    .single();
  return { commande: data, erreur: error };
}

/** Une commande de CETTE personne (jamais celle d'un autre) : null si elle n'existe pas ou n'est pas à elle. */
export async function lireCommandeDeUtilisateur(admin, commandeId, userId) {
  const { data, error } = await admin
    .from(TABLE_COMMANDES)
    .select(`${COLONNES_PUBLIQUES}, user_id, reference_fournisseur`)
    .eq("id", commandeId)
    .eq("user_id", userId)
    .maybeSingle();
  return { commande: data, erreur: error };
}

/** Commandes récentes encore ouvertes de cette personne (garde-fou contre les demandes en rafale). */
export async function compterCommandesOuvertesRecentes(admin, userId, depuisIso) {
  const { data, error } = await admin
    .from(TABLE_COMMANDES)
    .select("id")
    .eq("user_id", userId)
    .in("statut", STATUTS_OUVERTS)
    .gte("created_at", depuisIso)
    .limit(50);
  return { nombre: Array.isArray(data) ? data.length : 0, erreur: error };
}

/** Commandes encore ouvertes de cette personne pour CE service, la plus ancienne d'abord. */
export async function listerOuvertesDuService(admin, userId, serviceId) {
  const { data, error } = await admin
    .from(TABLE_COMMANDES)
    .select("id, created_at")
    .eq("user_id", userId)
    .eq("service_id", serviceId)
    .in("statut", STATUTS_OUVERTS)
    .order("created_at", { ascending: true })
    .limit(20);
  // Départage identique pour deux demandes nées au même instant : sinon chacune pourrait se croire la première.
  const cle = (c) => `${c.created_at}|${c.id}`;
  return { commandes: [...(data ?? [])].sort((a, b) => (cle(a) < cle(b) ? -1 : 1)), erreur: error };
}

/** Le code de paiement est prêt : on mémorise l'empreinte du jeton de rappel et la référence du fournisseur. */
export async function marquerEnAttente(admin, commandeId, { empreinteCallback, referenceFournisseur, expireLe }) {
  const maintenant = new Date().toISOString();
  const { data, error } = await admin
    .from(TABLE_COMMANDES)
    .update({
      statut: STATUTS_COMMANDE.EN_ATTENTE,
      callback_token_hash: empreinteCallback,
      reference_fournisseur: referenceFournisseur ?? null,
      expire_le: expireLe ?? null,
      updated_at: maintenant,
    })
    .eq("id", commandeId)
    .eq("statut", STATUTS_COMMANDE.CREEE)
    .select("id");
  return { ok: !error && Array.isArray(data) && data.length === 1, erreur: error };
}

/** Annulation demandée par la personne, ou code remplacé : seulement si la commande est encore ouverte. */
export async function annulerCommande(admin, commandeId, userId) {
  const { data, error } = await admin
    .from(TABLE_COMMANDES)
    .update({ statut: STATUTS_COMMANDE.ANNULEE, updated_at: new Date().toISOString() })
    .eq("id", commandeId)
    .eq("user_id", userId)
    .in("statut", STATUTS_OUVERTS)
    .select("id");
  return { ok: !error && Array.isArray(data) && data.length === 1, erreur: error };
}

/**
 * Applique à une commande la confirmation du fournisseur (voir evaluerConfirmationOrange). « attente » et « incoherent » sont traités
 * AVANT l'appel et ne touchent jamais la commande. L'idempotence tient à la transition atomique (UPDATE … WHERE statut IN (payables),
 * lignes renvoyées vérifiées) : une commande déjà payée ne l'est jamais deux fois, quel que soit l'appelant (notification, relance,
 * vérification de la page). Un même transactionId du fournisseur ne peut servir qu'UNE commande (index unique, code 23505).
 *
 * Retourne { resultat } : "credite" | "echec_enregistre" | "annulation_enregistree" | "deja_traite" | "doublon_transaction" | "erreur".
 */
export async function appliquerConfirmationCommande(admin, commande, confirmation, transactionFournisseur = null, options = {}) {
  const alerte = options.alerter ?? alerteReelle;
  try {
    const maintenant = new Date().toISOString();
    if (confirmation.etat === "annule") {
      // Abandon constaté chez le fournisseur (fenêtre de paiement fermée, annulation par la personne) : seulement une commande encore ouverte.
      await admin
        .from(TABLE_COMMANDES)
        .update({ statut: STATUTS_COMMANDE.ANNULEE, updated_at: maintenant })
        .eq("id", commande.id)
        .in("statut", STATUTS_OUVERTS)
        .select("id");
      return { resultat: "annulation_enregistree" };
    }
    if (confirmation.etat === "echec") {
      // Échec final : seulement une commande encore ouverte. Une commande déjà payée ne repasse jamais en « échouée ».
      await admin
        .from(TABLE_COMMANDES)
        .update({ statut: STATUTS_COMMANDE.ECHOUEE, updated_at: maintenant })
        .eq("id", commande.id)
        .in("statut", STATUTS_OUVERTS)
        .select("id");
      return { resultat: "echec_enregistre" };
    }

    const { data: misesAJour, error } = await admin
      .from(TABLE_COMMANDES)
      .update({
        statut: STATUTS_COMMANDE.PAYEE,
        paye_le: maintenant,
        updated_at: maintenant,
        livraison_statut: LIVRAISON.A_LIVRER,
        ...(transactionFournisseur ? { transaction_fournisseur_id: transactionFournisseur } : {}),
      })
      .eq("id", commande.id)
      .in("statut", STATUTS_PAYABLES)
      .select("id");

    if (error) {
      if (error.code === "23505") {
        console.error("[Commandes paiement] transactionId déjà utilisé par une autre commande — aucune validation.");
        await alerte("[Commandes paiement] transactionId en double", { commandeId: commande.id });
        return { resultat: "doublon_transaction" };
      }
      console.error("[Commandes paiement] Échec de la mise à jour :", error.message);
      await alerte("[Commandes paiement] Échec de la mise à jour", { message: error.message, commandeId: commande.id, userId: commande.user_id });
      return { resultat: "erreur" };
    }
    if (!misesAJour || misesAJour.length === 0) return { resultat: "deja_traite" };
    return { resultat: "credite" };
  } catch (erreur) {
    console.error("[Commandes paiement] Erreur interne :", erreur);
    await alerte("[Commandes paiement] Erreur interne", { message: erreur?.message, commandeId: commande?.id });
    return { resultat: "erreur" };
  }
}

/**
 * Adaptateur pour le traitement commun des notifications (src/lib/webhookOrange.js, traiterNotificationOrange) : même contrat que les
 * jetons et la formation CV. `reference` porte l'identifiant de la commande (UUID), envoyé tel quel au fournisseur.
 */
export function adaptateurNotificationCommande(nom = "Webhook FStore", options = {}) {
  return {
    nom,
    tableJournal: TABLE_JOURNAL,
    trouverCommande: async (admin, reference) => {
      const { data, error } = await admin
        .from(TABLE_COMMANDES)
        .select("id, user_id, total_xof, devise, statut, fournisseur, callback_token_hash, transaction_fournisseur_id, reference_fournisseur")
        .eq("id", reference)
        .maybeSingle();
      return { commande: data, erreur: error };
    },
    empreinteJeton: (commande) => commande.callback_token_hash,
    montantXof: (commande) => commande.total_xof,
    appliquer: (admin, commande, confirmation, transactionId) => appliquerConfirmationCommande(admin, commande, confirmation, transactionId, options),
    // Transaction du fournisseur qui a payé la commande ; null tant qu'elle n'est pas payée (sert à repérer un paiement en double).
    transactionCrediteur: async (admin, commande) => {
      const { data } = await admin.from(TABLE_COMMANDES).select("statut, transaction_fournisseur_id").eq("id", commande.id).maybeSingle();
      return data?.statut === STATUTS_COMMANDE.PAYEE ? data.transaction_fournisseur_id ?? null : null;
    },
    champsJournal: (commande) => ({ commande_id: commande.id }),
  };
}
