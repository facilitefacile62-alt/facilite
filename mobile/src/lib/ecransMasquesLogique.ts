// Écrans et pages du site MASQUÉS dans l'application (première version Android) : règles PURES (sans import), testables seules.
//
// Chaque règle associe des chemins à des interrupteurs ; l'écran est atteignable seulement si TOUS ses interrupteurs sont ouverts (voir tousAutorises dans
// featureFlagsLogique.ts : illisible = fermé pour les interrupteurs propres à l'application, un administrateur voit tout). Deux usages :
//  - garde GLOBALE des écrans de l'application (liens profonds, notifications, boutons, raccourcis : tout passe par la navigation) ;
//  - pages du SITE ouvertes dans l'application : un lien suivi dans une page ne peut pas mener à une page masquée.
// Rien n'est supprimé : rouvrir un interrupteur suffit.

type Parametres = Record<string, string | string[] | undefined>;

type RegleEcran = { chemins: string[]; interrupteurs: string[]; quand?: (params: Parametres) => boolean };

// Interrupteurs partagés avec le site (nav_*, feat_diagnostic_cv) + interrupteur propre à l'application : les deux doivent être ouverts.
const EXTRACTEUR = ['nav_extracteur', 'feat_app_extracteur'];
const FONCTIONNALITES = ['nav_plus_fonctionnalites', 'feat_app_fonctionnalites'];
const DIAGNOSTIC = ['feat_diagnostic_cv', 'feat_app_diagnostic_cv'];
const BOITE_IDEES = ['nav_plus_boite_idees', 'feat_app_boite_idees'];
const CREER_CV = ['feat_app_creer_cv'];
const MODELES_CV = ['feat_app_modeles_cv'];
const INSCRIPTION = ['feat_app_inscription'];
const MOT_DE_PASSE_OUBLIE = ['feat_app_mot_de_passe_oublie'];

export const REGLES_ECRANS: RegleEcran[] = [
  { chemins: ['/extracteur'], interrupteurs: EXTRACTEUR },
  { chemins: ['/fonctionnalites', '/web/fonctionnalites'], interrupteurs: FONCTIONNALITES },
  { chemins: ['/web/creer-cv'], interrupteurs: CREER_CV },
  { chemins: ['/web/modeles'], interrupteurs: MODELES_CV },
  { chemins: ['/web/boite-a-idees'], interrupteurs: BOITE_IDEES },
  // Connexion : pas d'inscription ni de « mot de passe oublié » dans l'application (liens profonds, écrans de retour d'e-mail compris).
  { chemins: ['/register', '/verifiez-votre-email'], interrupteurs: INSCRIPTION },
  { chemins: ['/forgot-password', '/nouveau-mot-de-passe'], interrupteurs: MOT_DE_PASSE_OUBLIE },
  // Le diagnostic est une entrée de la page d'import de CV : seule l'entrée « diagnostic » est masquée (voir outils.ts et menu.tsx).
  { chemins: ['/web/importer-cv'], interrupteurs: DIAGNOSTIC, quand: (p) => String(p.aide ?? '') === 'diagnostic_cv' },
];

// VERSION BOUTIQUES (voir featureFlagsLogique.ts et retrait-boutique.js) : les écrans retirés ne sont plus dans le paquet, un lien direct ramène à l'accueil.
const versionBoutique = (): boolean => process.env.EXPO_PUBLIC_VERSION_BOUTIQUE === '1';
export const CHEMINS_RETIRES_BOUTIQUE = [
  '/extracteur', '/fonctionnalites', '/mon-profil/scanner-document', '/marketplace/scanner-document',
  '/register', '/verifiez-votre-email', '/forgot-password', '/nouveau-mot-de-passe',
  '/mon-profil/achat-cv-apercu', '/mon-profil/achat-cv-payer', '/marketplace/vendre/facturation',
  '/marketplace/commandes', '/marketplace/suivi', '/marketplace/rubrique', '/marketplace/vendre/commandes-recues', '/marketplace/livraisons',
  '/marketplace/livraisons-disponibles', '/marketplace/vendre/livreur', '/marketplace/trouver-livreur', '/marketplace/voyages',
  '/marketplace/mes-voyages', '/marketplace/voyage-suivi', '/marketplace/groupages', '/marketplace/rejoindre-groupage',
];
// Pages du site qu'un bouton VISIBLE de l'application ouvre. Les autres ne doivent pas rester en veille derrière un lien direct.
export const PAGES_WEB_BOUTIQUE = ['faq', 'conditions-utilisation', 'confidentialite', 'suppression-compte', 'recrutement-journalier', 'concours', 'mon-activite', 'etablissements'];
const PAGES_SITE_HORS_BOUTIQUE = ['/creer-cv', '/modeles', '/importer-cv', '/fonctionnalites', '/boite-a-idees', '/candidat/extracteur', '/register', '/inscription', '/forgot-password', '/recruteur', '/admin'];

const correspond = (chemin: string, prefixes: string[]): boolean => prefixes.some((p) => chemin === p || chemin.startsWith(`${p}/`));

/** Interrupteurs qui doivent TOUS être ouverts pour atteindre cet écran de l'application (liste vide : écran toujours accessible). */
export function interrupteursEcran(pathname: string, params: Parametres = {}): string[] {
  const chemin = (pathname || '/').split(/[?#]/)[0];
  const ids: string[] = [];
  for (const r of REGLES_ECRANS) if (correspond(chemin, r.chemins) && (!r.quand || r.quand(params))) ids.push(...r.interrupteurs);
  if (versionBoutique() && (correspond(chemin, CHEMINS_RETIRES_BOUTIQUE) || (chemin.startsWith('/web/') && !PAGES_WEB_BOUTIQUE.includes(chemin.slice(5))))) ids.push('app_hors_boutique');
  return [...new Set(ids)];
}

// Pages du SITE (même origine) qui mènent aux outils masqués : bloquées quand on les suit depuis une page du site ouverte dans l'application.
const REGLES_PAGES_SITE: { chemins: string[]; interrupteurs: string[] }[] = [
  { chemins: ['/creer-cv'], interrupteurs: CREER_CV },
  { chemins: ['/modeles'], interrupteurs: MODELES_CV },
  { chemins: ['/fonctionnalites'], interrupteurs: FONCTIONNALITES },
  { chemins: ['/boite-a-idees'], interrupteurs: BOITE_IDEES },
  { chemins: ['/candidat/extracteur'], interrupteurs: EXTRACTEUR },
];

/** Interrupteurs à tous ouvrir pour suivre ce lien du site (liste vide : lien autorisé). */
export function interrupteursPageSite(url: string): string[] {
  const chemin = (url.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*/i, '').split(/[?#]/)[0] || '/').replace(/\/+$/, '') || '/';
  const ids: string[] = [];
  for (const r of REGLES_PAGES_SITE) if (correspond(chemin, r.chemins)) ids.push(...r.interrupteurs);
  if (versionBoutique() && correspond(chemin, PAGES_SITE_HORS_BOUTIQUE)) ids.push('app_hors_boutique');
  return [...new Set(ids)];
}
