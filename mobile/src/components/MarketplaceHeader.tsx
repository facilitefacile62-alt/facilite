import { Ionicons } from '@expo/vector-icons';
import { useRouter, type Href } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View, useWindowDimensions } from 'react-native';

import BasculePlateforme from '@/components/BasculePlateforme';
import PanneauNotifications from '@/components/PanneauNotifications';
import PastilleCompteur from '@/components/PastilleCompteur';
import PastilleMiseAJour from '@/components/PastilleMiseAJour';
import { useMiseAJour } from '@/lib/miseAJour';
import { useCompteursNonLus } from '@/lib/useCompteursNonLus';

// En-tête de la plateforme Marketplace (maquettes 15, 16, 17, 28 à 32, 36) :
// bande #e3dbcc, « Marketplace » en bleu, cloche avec pastille réelle,
// loupe dans sa pastille grise, menu.
//
// Les notifications ne sont pas propres à une plateforme : le panneau est
// le même que côté Facilité, il lit la même table.
const FOND = '#e3dbcc';
const BLEU = '#2563EB';

export default function MarketplaceHeader() {
  const router = useRouter();
  // Écran de 320 points : tout se resserre pour que l'icône menu reste entière.
  const etroit = useWindowDimensions().width < 340;
  const maj = useMiseAJour();
  const [notifsOuvertes, setNotifsOuvertes] = useState(false);
  const compteurs = useCompteursNonLus();

  return (
    <View className="flex-row items-center py-3" style={{ backgroundColor: FOND, gap: etroit ? 6 : 12, paddingHorizontal: etroit ? 10 : 16 }}>
      {/* Logo boutique dans son disque bleu pâle + « Locaux » en bleu. */}
      <Pressable onPress={() => router.navigate('/marketplace')} accessibilityLabel="Accueil Locaux" className="flex-row items-center gap-2">
        <View className="items-center justify-center" style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: '#DCE8FD' }}>
          <Ionicons name="storefront" size={18} color={BLEU} />
        </View>
        <Text className="text-[19px] font-black" style={{ color: BLEU, letterSpacing: -0.3 }}>
          Locaux
        </Text>
      </Pressable>
      {/* Même disposition que Facilité (choix du 20/10/2026) : bascule à droite, puis loupe, cloche et menu. */}
      <View className="flex-1" />
      <BasculePlateforme plateforme="locaux" />
      <Pressable
        onPress={() => router.push('/marketplace/recherche')}
        accessibilityLabel="Rechercher"
        className="w-9 h-9 rounded-full items-center justify-center"
        style={{ backgroundColor: 'rgba(0,0,0,0.08)' }}>
        <Ionicons name="search" size={18} color="#1A1A1A" />
      </Pressable>
      <Pressable onPress={() => setNotifsOuvertes(true)} accessibilityLabel="Notifications" hitSlop={8}>
        <View>
          <Ionicons name="notifications-outline" size={20} color="#1A1A1A" />
          {/* La cloche de Locaux ne compte pas les documents livrés (ils concernent Facilité) : le compteur des livraisons est retiré du total. */}
          <PastilleCompteur valeur={Math.max(0, compteurs.notifications - compteurs.documents)} />
        </View>
      </Pressable>
      <Pressable onPress={() => router.push('/marketplace/menu' as Href)} accessibilityLabel="Menu" hitSlop={8}>
        <Ionicons name="menu" size={22} color="#1A1A1A" />
        <PastilleMiseAJour visible={Boolean(maj.disponible)} fond="#e3dbcc" />
      </Pressable>

      <PanneauNotifications visible={notifsOuvertes} onFermer={() => setNotifsOuvertes(false)} plateforme="locaux" />
    </View>
  );
}
