import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import type { ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';

import AvatarProfil from '@/components/AvatarProfil';
import EnteteCouverture, { useMetriquesCouverture } from '@/components/EnteteCouverture';
import PastilleCompteur from '@/components/PastilleCompteur';
import { formaterChiffre, type ChiffreProfil } from '@/lib/profilLocauxLogique';

// En-tête du profil Locaux, mise en page façon TikTok (demande du 15/11/2026) :
//  - grande couverture sur toute la largeur, fondue vers le bas (dégradé aux couleurs de Locaux quand il n'y a pas de photo) ;
//  - retour, notifications et partager sur la couverture, chacun dans un rond sombre ;
//  - photo ronde à contour blanc, à droite, à cheval sur le bas de la couverture (sans photo : l'avatar actuel, l'initiale du nom) ;
//  - dessous, à gauche : le nom en gros, puis les chiffres côte à côte (ni @identifiant ni badge « vérifié » : retirés le 15/11/2026).
const VERT = '#10B981';
const COULEURS_PAR_DEFAUT: [string, string, ...string[]] = ['#0d3b34', '#0f766e', '#34d399'];
// Aspect « bouton à bordure » du nom et des chiffres : fond blanc, bordure noire de 1 px, coins arrondis, un peu d'air.
const STYLE_BOUTON = { backgroundColor: '#fff', borderWidth: 1, borderColor: '#1A1A1A', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 8 } as const;

function RondSombre({ icone, libelle, onPress, pastille }: { icone: keyof typeof Ionicons.glyphMap; libelle: string; onPress?: () => void; pastille?: number }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={libelle}
      hitSlop={6}
      className="items-center justify-center"
      style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.45)' }}>
      <Ionicons name={icone} size={20} color="#fff" />
      {pastille ? <PastilleCompteur valeur={pastille} /> : null}
    </Pressable>
  );
}

type Props = {
  /** Couleur de fond de la page (la couverture s'y fond). */
  fond: string;
  /** Zone système du haut (encoche, barre d'état) : la couverture commence tout en haut de l'écran. */
  margeHaut: number;
  couvertureUri?: string | null;
  photoUri?: string | null;
  nom: string;
  chiffres: ChiffreProfil[];
  onRetour: () => void;
  onNotifications?: () => void;
  notificationsNonLues?: number;
  onPartager?: () => void;
  /** Si défini : un petit bouton « appareil photo » sur la couverture. */
  onChangerCouverture?: () => void;
  /** Si défini : un « + » sur la photo ronde. */
  onChangerPhoto?: () => void;
  /** Sous les chiffres (boutons, texte). */
  enfants?: ReactNode;
};

export default function EnteteProfilLocaux({
  fond,
  margeHaut,
  couvertureUri,
  photoUri,
  nom,
  chiffres,
  onRetour,
  onNotifications,
  notificationsNonLues,
  onPartager,
  onChangerCouverture,
  onChangerPhoto,
  enfants,
}: Props) {
  const couv = useMetriquesCouverture();
  return (
    <EnteteCouverture
      couvertureUri={couvertureUri}
      fond={fond}
      margeHaut={margeHaut}
      degradeParDefaut={COULEURS_PAR_DEFAUT}
      retour={<RondSombre icone="chevron-back" libelle="Retour" onPress={onRetour} />}
      actions={
        <>
          {onNotifications ? <RondSombre icone="notifications-outline" libelle="Notifications" onPress={onNotifications} pastille={notificationsNonLues} /> : null}
          {onPartager ? <RondSombre icone="arrow-redo-outline" libelle="Partager" onPress={onPartager} /> : null}
        </>
      }
      coin={
        onChangerCouverture ? (
          <Pressable
            onPress={onChangerCouverture}
            accessibilityRole="button"
            accessibilityLabel="Changer la photo de couverture"
            className="flex-row items-center gap-1.5 rounded-full"
            style={{ height: 34, paddingHorizontal: 12, backgroundColor: 'rgba(0,0,0,0.45)' }}>
            <Ionicons name="camera-outline" size={16} color="#fff" />
            <Text className="text-[12px] font-bold text-white">Couverture</Text>
          </Pressable>
        ) : undefined
      }>
      <View className="px-4">
        <View className="flex-row items-start gap-3">
          <View className="flex-1 min-w-0">
            {/* Le nom et chaque chiffre sont posés dans un « bouton » à bordure (demande du 15/11/2026) : fond blanc, bordure noire fine, coins arrondis (comme l'onglet actif du Profil). */}
            <View className="self-start" style={STYLE_BOUTON} accessibilityRole="header">
              <Text className="text-[26px] font-black text-[#1A1A1A]" numberOfLines={2}>
                {nom}
              </Text>
            </View>
            {chiffres.length > 0 ? (
              <View className="flex-row flex-wrap mt-2" style={{ columnGap: 8, rowGap: 8 }}>
                {chiffres.map((c) => (
                  <View key={c.libelle} style={STYLE_BOUTON}>
                    <Text className="text-[20px] font-black text-[#1A1A1A]">{formaterChiffre(c.valeur)}</Text>
                    <Text className="text-[13px]" style={{ color: 'rgba(0,0,0,0.5)' }}>
                      {c.libelle}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}
          </View>
          <Pressable
            onPress={onChangerPhoto}
            disabled={!onChangerPhoto}
            accessibilityRole={onChangerPhoto ? 'button' : 'image'}
            accessibilityLabel={onChangerPhoto ? 'Changer la photo de profil' : 'Photo de profil'}
            className="rounded-full items-center justify-center"
            style={{ width: couv.rond, height: couv.rond, borderWidth: 3, borderColor: '#fff', backgroundColor: '#E8E4DA' }}>
            {photoUri ? (
              <View style={{ width: couv.rond - 6, height: couv.rond - 6, borderRadius: (couv.rond - 6) / 2, overflow: 'hidden' }}>
                <Image source={{ uri: photoUri }} alt="Photo de profil" style={{ width: '100%', height: '100%' }} contentFit="cover" />
              </View>
            ) : (
              <AvatarProfil valeur={null} nom={nom} taille={couv.rond - 6} fond="#E8E4DA" />
            )}
            {onChangerPhoto ? (
              <View className="absolute -bottom-0.5 -right-0.5 w-7 h-7 rounded-full items-center justify-center border-2" style={{ backgroundColor: VERT, borderColor: fond }}>
                <Ionicons name="add" size={16} color="#fff" />
              </View>
            ) : null}
          </Pressable>
        </View>
        {enfants}
      </View>
    </EnteteCouverture>
  );
}
