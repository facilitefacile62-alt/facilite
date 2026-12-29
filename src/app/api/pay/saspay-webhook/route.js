import { fournisseurParId } from "@/lib/paiement/fournisseurs";

export const runtime = "nodejs";

// Notification de paiement SasPay pour une commande de service FStore. Toute la logique est dans src/lib/paiement/notificationFournisseur.js :
// signature HMAC obligatoire (en-têtes X-Webhook-Signature et X-Webhook-Timestamp), journal d'idempotence, puis le statut est REDEMANDÉ à
// SasPay et jugé face à la commande (référence, montant ET devise) avant tout passage à « payée ». Réponses : 200 reçu, 4xx refus, 5xx à renvoyer.
// Volontairement NON soumise à l'interrupteur PAIEMENT_FSTORE_ACTIF : une commande déjà payée doit pouvoir être finalisée.
export async function POST(req) {
  return fournisseurParId("saspay").traiterNotification(req);
}
