// Taille du bandeau vert de direction du guidage « Démarrer » : règle PURE (sans import), testable seule.
//
// Le bandeau (distance du prochain virage en grand, consigne dessous) est posé EN HAUT de la carte, là où se trouve la suite du trajet quand la carte pivote dans le sens de la marche.
// Il ne doit jamais grandir au point de cacher le trajet (relevé le 14/11/2026) : ni parce que la consigne passe sur deux lignes, ni parce que le téléphone agrandit les écritures
// (réglage « Taille de la police » d'Android, fréquent sur tablette). Il garde donc une hauteur maximale, une part fixe de la hauteur de l'écran.
export const PART_MAX_BANDEAU = 0.16;
export const HAUTEUR_MAX_BANDEAU_PAR_DEFAUT = 120;

export function hauteurMaxBandeau(hauteurEcran: number): number {
  if (!(hauteurEcran > 0)) return HAUTEUR_MAX_BANDEAU_PAR_DEFAUT;
  return Math.round(hauteurEcran * PART_MAX_BANDEAU);
}
