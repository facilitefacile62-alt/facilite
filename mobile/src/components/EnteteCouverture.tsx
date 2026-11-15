import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, useWindowDimensions, View } from 'react-native';

// En-tête de profil à photo de couverture (Facilité et Locaux), façon profil TikTok : la couverture occupe le haut sur toute la largeur et se fond PROGRESSIVEMENT dans la couleur de la
// page ; le nom se pose au milieu du fondu, à gauche, et la photo ronde, grande, à droite, à moitié sur la photo et à moitié sur la page (demande du 15/11/2026 : « je veux ça, mais garde
// notre propre écriture : juste la disposition de la photo de profil et de la couverture, et le dégradé »). Un appui sur la couverture ouvre la VRAIE photo, en plein écran.
// Sans couverture, rien ne change : le contenu s'affiche seul, comme avant.
//
// Toutes les dimensions suivent la LARGEUR de l'écran (comme sur TikTok), pas des pixels fixes : sur une tablette la couverture ne devient plus une mince bande.
export type MetriquesCouverture = {
  /** Hauteur de la couverture (photo + fondu). */
  hauteur: number;
  /** Hauteur du fondu, en bas de la couverture (la moitié). */
  fondu: number;
  /** Diamètre de la photo ronde. */
  rond: number;
  /** De combien le nom et la photo ronde remontent sur la couverture. */
  chevauchement: number;
};

export function metriquesCouverture(largeur: number): MetriquesCouverture {
  const hauteur = Math.min(400, Math.max(190, Math.round(largeur * 0.5)));
  const fondu = Math.round(hauteur * 0.5);
  // 26 % de la largeur (comme sur la capture TikTok), de 100 à 110 px : sur une tablette elle ne grossit plus (elle montait à 150 px, « trop grande », 15/11/2026).
  const rond = Math.min(110, Math.max(100, Math.round(largeur * 0.26)));
  // Le haut du rond (et du nom, aligné dessus) tombe à 37 % du fondu en partant de son début, comme sur la capture TikTok de référence : le rond est alors à moitié sur la photo, à moitié
  // sur la page, et le nom est assez délavé pour rester lisible sur n'importe quelle photo.
  const chevauchement = Math.round(fondu * 0.63);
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
  /** Nom, sous-titre, photo ronde, boutons : posés dans la partie fondue de la couverture. */
  children: ReactNode;
  /**
   * Couverture PAR DÉFAUT (dégradé de ces couleurs, en diagonale) quand il n'y a pas de photo : la mise en page reste la même. Absente : sans photo, le contenu s'affiche seul, comme avant
   * (Profil Facilité, page d'une boutique).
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
