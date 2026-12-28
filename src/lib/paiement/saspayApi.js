// Client HTTP de SasPay : À ÉCRIRE quand la documentation officielle de SasPay sera lue. Rien ici n'est supposé.
//
// Constat du 28/12/2026 : la documentation développeur de SasPay (adresse de base du bac à sable, authentification, création de paiement,
// statuts, signature des notifications) n'a pu être trouvée ni sur le web public ni dans le dépôt. Elle est dans le tableau de bord SasPay
// du propriétaire. Tant qu'elle n'est pas lue, ce fichier ne contient que le CONTRAT que le reste du code attend, et des fonctions qui
// refusent de répondre (ErreurSasPayNonDocumente) au lieu d'inventer un appel. `documentee` vaut false : le fournisseur « saspay » reste
// INACTIF (invisible à l'écran de choix, jamais appelé) même si les variables d'environnement sont renseignées.
//
// CONTRAT à remplir (toutes les fonctions reçoivent `config` = { baseUrl, cleSecrete, secretWebhook }, lue dans l'environnement par
// saspay.js ; la clé n'est JAMAIS écrite dans un journal, une réponse ou un fichier) :
//
//   creerPaiement({ reference, montantXof, devise, libelle, urlRetour, urlNotification }, config)
//       → { paiementId, urlPaiement, expireLe? }          `reference` = identifiant de NOTRE commande (UUID), à renvoyer tel quel à SasPay ;
//                                                          `urlNotification` contient le jeton secret de la commande (?t=…).
//   lireStatut({ reference, referenceFournisseur }, config)
//       → { statut: "succes"|"echec"|"abandon"|"attente", reference, montantXof, devise, transactionId }
//                                                          forme NORMALISÉE (voir evaluation.js) : le montant en francs entiers, la devise en code ISO.
//   lireNotification(evenement, entetes)
//       → { reference, statut, transactionId, montantXof?, devise?, cleIdempotence? } | null     (même forme normalisée)
//   verifierSignature(corpsBrut, entetes, config) → booléen    SEULEMENT si SasPay documente une signature ; sinon laisser à null
//                                                          (le jeton secret par commande dans l'adresse de rappel sert alors de barrière).

export class ErreurSasPayNonDocumente extends Error {
  constructor(operation) {
    super(`SasPay : « ${operation} » n'est pas implémenté, la documentation officielle n'a pas encore été lue.`);
    this.name = "ErreurSasPayNonDocumente";
    this.messageUtilisateur = "Ce moyen de paiement n'est pas encore disponible.";
  }
}

export const saspayApiNonDocumentee = Object.freeze({
  documentee: false,
  async creerPaiement() {
    throw new ErreurSasPayNonDocumente("création de paiement");
  },
  async lireStatut() {
    throw new ErreurSasPayNonDocumente("lecture du statut");
  },
  lireNotification() {
    throw new ErreurSasPayNonDocumente("lecture d'une notification");
  },
  verifierSignature: null,
});
