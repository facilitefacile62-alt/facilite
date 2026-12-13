import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, useWindowDimensions, View } from 'react-native';

// En-tête à photo de couverture, inspiré d’un profil TikTok (demande du 13/12/2026) : la couverture occupe le haut sur toute la largeur et son bas se fond dans la couleur de la page ; la
// photo ronde, grande, à droite, est à moitié sur la couverture et à moitié sur la page. AUCUN TEXTE ne se pose sur la couverture : le nom commence sous elle (une couverture de boutique
// est souvent une affiche déjà écrite). Un appui sur la couverture ouvre la VRAIE photo, en plein écran. Sans photo : le dégradé par défaut.
//
// Les dimensions suivent la LARGEUR de l’écran, avec un minimum et un maximum.
export type MetriquesCouverture = {
  /** Hauteur de la couverture (photo + fondu). */
  hauteur: number;
  /** Hauteur du fondu, en bas de la couverture. */
  fondu: number;
  /** Diamètre de la photo ronde. */
  rond: number;
  /** De combien la photo ronde remonte sur la couverture : la moitié de son diamètre. */
  chevauchement: number;
};

export function metriquesCouverture(largeur: number): MetriquesCouverture {
  const hauteur = Math.min(400, Math.max(160, Math.round(largeur * 0.45)));
  const fondu = Math.round(hauteur * 0.35);
  // 26 % de la largeur, de 100 à 110 px : sur une tablette la photo ronde ne grossit plus (elle montait à 150 px, « trop grande », 15/11/2026).
  const rond = Math.min(110, Math.max(100, Math.round(largeur * 0.26)));
  const chevauchement = Math.round(rond / 2);
  return { hauteur, fondu, rond, chevauchement };
}

export function useMetriquesCouverture(): MetriquesCouverture {
  const { width } = useWindowDimensions();
  return metriquesCouverture(width);
}

export function urlVisionneuseCouverture(uri: string, titre = 'Photo de couverture'): string {
  return `/document?url=${encodeURIComponent(uri)}&titre=${encodeURIComponent(titre)}&image=1`;
}

type Props = {
  /** Adresse de la photo de couverture ; absente ou vide : pas de couverture. */
  couvertureUri?: string | null;
  /** Couleur de fond de la page (la couverture s'y fond). */
  fond: string;
  /** Bouton « Retour » posé sur la couverture, en haut à gauche (si une couverture est affichée). */
  retour?: ReactNode;
  /** Nom, sous-titre, photo ronde, boutons. Ils remontent de `chevauchement` : le texte doit se décaler d'autant pour rester sous la couverture. */
  children: ReactNode;
  /**
   * Couverture PAR DÉFAUT (dégradé de ces couleurs, en diagonale) quand il n'y a pas de photo : la mise en page reste la même. Absente : sans photo, le contenu s'affiche seul.
   */
  degradeParDefaut?: [string, string, ...string[]];
  /** Hauteur de la zone système du haut (encoche, barre d'état) quand la couverture commence tout en haut de l'écran : elle s'ajoute à la couverture, les boutons descendent d'autant. */
  margeHaut?: number;
  /** Boutons posés sur la couverture, en haut à droite (notifications, partager). */
  actions?: ReactNode;
  /** Élément posé sur la couverture, en bas à droite, juste au-dessus de la photo ronde (par exemple « changer la couverture »). */
  coin?: ReactNode;
};

export default function EnteteCouverture({ couvertureUri, fond, retour, children, degradeParDefaut, margeHaut = 0, actions, coin }: Props) {
  const router = useRouter();
  const m = useMetriquesCouverture();
  const uri = typeof couvertureUri === 'string' && couvertureUri.trim() ? couvertureUri : null;
  if (!uri && !degradeParDefaut) return <>{children}</>;
  const hauteur = m.hauteur + margeHaut;

  const image = uri ? (
    <Pressable
      onPress={() => router.push(urlVisionneuseCouverture(uri) as never)}
      accessibilityRole="imagebutton"
      accessibilityLabel="Voir la photo de couverture"
      style={{ height: hauteur, backgroundColor: '#D9D4C7' }}>
      <Image source={{ uri }} alt="Photo de couverture" style={{ width: '100%', height: '100%' }} contentFit="cover" />
        {/* Fondu long et doux (5 paliers, plus transparent en haut) : la photo reste bien visible au-dessus, se délave autour du nom et de la photo ronde, puis disparaît dans la page. */}
        <LinearGradient
          pointerEvents="none"
          colors={[`${fond}00`, `${fond}4D`, `${fond}9E`, `${fond}E0`, fond]}
          locations={[0, 0.25, 0.5, 0.75, 1]}
          style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: m.fondu }}
        />
    </Pressable>
  ) : (
    <View style={{ height: hauteur }}>
      <LinearGradient colors={degradeParDefaut as [string, string, ...string[]]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} />
      <LinearGradient
        pointerEvents="none"
        colors={[`${fond}00`, `${fond}4D`, `${fond}9E`, `${fond}E0`, fond]}
        locations={[0, 0.25, 0.5, 0.75, 1]}
        style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: m.fondu }}
      />
    </View>
  );

  return (
    <View>
      {image}
      {retour ? <View style={{ position: 'absolute', top: margeHaut + 12, left: 16 }}>{retour}</View> : null}
      {actions ? <View style={{ position: 'absolute', top: margeHaut + 12, right: 16, flexDirection: 'row', gap: 10 }}>{actions}</View> : null}
      {coin ? <View style={{ position: 'absolute', right: 16, top: hauteur - m.chevauchement - 46 }}>{coin}</View> : null}
      <View style={{ marginTop: -m.chevauchement }}>{children}</View>
    </View>
  );
}
