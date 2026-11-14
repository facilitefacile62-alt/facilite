import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { estPetitEcran } from '@/lib/ecranCompactLogique';

// « Petit écran » : voir ecranCompactLogique.ts pour la règle. Sur un petit écran on retire les textes de détail, on réduit le bandeau vert et l'illustration, pour que les champs
// et le bouton restent visibles sans défiler.
export function useEcranCompact(): boolean {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  return estPetitEcran(height - insets.top - insets.bottom);
}
