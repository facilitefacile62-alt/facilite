import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

const FOND = '#F2F0EA';
const VERT = '#10B981';

/**
 * En-tête du Profil, façon réseau social (modèle fourni le 14/11/2026) : la photo de COUVERTURE occupe toute la largeur et s'estompe vers le fond de la page ; le nom (gros),
 * la ligne sous le nom et « Modifier infos » sont posés en bas à gauche, la photo de profil (rond à bord blanc, bouton « + ») en bas à droite. Un bouton rond « appareil photo »
 * en haut à droite change ou retire la couverture. Sans couverture : un dégradé vert doux à la place et un bouton « Ajouter une couverture ».
 */
export default function EnteteProfil({
  couverture,
  nom,
  sousTitre,
  avatar,
  iconeNom,
  libelleModifier,
  enCours,
  compact,
  onCouverture,
  onPhoto,
  onModifier,
}: {
  couverture?: string | null;
  nom: string;
  sousTitre: string;
  avatar: ReactNode;
  iconeNom?: ReactNode;
  libelleModifier: string;
  enCours: boolean;
  compact: boolean;
  onCouverture: () => void;
  onPhoto: () => void;
  onModifier: () => void;
}) {
  const hauteur = compact ? 184 : 244;
  const rond = compact ? 78 : 94;
  return (
    <View style={{ height: hauteur, backgroundColor: FOND }}>
      {couverture ? (
        <Image source={{ uri: couverture }} alt="Photo de couverture" style={StyleSheet.absoluteFill} contentFit="cover" />
      ) : (
        <LinearGradient colors={['#BFE3D3', '#DCEFE6']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      )}
      {/* Fondu vers le fond de la page : le texte du bas reste lisible quelle que soit la photo. */}
      <LinearGradient
        pointerEvents="none"
        colors={['rgba(242,240,234,0)', 'rgba(242,240,234,0.05)', 'rgba(242,240,234,0.78)', FOND]}
        locations={[0, 0.3, 0.68, 0.9]}
        style={StyleSheet.absoluteFill}
      />

      <Pressable
        onPress={onCouverture}
        disabled={enCours}
        accessibilityRole="button"
        accessibilityLabel={couverture ? 'Photo de couverture : changer ou retirer' : 'Ajouter une photo de couverture'}
        className="absolute flex-row items-center justify-center gap-1.5 rounded-full"
        style={{ top: 10, right: 12, height: 38, minWidth: 38, paddingHorizontal: couverture ? 0 : 12, backgroundColor: 'rgba(17,24,39,0.58)' }}>
        {enCours ? <ActivityIndicator color="#fff" /> : <Ionicons name="camera-outline" size={19} color="#fff" />}
        {couverture ? null : <Text className="text-[12px] font-extrabold text-white">Ajouter une couverture</Text>}
      </Pressable>

      <View className="absolute flex-row items-end" style={{ left: 16, right: 16, bottom: 10, gap: 12 }}>
        <View className="flex-1 min-w-0">
          <View className="flex-row items-center gap-1.5">
            {iconeNom}
            <Text className="flex-1 font-black text-[#111]" style={{ fontSize: compact ? 21 : 25 }} numberOfLines={1}>
              {nom}
            </Text>
          </View>
          {sousTitre ? (
            <Text className="text-[12.5px] mt-0.5" style={{ color: 'rgba(0,0,0,0.5)' }} numberOfLines={compact ? 1 : 2}>
              {sousTitre}
            </Text>
          ) : null}
          <Pressable
            onPress={onModifier}
            accessibilityRole="button"
            className="flex-row items-center gap-1.5 self-start rounded-full bg-white px-3.5 mt-2.5"
            style={{ height: 34, borderWidth: 1, borderColor: 'rgba(0,0,0,0.08)' }}>
            <Ionicons name="pencil" size={13} color="#1A1A1A" />
            <Text className="text-[12px] font-bold text-[#1A1A1A]">{libelleModifier}</Text>
          </Pressable>
        </View>

        <Pressable
          onPress={onPhoto}
          accessibilityRole="button"
          accessibilityLabel="Photo de profil"
          className="items-center justify-center rounded-full"
          style={{ width: rond, height: rond, borderWidth: 3, borderColor: '#fff', backgroundColor: '#E8E4DA', marginBottom: 2 }}>
          {avatar}
          <View
            className="absolute items-center justify-center rounded-full border-2 border-white"
            style={{ bottom: -2, right: -2, width: 26, height: 26, backgroundColor: VERT }}>
            <Ionicons name="add" size={15} color="#fff" />
          </View>
        </Pressable>
      </View>
    </View>
  );
}
