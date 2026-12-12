// Règles PURES des interrupteurs de l'application (sans aucun import : testables seules). La lecture de la table feature_flags, l'abonnement en direct et les hooks
// sont dans featureFlags.ts.
//
// Interrupteurs de l'APPLICATION : un identifiant listé ci-dessous prend sa valeur par défaut tant que la table n'est pas lue et si elle est illisible. Les
// interrupteurs ajoutés pour la première version Android (feat_paiements_application, feat_scanner_document, feat_app_*) sont déclarés FERMÉS : s'ils sont
// illisibles, la fonction reste cachée. Un identifiant NON listé est autorisé (comme sur le site). Un administrateur voit toujours tout.

export type Roles = { user?: boolean; recruiter?: boolean; visitor?: boolean };
export type Interrupteur = { enabled: boolean; roles: Roles };

const TOUS: Roles = { user: true, recruiter: true, visitor: true };
const CONNECTES: Roles = { user: true, recruiter: true, visitor: false };
const actif = (roles: Roles = TOUS): Interrupteur => ({ enabled: true, roles });
const coupe = (roles: Roles = TOUS): Interrupteur => ({ enabled: false, roles });

// Seuls les interrupteurs qui ont un équivalent dans l'application sont listés. Un identifiant
// inconnu est AUTORISÉ (comme sur le site).
export const PAR_DEFAUT: Record<string, Interrupteur> = {
  nav_offres: actif(),
  nav_extracteur: actif(),
  nav_messagerie: actif(),
  nav_marketplace: actif(),
  // En pause pour le public (18/10/2026) : livraison et commandes sont gardées pour la mise à jour suivante.
  nav_marketplace_livreur: coupe(),
  feat_marketplace_commandes: coupe(),
  nav_marketplace_voyages: coupe(CONNECTES),
  nav_plus_fonctionnalites: actif(),
  nav_plus_recrutement_spontane: actif(),
  feat_diagnostic_cv: actif(),
  feat_voice_assistant: coupe({ user: false, recruiter: false, visitor: false }),
  feat_marketplace_ia: coupe(),
  // Connexion et inscription par téléphone (SMS) : FERMÉES par défaut et tant que la table est illisible — seuls « Continuer avec Google » et l'e-mail sont proposés.
  feat_connexion_telephone: coupe(),
  // Paiements dans l'application (jetons, Premium de Locaux, formation, achat de CV, facturation) : FERMÉS par défaut, sur Android comme sur iPhone (où ils restent
  // de toute façon masqués) ; interrupteur illisible = fermés.
  feat_paiements_application: coupe(),
  // Fonctions masquées dans la première version Android : FERMÉES par défaut et si la table est illisible. Propres à l'application (le site ne les lit pas).
  feat_scanner_document: coupe(),
  feat_app_extracteur: coupe(),
  feat_app_fonctionnalites: coupe(),
  feat_app_diagnostic_cv: coupe(),
  feat_app_boite_idees: coupe(),
  feat_app_creer_cv: coupe(),
  feat_app_modeles_cv: coupe(),
  // Connexion dans l'application (Android) : seuls « Continuer avec Google » et e-mail + mot de passe sont proposés. L'inscription, « mot de passe oublié » et la
  // connexion par code ou lien magique sont FERMÉS par défaut (illisible = fermés) ; la réinitialisation du mot de passe se fait sur le site.
  feat_app_inscription: coupe(),
  feat_app_mot_de_passe_oublie: coupe(),
  feat_app_connexion_sans_mot_de_passe: coupe(),
};

export type Role = 'admin' | 'recruiter' | 'user' | 'visitor';

// VERSION BOUTIQUES (Google Play et App Store) : les fonctions du tableau « Cachées » n'y sont pas. C'est décidé au BUILD (EXPO_PUBLIC_VERSION_BOUTIQUE=1,
// voir eas.json), jamais par le serveur : aucun interrupteur ne peut les rouvrir, même pour un administrateur. Les écrans eux-mêmes sont retirés du paquet
// par retrait-boutique.js.
export const versionBoutique = (): boolean => process.env.EXPO_PUBLIC_VERSION_BOUTIQUE === '1';
export const RETIRES_BOUTIQUE: readonly string[] = [
  'nav_extracteur', 'feat_app_extracteur',
  'nav_plus_fonctionnalites', 'feat_app_fonctionnalites',
  'feat_app_creer_cv', 'feat_app_modeles_cv',
  // « Modèles de documents » : retirés tant que leur gratuité n'est pas confirmée (12/12/2026).
  'app_modeles_documents',
  'nav_plus_boite_idees', 'feat_app_boite_idees',
  'feat_diagnostic_cv', 'feat_app_diagnostic_cv',
  'feat_scanner_document',
  'feat_app_inscription', 'feat_app_mot_de_passe_oublie', 'feat_app_connexion_sans_mot_de_passe', 'feat_connexion_telephone',
  'feat_paiements_application', 'nav_plus_formation',
  'nav_marketplace_livreur', 'feat_marketplace_commandes', 'nav_marketplace_voyages',
  'feat_marketplace_ia', 'feat_voice_assistant',
  // Écran retiré, ou page du site qu'aucun bouton visible n'ouvre (voir ecransMasquesLogique.ts).
  'app_hors_boutique',
];

/** Vrai si la fonctionnalité est ouverte pour ce rôle (l'administrateur a toujours accès à tout, sauf à ce que la version boutiques retire). */
export function fonctionnaliteAutorisee(id: string, role: Role, instantane: Record<string, Interrupteur>): boolean {
  if (versionBoutique() && RETIRES_BOUTIQUE.includes(id)) return false;
  if (role === 'admin') return true;
  const f = instantane[id];
  if (!f) return true;
  if (!f.enabled) return false;
  return f.roles?.[role] !== false;
}

/** Vrai si TOUS les interrupteurs sont ouverts pour ce rôle (une fonction qui dépend de plusieurs interrupteurs, dont certains partagés avec le site). */
export function tousAutorises(ids: string | string[] | undefined, role: Role, instantane: Record<string, Interrupteur>): boolean {
  if (!ids) return true;
  return (Array.isArray(ids) ? ids : [ids]).every((id) => fonctionnaliteAutorisee(id, role, instantane));
}
