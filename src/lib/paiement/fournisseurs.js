import { orangeDirect } from "./orangeDirect.js";
import { saspay } from "./saspay.js";

// Couche « fournisseur de paiement ». Un fournisseur est un objet qui offre CE contrat (rien d'autre n'est connu du reste du site) :
//
//   id                                  identifiant stable stocké dans la commande (« orange-direct »)
//   libelle                             nom montré à la personne sur l'écran de choix
//   actif(env)                          vrai seulement s'il est configuré ET ouvert (sinon il n'apparaît pas à l'écran)
//   creerPaiement(commande, contexte)   → { empreinteCallback, referenceFournisseur, expireLe, affichage }
//   verifierPaiement(commande)          → { etat: succes|echec|attente|incoherent, raison, transactionId }
//   traiterNotification(req, deps)      → Response (202 reçu, 4xx refus définitif, 5xx à renvoyer)
//   messageErreur(erreur)               → phrase en français pour la personne
//
// Pour ajouter un moyen de paiement : écrire un fichier qui exporte ce même objet, l'ajouter à FOURNISSEURS ci-dessous, ajouter sa valeur à la
// contrainte de la colonne `fournisseur` (migration) et sa règle de frais de départ (FRAIS_PAR_DEFAUT). SasPay est déjà là, inactif tant que son client n'est pas écrit.

export const FOURNISSEURS = Object.freeze({
  [orangeDirect.id]: orangeDirect,
  [saspay.id]: saspay,
});

const FONCTIONS_REQUISES = ["actif", "creerPaiement", "verifierPaiement", "traiterNotification", "messageErreur"];

/** Contrôle qu'un objet respecte le contrat. Retourne la liste de ce qui manque (vide = conforme). */
export function elementsManquants(fournisseur) {
  const manques = [];
  if (!fournisseur || typeof fournisseur.id !== "string" || !fournisseur.id) manques.push("id");
  if (!fournisseur || typeof fournisseur.libelle !== "string" || !fournisseur.libelle) manques.push("libelle");
  for (const nom of FONCTIONS_REQUISES) {
    if (!fournisseur || typeof fournisseur[nom] !== "function") manques.push(nom);
  }
  return manques;
}

/** Le fournisseur de cet identifiant, ou null (identifiant inconnu : jamais de repli silencieux vers un autre moyen de paiement). */
export function fournisseurParId(id, registre = FOURNISSEURS) {
  return typeof id === "string" && Object.prototype.hasOwnProperty.call(registre, id) ? registre[id] : null;
}

/** Les fournisseurs disponibles MAINTENANT (configurés et ouverts), dans l'ordre du registre. */
export function fournisseursActifs(env = process.env, registre = FOURNISSEURS) {
  return Object.values(registre).filter((f) => {
    try {
      return f.actif(env) === true;
    } catch {
      return false;
    }
  });
}

/**
 * Interrupteur des services FStore payants, ÉTEINT par défaut : ouvert seulement si PAIEMENT_FSTORE_ACTIF vaut exactement « true »
 * ET qu'au moins un moyen de paiement est utilisable. Site web uniquement : cet interrupteur n'existe pas dans les applications.
 */
export function paiementFstoreActif(env = process.env, registre = FOURNISSEURS) {
  return env.PAIEMENT_FSTORE_ACTIF === "true" && fournisseursActifs(env, registre).length > 0;
}
