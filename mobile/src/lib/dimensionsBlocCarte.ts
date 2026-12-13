// Dimensions PURES (sans import, testables seules) du bloc du bas de la carte « Autour de moi » de Facilité : bandeau « offres ouvertes », choix Entreprises / Offres, carrousel.
//
// Avant (14/11/2026) : bandeau de 34 px, bascule de 46 px, carrousel de 100 px, écarts de 10 px et marge basse de 12 px = 212 px de haut, soit plus du tiers d'un écran de 568 px.
// Demande de l'utilisateur : « diminue la taille ». Tout est réduit d'environ un quart ; les zones tactiles restent à 44 px grâce à `zoneTactile` (la bascule) et à l'agrandissement
// du toucher des flèches. La colonne de boutons de droite lit la hauteur MESURÉE du bloc (voir miseEnPageCommandesCarte) : elle gagne la place libérée sans autre réglage.
// Demande du 13/12/2026 : « l'épaisseur doit être égale à celle du cercle », « pareil pour tous les téléphones ». Le nom et le lieu passent À CÔTÉ du cercle (avant : dessous) :
// la barre fait la hauteur du cercle (46 px au lieu d'environ 85). Valable aussi pour les articles et les offres : vignette de la taille du cercle, texte à côté.
export const BLOC_CARTE = {
  ecartEntreBlocs: 6,
  margeBas: 8,
  bandeau: { paddingVertical: 6, paddingHorizontal: 14, texte: 11.5, icone: 12 },
  bascule: { hauteur: 30, paddingHorizontal: 18, texte: 12.5, cadre: 3, zoneTactile: 7 },
  panneau: { rayon: 23, paddingVertical: 3, hauteurMin: 46, marge: 14 },
  fleche: { taille: 28, haut: 9, icone: 16, zoneTactile: 8 },
  pastille: { diametre: 36, diametreActif: 40, bordure: 2, bordureActive: 3, nombre: 15, ville: 10.5, texte: 9.5, ecartTexte: 6 },
  offre: { cote: 40, titre: 11, entreprise: 10 },
  element: { largeurMin: 110, ecart: 12, marge: 4, zoneTactile: 3 },
} as const;

// Largeur d'un élément de la barre : autant d'éléments ENTIERS que l'écran en tient (un seul à 320 px, deux sur les autres téléphones), pour qu'aucun nom ne soit coupé au bord.
export function largeurElementCarte(largeurEcran: number): { largeur: number; visibles: number } {
  const { largeurMin, ecart, marge } = BLOC_CARTE.element;
  // écran − marges du bloc − place des deux flèches − marge intérieure de la rangée
  const place = largeurEcran - 2 * BLOC_CARTE.panneau.marge - 2 * (BLOC_CARTE.fleche.taille + 10) - 2 * marge;
  const visibles = Math.max(1, Math.floor((place + ecart) / (largeurMin + ecart)));
  return { largeur: Math.floor((place - (visibles - 1) * ecart) / visibles), visibles };
}
