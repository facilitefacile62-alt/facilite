// « Bloquer » dans la messagerie. La base refuse elle-même les messages entre deux personnes bloquées (migration
// 20261212120000) ; tant qu'elle n'est pas appliquée, la lecture échoue et rien n'est proposé.
import { useEffect, useState } from 'react';
import { Alert } from 'react-native';

import { useT } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';

/**
 * @param autreId l'autre participant (undefined : rien à bloquer, par exemple l'équipe Facilité)
 * @returns bloque : null tant qu'on ne sait pas ou si le blocage n'est pas disponible
 */
export function useBlocage(autreId: string | undefined) {
  const t = useT();
  const [etat, setEtat] = useState<{ id: string; bloque: boolean } | null>(null);

  useEffect(() => {
    if (!autreId) return;
    let annule = false;
    supabase
      .from('utilisateurs_bloques')
      .select('bloque_id')
      .eq('bloque_id', autreId)
      .limit(1)
      .then(({ data, error }) => {
        if (!annule && !error) setEtat({ id: autreId, bloque: (data ?? []).length > 0 });
      });
    return () => {
      annule = true;
    };
  }, [autreId]);

  const bloque = autreId && etat?.id === autreId ? etat.bloque : null;

  const appliquer = async (bloquer: boolean) => {
    if (!autreId) return;
    const { error } = await supabase.rpc(bloquer ? 'bloquer_utilisateur' : 'debloquer_utilisateur', { p_id: autreId });
    if (error) {
      Alert.alert(t('Action impossible pour le moment.'), error.message);
      return;
    }
    setEtat({ id: autreId, bloque: bloquer });
  };

  const basculer = () => {
    if (bloque) {
      void appliquer(false);
      return;
    }
    Alert.alert(t('Bloquer cette personne ?'), t('Vous ne pourrez plus vous écrire.'), [
      { text: t('Annuler'), style: 'cancel' },
      { text: t('Bloquer'), style: 'destructive', onPress: () => void appliquer(true) },
    ]);
  };

  return { bloque, basculer };
}
