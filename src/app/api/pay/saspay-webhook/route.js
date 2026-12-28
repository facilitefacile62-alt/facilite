import { fournisseurParId } from "@/lib/paiement/fournisseurs";

export const runtime = "nodejs";

// Notification de paiement SasPay pour une commande de service FStore. Toute la logique est dans src/lib/paiement/notificationFournisseur.js :
// signature du fournisseur si SasPay en documente une, jeton secret propre à la commande dans l'adresse (?t=, comparaison en temps constant),
// journal d'idempotence, puis le statut est REDEMANDÉ à SasPay et jugé face à la commande (référence, montant ET devise) avant tout passage à
// « payée ». Une notification n'est jamais un paiement. Réponses : 202 reçu, 4xx refus définitif, 5xx à renvoyer.
// Volontairement NON soumise aux interrupteurs PAIEMENT_FSTORE_ACTIF / SASPAY_ENABLED : une commande déjà payée doit toujours pouvoir être finalisée.
export async function POST(req) {
  return fournisseurParId("saspay").traiterNotification(req);
}
