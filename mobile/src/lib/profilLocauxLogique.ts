// Profil Locaux (mise en page façon TikTok) : règles PURES, sans import, testables seules.

/** Couverture : format large (environ 3:1), 1 200 px de large au plus. Photo de profil : carré, 400 px de large au plus (économie de données mobiles). */
export const FORMAT_COUVERTURE: [number, number] = [3, 1];
export const FORMAT_PHOTO: [number, number] = [1, 1];
export const LARGEUR_COUVERTURE = 1200;
export const LARGEUR_PHOTO = 400;

export type TypeImageProfil = 'couverture' | 'photo';

export function reglagesImage(type: TypeImageProfil): { aspect: [number, number]; largeur: number } {
  return type === 'couverture' ? { aspect: FORMAT_COUVERTURE, largeur: LARGEUR_COUVERTURE } : { aspect: FORMAT_PHOTO, largeur: LARGEUR_PHOTO };
}

/** Largeur et hauteur de l'image réduite : la plus grande largeur permise, jamais d'agrandissement, proportions gardées. */
export function dimensionsReduites(largeur: number, hauteur: number, largeurMax: number): { width: number; height: number } {
  const facteur = Math.min(1, largeurMax / Math.max(1, largeur));
  return { width: Math.round(largeur * facteur), height: Math.round(hauteur * facteur) };
}

/** Chiffre de profil à la façon TikTok : 365, 1,2 K, 259,3 K, 1,5 M. */
export function formaterChiffre(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n < 1000) return String(Math.round(n));
  const virgule = (v: number) => String(Math.floor(v * 10) / 10).replace('.', ',');
  if (n < 1_000_000) return `${virgule(n / 1000)} K`;
  return `${virgule(n / 1_000_000)} M`;
}

/** « @identifiant » en gris sous le nom ; absent (null) si le compte n'en a pas. */
export function identifiantAffiche(slug: unknown): string | null {
  if (typeof slug !== 'string') return null;
  const propre = slug.trim().replace(/^@+/, '');
  return propre ? `@${propre}` : null;
}

export type ChiffreProfil = { valeur: number; libelle: string };

/**
 * Chiffres du profil (demande du 15/11/2026) : une BOUTIQUE n'affiche que son nombre d'articles ; un VISITEUR n'affiche aucun chiffre. Valeur illisible (null) : rien n'est affiché.
 */
export function chiffresBoutique(articles: number | null): ChiffreProfil[] {
  return articles === null ? [] : [{ valeur: articles, libelle: 'Articles' }];
}

// ---- Partage du profil ----
/** Page de l'application sur Google Play (la même que dans public/app-version.json, vérifié par un test). */
export const LIEN_PLAY_STORE = 'https://play.google.com/store/apps/details?id=com.ffacilite.app';

export type PlateformeAppareil = 'android' | 'ios' | 'web';

/** Lien de l'application : Google Play sur Android ; sur iPhone / ailleurs, le site (l'application n'est pas encore sur l'App Store). */
export function lienApplication(plateforme: PlateformeAppareil, siteUrl: string): string {
  return plateforme === 'android' ? LIEN_PLAY_STORE : siteUrl;
}

/** Lien d'une boutique : lu par l'application (voir lienEntrantLogique) ; sur le site il mène à Locaux (pas encore de page publique de boutique). */
export function lienBoutique(idBoutique: string, siteUrl: string): string {
  return `${siteUrl}/marketplace?boutique_publique=${encodeURIComponent(idBoutique)}`;
}

/**
 * Texte du partage du profil : un VISITEUR partage le lien de l'application ; un VENDEUR partage sa boutique (son nom, le lien vers sa boutique, et celui de l'application pour
 * ceux qui ne l'ont pas encore).
 */
export function messagePartage(boutique: { id: string; nom: string } | null, plateforme: PlateformeAppareil, siteUrl: string): string {
  const app = lienApplication(plateforme, siteUrl);
  if (!boutique) return `Facilité Locaux : les boutiques près de chez vous, dans une application.\n${app}`;
  return `Ma boutique « ${boutique.nom} » est sur Facilité Locaux.\nVoir ma boutique : ${lienBoutique(boutique.id, siteUrl)}\nL'application : ${app}`;
}

/** Chemin de l'image d'un visiteur dans son dossier (une seule couverture et une seule photo : le même nom, remplacé à chaque changement). */
export function cheminImageVisiteur(userId: string, type: TypeImageProfil): string {
  return `${userId}/locaux-${type === 'couverture' ? 'cover' : 'avatar'}.jpg`;
}

/**
 * Les colonnes « profil Locaux » du visiteur n'existent qu'après la migration : tant qu'elles sont absentes de la ligne du profil, on ne propose pas de changer l'image
 * (l'appui enverrait une écriture que la base refuserait).
 */
export function visiteurPeutChoisirImages(profil: Record<string, unknown> | null | undefined): boolean {
  return Boolean(profil) && 'locaux_cover_url' in (profil as Record<string, unknown>) && 'locaux_avatar_url' in (profil as Record<string, unknown>);
}
