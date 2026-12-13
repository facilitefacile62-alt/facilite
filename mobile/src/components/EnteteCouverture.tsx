import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

// En-tête à photo de couverture (demandes du 13/12/2026) : la couverture occupe le haut sur toute la largeur et TOUT le bloc d'identité est posé dessus (nom, lieu, boutons, photo ronde)
// pour prendre peu de place. Un voile sombre, plus foncé vers le bas, garde le texte blanc lisible sur n'importe quelle photo, même une affiche déjà écrite. La hauteur suit le contenu :
// un nom long agrandit la couverture, rien ne se recouvre. Un appui sur la photo ouvre la VRAIE photo, en plein écran. Sans photo : le dégradé par défaut.

export function metriquesCouverture(largeur: number) {
  return {
    /** Bande de photo sans voile au-dessus du texte ; le bouton « Retour » y tient (12 + 44). */
    bandeau: Math.min(140, Math.max(64, Math.round(largeur * 0.22))),
    /** Diamètre de la photo ronde. */
    rond: Math.min(100, Math.max(76, Math.round(largeur * 0.22))),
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
  const { bandeau } = useMetriquesCouverture();
  const uri = typeof couvertureUri === 'string' && couvertureUri.trim() ? couvertureUri : null;

  return (
    <View style={{ overflow: 'hidden', borderBottomLeftRadius: 22, borderBottomRightRadius: 22 }}>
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
      <View style={{ height: bandeau, pointerEvents: 'none' }} />
      <View style={{ pointerEvents: 'box-none' }}>
        <LinearGradient colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.74)']} style={{ position: 'absolute', left: 0, right: 0, top: -44, height: 44, pointerEvents: 'none' }} />
        <LinearGradient colors={['rgba(0,0,0,0.74)', 'rgba(0,0,0,0.85)']} style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]} />
        {children}
      </View>
      <View style={{ position: 'absolute', top: 12, left: 16 }}>{retour}</View>
    </View>
  );
}
