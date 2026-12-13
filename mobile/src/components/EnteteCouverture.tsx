import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

// En-tête à photo de couverture (demandes du 13/12/2026) : couverture BASSE sur toute la largeur, avec TOUT le bloc d'identité posé dessus (nom, lieu, boutons en icônes, photo ronde).
// Un voile sombre garde le texte blanc lisible sur n'importe quelle photo, même une affiche déjà écrite. La hauteur suit le contenu : un nom long agrandit la couverture, rien ne se
// recouvre. Un appui sur la photo ouvre la VRAIE photo, en plein écran. Sans photo : le dégradé par défaut.

/** Hauteur à laisser libre en haut de la colonne de gauche pour le bouton « Retour » (12 + 44). */
export const DEGAGEMENT_RETOUR = 56;

export function metriquesCouverture(largeur: number) {
  return {
    /** Diamètre de la photo ronde. */
    rond: Math.min(84, Math.max(68, Math.round(largeur * 0.19))),
  };
}

export function useMetriquesCouverture() {
  const { width } = useWindowDimensions();
  return metriquesCouverture(width);
}

export function urlVisionneuseCouverture(uri: string, titre = 'Photo de couverture'): string {
  return `/document?url=${encodeURIComponent(uri)}&titre=${encodeURIComponent(titre)}&image=1`;
}

type Props = {
  /** Adresse de la photo de couverture ; absente ou vide : le dégradé par défaut. */
  couvertureUri?: string | null;
  degradeParDefaut: [string, string, ...string[]];
  /** Bouton « Retour » posé en haut à gauche. */
  retour: ReactNode;
  /** Bloc d'identité, posé sur le voile (texte clair). Ses conteneurs laissent passer les appuis vers la photo (`pointerEvents: 'box-none'`). */
  children: ReactNode;
};

export default function EnteteCouverture({ couvertureUri, degradeParDefaut, retour, children }: Props) {
  const router = useRouter();
  const uri = typeof couvertureUri === 'string' && couvertureUri.trim() ? couvertureUri : null;

  return (
    <View style={{ overflow: 'hidden', borderBottomLeftRadius: 20, borderBottomRightRadius: 20 }}>
      {uri ? (
        <Pressable
          onPress={() => router.push(urlVisionneuseCouverture(uri) as never)}
          accessibilityRole="imagebutton"
          accessibilityLabel="Voir la photo de couverture"
          style={[StyleSheet.absoluteFill, { backgroundColor: '#D9D4C7' }]}>
          <Image source={{ uri }} alt="Photo de couverture" style={{ width: '100%', height: '100%' }} contentFit="cover" />
        </Pressable>
      ) : (
        <LinearGradient colors={degradeParDefaut} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      )}
      {/* Voile : clair tout en haut, déjà sombre là où le texte commence, quelle que soit la hauteur. */}
      <LinearGradient colors={['rgba(0,0,0,0.08)', 'rgba(0,0,0,0.62)']} style={{ position: 'absolute', left: 0, right: 0, top: 0, height: DEGAGEMENT_RETOUR, pointerEvents: 'none' }} />
      <LinearGradient colors={['rgba(0,0,0,0.62)', 'rgba(0,0,0,0.8)']} style={{ position: 'absolute', left: 0, right: 0, top: DEGAGEMENT_RETOUR, bottom: 0, pointerEvents: 'none' }} />
      {children}
      <View style={{ position: 'absolute', top: 12, left: 16 }}>{retour}</View>
    </View>
  );
}
