// Taille du libellé d'un onglet des barres du bas (Facilité et Locaux), pour qu'il tienne TOUJOURS sur une seule ligne.
//
// Avant (14/11/2026) : texte fixe de 10,5 px, sans limite de ligne. « Autour de moi » mesure 71,7 px de large en gras à 10,5 px (mesuré) et un onglet
// fait 1/5 de l'écran : 64 px à 320 px, 69 px à 344 px, 72 px à 360 px. Le libellé passait donc sur DEUX lignes (« Autour de / moi ») dès que l'écran faisait
// 344 px ou moins, et sur tous les téléphones dès que le texte est agrandi dans les réglages d'Android.
//
// Ici : on réduit la police juste ce qu'il faut (jamais sous 8 px, jamais au-dessus de 10,5 px). Le plus long libellé, « Autour de moi », mesure
// 6,83 em en gras ; on compte 7,2 em (5 % de marge pour les polices d'Android) et 4 px de marge dans l'onglet.
export const TAILLE_LIBELLE_NORMALE = 10.5;
export const TAILLE_LIBELLE_MIN = 8;
const LARGEUR_EM_PLUS_LONG_LIBELLE = 7.2;
const MARGE_ONGLET = 4;

export function tailleLibelleOnglet(largeurEcran: number, nombreOnglets: number): number {
  if (!(largeurEcran > 0) || !(nombreOnglets > 0)) return TAILLE_LIBELLE_NORMALE;
  const disponible = largeurEcran / nombreOnglets - MARGE_ONGLET;
  const taille = disponible / LARGEUR_EM_PLUS_LONG_LIBELLE;
  return Math.round(Math.max(TAILLE_LIBELLE_MIN, Math.min(TAILLE_LIBELLE_NORMALE, taille)) * 10) / 10;
}
