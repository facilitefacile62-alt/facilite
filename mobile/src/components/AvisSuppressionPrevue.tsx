// À la connexion, si le compte doit être supprimé : se reconnecter n'annule plus rien, on le propose.
import { useEffect, useRef } from 'react';
import { Alert } from 'react-native';

import { useAuth } from '@/context/AuthContext';
import { useT } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { dateCourte } from '@/lib/suppressionCompte';

export default function AvisSuppressionPrevue() {
  const { session, profile, profilChargePour, refreshProfile } = useAuth();
  const t = useT();
  const dejaDit = useRef<string | null>(null);

  const id = session?.user.id;
  // Seulement sur le profil lu en base (pas la copie gardée sur le téléphone, qui peut dater).
  const prevueLe = id && profilChargePour === id && profile?.id === id ? (profile.deleted_at as string | null | undefined) : null;

  useEffect(() => {
    if (!id || !prevueLe || dejaDit.current === `${id}:${prevueLe}`) return;
    dejaDit.current = `${id}:${prevueLe}`;

    const annuler = async () => {
      const { data: ok, error } = await supabase.rpc('cancel_own_account_deletion');
      if (error || !ok) {
        Alert.alert(t('Suppression prévue'), t('Annulation impossible pour le moment. Réessaie plus tard.'));
        return;
      }
      await refreshProfile();
      Alert.alert(t('Suppression annulée. Ton compte reste actif.'));
    };

    Alert.alert(t('Suppression prévue'), `${t('Ton compte sera supprimé le')} ${dateCourte(prevueLe)}.`, [
      { text: t('Garder la suppression'), style: 'cancel' },
      { text: t('Annuler la suppression'), onPress: () => void annuler() },
    ]);
  }, [id, prevueLe, refreshProfile, t]);

  return null;
}
