// Avant de publier ou d'envoyer quoi que ce soit (message, article, boutique, photo), la personne accepte UNE fois les
// conditions d'utilisation. L'accord est gardé sur son compte (métadonnées Supabase) : pas de table en base.
// Exigé par les règles de Google Play sur les contenus créés par les utilisateurs.
import { useRef } from 'react';
import { Alert, Linking } from 'react-native';

import { useT } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { SITE_URL } from '@/lib/webEcrans';

/** À changer si les conditions changent sur le fond : l'accord est alors redemandé. */
export const VERSION_CONDITIONS = '2026-12-18';

/** @returns exigerConditions() : true si la personne a accepté (maintenant ou auparavant). */
export function useAccordConditions(): () => Promise<boolean> {
  const t = useT();
  // Un double appui pendant la vérification ne doit pas publier deux fois : le second appel répond « non ».
  const enCours = useRef(false);

  const demander = () =>
    new Promise<boolean>((resoudre) => {
      Alert.alert(
        t('Avant de publier'),
        t("En publiant, vous acceptez les conditions d'utilisation : pas d'injures, de harcèlement ni de contenu sexuel. Un contenu signalé peut être retiré et le compte suspendu."),
        [
          {
            text: t('Lire'),
            onPress: () => {
              Linking.openURL(`${SITE_URL}/conditions`).catch(() => {});
              resoudre(false);
            },
          },
          { text: t('Annuler'), style: 'cancel', onPress: () => resoudre(false) },
          { text: t("J'accepte"), onPress: () => resoudre(true) },
        ],
        { cancelable: true, onDismiss: () => resoudre(false) }
      );
    });

  const verifier = async () => {
    const { data } = await supabase.auth.getSession();
    if (data.session?.user?.user_metadata?.conditions_publication === VERSION_CONDITIONS) return true;
    if (!(await demander())) return false;
    const { error } = await supabase.auth.updateUser({ data: { conditions_publication: VERSION_CONDITIONS } });
    if (error) {
      Alert.alert(t('Action impossible pour le moment.'), error.message);
      return false;
    }
    return true;
  };

  return async () => {
    if (enCours.current) return false;
    enCours.current = true;
    try {
      return await verifier();
    } finally {
      enCours.current = false;
    }
  };
}
