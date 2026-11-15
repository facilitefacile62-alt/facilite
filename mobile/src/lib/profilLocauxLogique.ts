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

/** Visiteur : ses favoris et ses commandes (il n'existe pas encore d'abonnements entre comptes). */
export function chiffresVisiteur(favoris: number | null, commandes: number | null): ChiffreProfil[] {
  const liste: ChiffreProfil[] = [];
  if (favoris !== null) liste.push({ valeur: favoris, libelle: 'Favoris' });
  if (commandes !== null) liste.push({ valeur: commandes, libelle: 'Commandes' });
  return liste;
}

/** Boutique : ses articles en vente et ses ventes (commandes livrées). */
export function chiffresBoutique(articles: number | null, ventes: number | null): ChiffreProfil[] {
  const liste: ChiffreProfil[] = [];
  if (articles !== null) liste.push({ valeur: articles, libelle: 'Articles' });
  if (ventes !== null) liste.push({ valeur: ventes, libelle: 'Ventes' });
  return liste;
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
