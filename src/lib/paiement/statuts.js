// Statuts d'une commande de paiement (table commandes_paiement) et transitions permises. Module pur : aucun accès réseau ni base.
//
//   creee        la commande existe, aucun moyen de paiement n'a encore répondu
//   en_attente   le code de paiement (QR) est affiché, on attend la confirmation du fournisseur
//   payee        le fournisseur a confirmé (référence ET montant ET devise) : c'est le SEUL statut qui ouvre la livraison
//   echouee      refus ou échec final chez le fournisseur
//   annulee      abandonnée par la personne ou remplacée par un nouveau code
//   remboursee   remboursement fait à la main par un administrateur (état final)
//
// Une commande « payée » ne redevient jamais autre chose qu'« remboursée ». Une commande échouée ou annulée peut encore devenir
// « payée » si le fournisseur confirme ensuite un SUCCESS exact (même règle que les jetons : l'argent a bien été pris, il est honoré).

export const STATUTS_COMMANDE = Object.freeze({
  CREEE: "creee",
  EN_ATTENTE: "en_attente",
  PAYEE: "payee",
  ECHOUEE: "echouee",
  ANNULEE: "annulee",
  REMBOURSEE: "remboursee",
});

export const TOUS_LES_STATUTS = Object.freeze(Object.values(STATUTS_COMMANDE));

/** Statuts d'où une confirmation de paiement peut faire passer la commande à « payée ». */
export const STATUTS_PAYABLES = Object.freeze([
  STATUTS_COMMANDE.CREEE,
  STATUTS_COMMANDE.EN_ATTENTE,
  STATUTS_COMMANDE.ECHOUEE,
  STATUTS_COMMANDE.ANNULEE,
]);

/** Statuts d'une commande encore « ouverte » (aucune issue connue) : seuls ceux-là passent à « échouée » sur un échec confirmé. */
export const STATUTS_OUVERTS = Object.freeze([STATUTS_COMMANDE.CREEE, STATUTS_COMMANDE.EN_ATTENTE]);

const TRANSITIONS = Object.freeze({
  creee: ["en_attente", "payee", "echouee", "annulee"],
  en_attente: ["payee", "echouee", "annulee"],
  echouee: ["payee"],
  annulee: ["payee"],
  payee: ["remboursee"],
  remboursee: [],
});

export function transitionAutorisee(de, vers) {
  return Array.isArray(TRANSITIONS[de]) && TRANSITIONS[de].includes(vers);
}

export const LIVRAISON = Object.freeze({ A_LIVRER: "a_livrer", LIVREE: "livree" });

export const LIBELLES_STATUT = Object.freeze({
  creee: "Créée",
  en_attente: "En attente de paiement",
  payee: "Payée",
  echouee: "Échouée",
  annulee: "Annulée",
  remboursee: "Remboursée",
});
