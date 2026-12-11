// Biens numériques payés dans l'application (jetons et Premium de Locaux, formation, modèles de CV, PDF, formules recruteur) — logique PURE, sans import : testable seule.
//
// RÈGLE DU 11/12/2026 : AUCUN achat de bien numérique dans l'application, ni sur iPhone NI sur Android, QUEL QUE SOIT l'interrupteur serveur et même pour un
// administrateur. Apple (règle 3.1.1) comme Google Play (politique Paiements : le Sénégal ne fait pas partie des pays où un autre moyen de paiement est permis)
// imposent leur propre facturation pour un bien numérique acheté et consommé dans une application distribuée par leur boutique : l'application ne doit ni afficher
// un prix, ni proposer un bouton d'achat, ni renvoyer vers un paiement externe. Ces achats sont donc masqués ou remplacés par un message NEUTRE (aucun prix, aucun
// bouton d'achat, aucun lien, aucune allusion à un autre moyen de payer). Le site garde ses paiements.
//
// Auparavant (jusqu'au 11/12/2026) Android pouvait rouvrir ces écrans par l'interrupteur serveur feat_paiements_application, et un compte administrateur les
// voyait même interrupteur fermé : ce n'est plus possible. L'interrupteur n'a plus aucun effet sur les biens numériques (il reste déclaré et fermé).
//
// NE CONCERNE PAS les biens PHYSIQUES (CV et lettres imprimés et livrés, commandes de la Marketplace) : leur paiement en ligne reste autorisé et aura son propre
// parcours et son propre interrupteur. Ne JAMAIS réutiliser achatNumeriqueAutorise / usePaiementsAutorises pour eux.

export const MESSAGE_ACHAT_INDISPONIBLE = "Cette fonction n'est pas disponible sur cet appareil.";

export const ID_INTERRUPTEUR_PAIEMENTS = 'feat_paiements_application';

/** L'achat de biens numériques n'est JAMAIS autorisé dans l'application : ni iOS, ni Android, quel que soit l'interrupteur, quel que soit le rôle. */
export const achatNumeriqueAutorise = (_os: string, _interrupteurOuvert: boolean): boolean => false;

/**
 * Marqueur ajouté à l'identité (user-agent) des pages du site ouvertes dans l'application, sur iPhone ET sur Android : le site s'en sert pour ne JAMAIS
 * afficher une fenêtre de paiement de bien numérique (CV, Premium, formation) dans l'application, quel que soit l'interrupteur (src/lib/contextePlay.js).
 */
export const MARQUEUR_APP = 'FaciliteApp/';
export const MARQUEUR_APP_IOS = 'FaciliteApp/ios';
export const MARQUEUR_APP_ANDROID = 'FaciliteApp/android';
export const marqueurAgentUtilisateur = (os: string): string | undefined => (os === 'ios' ? MARQUEUR_APP_IOS : os === 'android' ? MARQUEUR_APP_ANDROID : undefined);

/** Pages du site dont le seul but est un paiement de bien numérique (Premium, formation, facturation : jetons et mise en avant) : jamais ouvertes dans l'application. */
export const CLES_WEB_PAIEMENT = ['premium', 'formations', 'facturation'] as const;
export const cleWebBloquee = (cle: string | undefined, os: string, interrupteurOuvert: boolean): boolean =>
  !achatNumeriqueAutorise(os, interrupteurOuvert) && (CLES_WEB_PAIEMENT as readonly string[]).includes(String(cle));

/** Chemins du site qui sont des pages de paiement d'un bien numérique : une page déjà ouverte dans l'application ne peut pas y mener par un lien. */
export const CHEMINS_WEB_PAIEMENT = ['/premium', '/formations', '/formation-redaction-cv', '/candidat/facturation', '/achat-cv', '/devenir-recruteur'] as const;
export function estCheminPaiement(url: string): boolean {
  const chemin = url.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*/i, '').split(/[?#]/)[0] || '/';
  return (CHEMINS_WEB_PAIEMENT as readonly string[]).some((c) => chemin === c || chemin.startsWith(`${c}/`));
}
/** Navigation à refuser dans une page du site ouverte dans l'application : lien vers une page de paiement d'un bien numérique. */
export const navigationWebBloquee = (url: string, os: string, interrupteurOuvert: boolean): boolean =>
  !achatNumeriqueAutorise(os, interrupteurOuvert) && estCheminPaiement(url);
