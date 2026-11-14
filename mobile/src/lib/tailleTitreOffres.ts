// Règle PURE (sans import, testable seule) : taille du titre « Offres d'Emploi Disponibles » du bandeau vert de la page Offres.
//
// Le titre est seul dans le bandeau et doit tenir sur UNE ligne à toutes les largeurs de téléphone (320 à 430 px). Il mesure environ 15 em en gras ; on compte 16 em par prudence
// (la police d'Android, en graisse 900, est un peu plus large que celle de l'aperçu web). L'espace disponible est la largeur de l'écran moins la marge de la liste (12 px × 2),
// moins le remplissage du bandeau (18 px × 2), moins 2 px de sécurité. La taille normale (19 px) est atteinte dès 366 px de large, rien n'est agrandi au-delà.
export const TAILLE_TITRE_OFFRES_NORMALE = 19;
export const TAILLE_TITRE_OFFRES_MIN = 14;
export const LARGEUR_TITRE_OFFRES_EN_EM = 16;
export const MARGES_HORIZONTALES_BANDEAU_OFFRES = 12 * 2 + 18 * 2 + 2;

export function taillePoliceTitreOffres(largeurEcran: number): number {
  if (!(largeurEcran > 0)) return TAILLE_TITRE_OFFRES_NORMALE;
  const taille = Math.floor(((largeurEcran - MARGES_HORIZONTALES_BANDEAU_OFFRES) / LARGEUR_TITRE_OFFRES_EN_EM) * 10) / 10;
  return Math.max(TAILLE_TITRE_OFFRES_MIN, Math.min(TAILLE_TITRE_OFFRES_NORMALE, taille));
}
