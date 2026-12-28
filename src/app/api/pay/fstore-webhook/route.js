import { fournisseurParId } from "@/lib/paiement/fournisseurs";

export const runtime = "nodejs";

// Notification de paiement Orange Money pour une commande de service FStore — événement asynchrone, jamais une réponse directe à la
// création du code (voir /api/fstore/commandes). Toute la logique est dans src/lib/webhookOrange.js (commune aux jetons, à la formation CV
// et aux modèles de CV) : jeton secret propre à la commande dans l'adresse (?t=) vérifié en temps constant, journal d'idempotence,
// confirmation OBLIGATOIRE auprès d'Orange (statut, référence, montant, devise) avant tout passage à « payée », réponses 202 / 4xx / 5xx.
// Volontairement NON soumise à l'interrupteur PAIEMENT_FSTORE_ACTIF : une commande déjà payée doit toujours pouvoir être finalisée.
// `reference` porte l'identifiant de la commande (UUID), envoyé tel quel au fournisseur à la création du code.
export async function POST(req) {
  return fournisseurParId("orange-direct").traiterNotification(req);
}
