// Règle PURE (sans aucun import : testable seule) du geste « balayage de gauche à droite = retour » de iPhone.
// Une navigation d'écran peut se couper ou se rétablir ; ses parents (piles imbriquées, ex. les écrans de Locaux) aussi, sinon le geste du parent reste actif.
export type NavigationGeste = {
  setOptions: (options: { gestureEnabled: boolean }) => void;
  getParent: () => NavigationGeste | undefined;
};

/** Coupe (actif = false) ou rétablit (actif = true) le geste de retour de l'écran et de tous ses parents. */
export function lierGesteRetour(navigation: NavigationGeste | undefined, actif: boolean): void {
  for (let courant = navigation; courant; courant = courant.getParent()) courant.setOptions({ gestureEnabled: actif });
}
