// Règle PURE (sans import, testable seule) : qu'est-ce qu'un « petit écran » ?
//
// Moins de 690 px de hauteur UTILE (hauteur de la fenêtre moins la barre d'état et la barre de navigation). Sur ces écrans (320×568, 360×640, 375×667 et, avec leurs barres,
// la plupart des 360×720), les écrans de connexion et de premiers pas obligeaient à défiler : mesuré dans l'aperçu web (14/11/2026), il manquait jusqu'à 156 px de contenu
// sous le bord (« Créer un mot de passe », « Nom et prénom » à 320×568). Voir ecranCompact.ts.
export const HAUTEUR_UTILE_PETIT_ECRAN = 690;

export function estPetitEcran(hauteurUtile: number): boolean {
  return hauteurUtile > 0 && hauteurUtile < HAUTEUR_UTILE_PETIT_ECRAN;
}
