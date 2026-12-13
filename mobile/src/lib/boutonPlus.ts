import { useSyncExternalStore } from 'react';

// Le bouton flottant « + » de Facilité recouvre le bas de la page : un écran qui a son propre bouton en bas (« Écrire un e-mail » et son
// « Envoyer ») le retire le temps qu'il est affiché.
let demandes = 0;
const abonnes = new Set<() => void>();
const prevenir = () => abonnes.forEach((f) => f());

/** Retire le « + » ; rend la fonction qui le remet. */
export function masquerBoutonPlus(): () => void {
  demandes += 1;
  prevenir();
  return () => {
    demandes -= 1;
    prevenir();
  };
}

export function useBoutonPlusMasque(): boolean {
  return useSyncExternalStore(
    (f) => {
      abonnes.add(f);
      return () => abonnes.delete(f);
    },
    () => demandes > 0,
    () => false
  );
}
