import { aLePrixTest, PRIX_TEST_FORMATION_CV_XOF } from "./prixTestOrange.js";

// Alerte chargée à la demande (comme webhookOrange.js) : le module se teste sous Node, hors du serveur Next ; en production l'alerte part comme avant.
async function captureCriticalPaymentError(...args) {
  try {
    const { captureCriticalPaymentError: alerte } = await import("@/lib/sentryAlert");
    alerte(...args);
  } catch {
    console.error("[Paiement] alerte :", ...args);
  }
}

// Avis de vente à l'administrateur : chargé à la demande, ne change jamais le résultat du paiement.
async function avisDeVente(admin, vente) {
  try {
    const { signalerVente } = await import("./avisAdmin.js");
    await signalerVente(admin, vente);
  } catch (err) {
    console.error("[Paiement] avis de vente non envoyé :", err?.message);
  }
}

// Prix de la formation « Rédaction de CV » — constante SERVEUR. Le montant exigé d'Orange ne se lit jamais tel quel dans la ligne
// d'inscription (défense en profondeur) : voir montantAttenduFormation.
export const MONTANT_FORMATION_CV_XOF = 15000;

/**
 * Montant à exiger d'Orange pour cette inscription : 10 F seulement si la ligne porte 10 F ET que son compte a le prix de test
 * (ORANGE_TEST_PRIX_USER_IDS, côté serveur) ; dans tous les autres cas, 15 000 F.
 */
export function montantAttenduFormation(inscription, env = process.env) {
  return inscription?.montant_xof === PRIX_TEST_FORMATION_CV_XOF && aLePrixTest(inscription.user_id, env)
    ? PRIX_TEST_FORMATION_CV_XOF
    : MONTANT_FORMATION_CV_XOF;
}

/**
 * Applique à une inscription la confirmation d'Orange (voir evaluerConfirmationOrange dans orangeMoney.js) — même
 * logique que src/lib/jetonsPaiement.js : « attente » et « incoherent » sont traités avant l'appel et ne touchent
 * jamais l'inscription. L'idempotence tient à la transition atomique paye false → true (UPDATE … WHERE paye = false,
 * lignes renvoyées vérifiées) : une inscription déjà payée n'est jamais « payée » deux fois.
 *
 * Un échec final ne change rien : paye reste false, l'utilisateur peut regénérer un QR (même ligne réutilisée).
 * Retourne { resultat } : "credite" | "echec_enregistre" | "deja_traite" | "doublon_transaction" | "erreur".
 */
export async function appliquerConfirmationInscription(supabaseAdmin, inscription, confirmation, orangeTransactionId = null, { origine } = {}) {
  try {
    if (confirmation.etat === "echec") return { resultat: "echec_enregistre" };

    const maintenant = new Date().toISOString();
    const { data: misesAJour, error } = await supabaseAdmin
      .from("formation_redaction_cv_inscriptions")
      .update({ paye: true, paye_le: maintenant, updated_at: maintenant, ...(orangeTransactionId ? { orange_transaction_id: orangeTransactionId } : {}) })
      .eq("id", inscription.id)
      .eq("paye", false)
      .select("id");

    if (error) {
      // Contrainte d'unicité (migration 20261023200000) : un même transactionId Orange ne peut valider QU'UNE inscription.
      if (error.code === "23505") {
        console.error("[Formation CV Paiement] transactionId Orange déjà utilisé par une autre inscription — aucune validation.");
        captureCriticalPaymentError("[Formation CV Paiement] transactionId Orange en double", { inscriptionId: inscription.id });
        return { resultat: "doublon_transaction" };
      }
      console.error("[Formation CV Paiement] Échec mise à jour de l'inscription :", error.message);
      captureCriticalPaymentError("[Formation CV Paiement] Échec mise à jour de l'inscription", { message: error.message, inscriptionId: inscription.id, userId: inscription.user_id });
      return { resultat: "erreur" };
    }
    if (!misesAJour || misesAJour.length === 0) return { resultat: "deja_traite" };
    await avisDeVente(supabaseAdmin, { type: "formation", montantXof: montantAttenduFormation(inscription), reference: inscription.id, origine });
    return { resultat: "credite" };
  } catch (err) {
    console.error("[Formation CV Paiement] Erreur interne :", err);
    captureCriticalPaymentError("[Formation CV Paiement] Erreur interne", { message: err?.message, inscriptionId: inscription?.id });
    return { resultat: "erreur" };
  }
}
