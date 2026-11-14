// Dimensions PURES (sans import, testables seules) du bloc du bas de la carte « Autour de moi » de Facilité : bandeau « offres ouvertes », choix Entreprises / Offres, carrousel.
//
// Avant (14/11/2026) : bandeau de 34 px, bascule de 46 px, carrousel de 100 px, écarts de 10 px et marge basse de 12 px = 212 px de haut, soit plus du tiers d'un écran de 568 px.
// Demande de l'utilisateur : « diminue la taille ». Tout est réduit d'environ un quart ; les zones tactiles restent à 44 px grâce à `zoneTactile` (la bascule) et à l'agrandissement
// du toucher des flèches. La colonne de boutons de droite lit la hauteur MESURÉE du bloc (voir miseEnPageCommandesCarte) : elle gagne la place libérée sans autre réglage.
export const BLOC_CARTE = {
  ecartEntreBlocs: 6,
  margeBas: 8,
  bandeau: { paddingVertical: 6, paddingHorizontal: 14, texte: 11.5, icone: 12 },
  bascule: { hauteur: 30, paddingHorizontal: 18, texte: 12.5, cadre: 3, zoneTactile: 7 },
  panneau: { rayon: 18, paddingVertical: 6, hauteurMin: 72 },
  fleche: { taille: 28, haut: 24, icone: 16, zoneTactile: 8 },
  pastille: { largeur: 62, diametre: 34, diametreActif: 40, bordure: 2, bordureActive: 3, nombre: 16, ville: 10.5, texte: 9.5, ecartTexte: 3 },
  offre: { largeur: 108, hauteurImage: 60, titre: 11, entreprise: 10, ecartTexte: 4 },
} as const;
