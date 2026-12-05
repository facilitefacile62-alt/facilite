import { useFocusEffect, useNavigation } from 'expo-router';
import { useCallback } from 'react';

import { lierGesteRetour, type NavigationGeste } from '@/lib/sansBalayageRetourLogique';

// Écran où un balayage de gauche à droite ne doit PAS faire revenir en arrière (carte qu'on fait glisser, formation de lecture) :
// tant que l'écran est affiché, le geste de retour de l'iPhone est coupé pour l'écran ET pour ses parents ; il est rétabli dès qu'on
// quitte l'écran. Les boutons de fermeture et de retour de l'écran restent les seuls moyens de sortir.
// (Sur Android, le retour du système n'est pas un geste de la pile : il garde son comportement.)
export function useSansBalayageRetour(): void {
  const navigation = useNavigation() as unknown as NavigationGeste;
  useFocusEffect(
    useCallback(() => {
      lierGesteRetour(navigation, false);
      return () => lierGesteRetour(navigation, true);
    }, [navigation])
  );
}
