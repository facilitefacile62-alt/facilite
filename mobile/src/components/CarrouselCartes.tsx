// Carrousel « cartes distribuées » (Facilité, carte « Autour de moi »). On pousse la carte du dessus d'un geste, dans n'importe quelle direction : elle s'envole,
// passe EN BAS DU PAQUET (elle revient à la fin de la rangée) et la carte d'en dessous prend sa place. Le carrousel ne disparaît jamais, les cartes tournent sans fin.
// Un simple toucher ouvre toujours la carte touchée (le balayage ne se déclenche qu'après 8 px de glissement). Les flèches « Précédent » / « Suivant » font la même chose
// d'un toucher : « Suivant » distribue la carte du dessus, « Précédent » remonte la dernière sur le dessus.
// La logique (qui est dessus, combien de cartes poser, quand un relâchement distribue) est PURE et testée à part : voir @/lib/carrouselCartes.
import { forwardRef, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ForwardedRef, ReactElement, Ref } from 'react';
import { Animated, Easing, PanResponder, View, useWindowDimensions } from 'react-native';
import {
  apresDistribution,
  apresRetour,
  cartesAffichees,
  decisionRelache,
  empreintePaquet,
  estBalayage,
  nombreARendre,
} from '@/lib/carrouselCartes';

export type CarrouselCartesHandle = { suivant: () => void; precedent: () => void };

type Props<T> = {
  donnees: readonly T[];
  cle: (item: T) => string;
  rendu: (item: T) => ReactElement;
  largeurCarte: number;
  ecart?: number;
  marge?: number;
};

const DUREE_ENVOL = 190;
const DUREE_ENTREE = 240;

function CarrouselCartesInterne<T>({ donnees, cle, rendu, largeurCarte, ecart = 12, marge = 12 }: Props<T>, ref: ForwardedRef<CarrouselCartesHandle>) {
  const { width: largeurEcran } = useWindowDimensions();
  const [largeurMesuree, setLargeurMesuree] = useState(0);
  const largeur = largeurMesuree || largeurEcran;
  const total = donnees.length;
  const pas = largeurCarte + ecart;

  // Paquet : si les cartes changent (autre recherche, autres offres), on repart de la première.
  const empreinte = empreintePaquet(donnees.map(cle));
  const [etat, setEtat] = useState({ empreinte, debut: 0, distribuee: '' });
  const debut = etat.empreinte === empreinte ? etat.debut : 0;
  const distribuee = etat.empreinte === empreinte ? etat.distribuee : '';
  const cartes = cartesAffichees(donnees, debut, nombreARendre(largeur, largeurCarte, ecart, marge, total));

  // Valeurs animées : la carte du dessus (suit le doigt) et la rangée du dessous (glisse d'un cran).
  const [v] = useState(() => ({
    dragX: new Animated.Value(0),
    dragY: new Animated.Value(0),
    opaciteDessus: new Animated.Value(1),
    glisseAutres: new Animated.Value(0),
    glisseDessus: new Animated.Value(0),
    entree: new Animated.Value(1),
  }));

  // Dernier état connu, lu par les gestes (créés une seule fois) sans jamais voir un état périmé.
  const vivant = useRef({ debut, total, pas, empreinte, cleDessus: '', occupe: false, attente: null as null | 'avant' | 'arriere', monte: true });
  vivant.current.debut = debut;
  vivant.current.total = total;
  vivant.current.pas = pas;
  vivant.current.empreinte = empreinte;
  vivant.current.cleDessus = cartes.length ? cle(cartes[0]) : '';

  const liberer = () => {
    const s = vivant.current;
    // Garde-fou : un geste ne reste jamais bloqué, même si une animation est interrompue.
    setTimeout(() => { s.occupe = false; }, DUREE_ENVOL + DUREE_ENTREE + 400);
  };

  const revenir = () => {
    Animated.parallel([
      Animated.spring(v.dragX, { toValue: 0, useNativeDriver: false, friction: 7 }),
      Animated.spring(v.dragY, { toValue: 0, useNativeDriver: false, friction: 7 }),
    ]).start();
  };

  // La carte du dessus part dans la direction du geste, la rangée avance d'un cran, puis la carte revient en BAS du paquet.
  const distribuer = (dx: number, dy: number) => {
    const s = vivant.current;
    if (s.occupe || s.total < 2) { revenir(); return; }
    s.occupe = true;
    const norme = Math.max(1, Math.sqrt(dx * dx + dy * dy));
    const portee = Math.max(largeurEcran, 320);
    Animated.parallel([
      Animated.timing(v.dragX, { toValue: (dx / norme) * portee, duration: DUREE_ENVOL, easing: Easing.out(Easing.quad), useNativeDriver: false }),
      Animated.timing(v.dragY, { toValue: (dy / norme) * portee, duration: DUREE_ENVOL, easing: Easing.out(Easing.quad), useNativeDriver: false }),
      Animated.timing(v.opaciteDessus, { toValue: 0, duration: DUREE_ENVOL, useNativeDriver: false }),
      Animated.timing(v.glisseAutres, { toValue: -s.pas, duration: DUREE_ENVOL, easing: Easing.out(Easing.cubic), useNativeDriver: false }),
    ]).start(({ finished }) => {
      if (!s.monte) return;
      if (!finished) { s.occupe = false; return; }
      s.attente = 'avant';
      setEtat({ empreinte: s.empreinte, debut: apresDistribution(s.debut, s.total), distribuee: s.cleDessus });
    });
    liberer();
  };

  // Remonte la dernière carte du paquet sur le dessus : tout glisse d'un cran vers la droite, elle entre par la gauche.
  const remonter = () => {
    const s = vivant.current;
    if (s.occupe || s.total < 2) return;
    s.occupe = true;
    s.attente = 'arriere';
    setEtat({ empreinte: s.empreinte, debut: apresRetour(s.debut, s.total), distribuee: '' });
    liberer();
  };

  // Après CHAQUE changement de carte du dessus, avant l'affichage : on remet les valeurs à zéro (l'image ne saute pas, la rangée a été réordonnée)
  // puis on joue l'entrée de la carte qui arrive.
  useLayoutEffect(() => {
    const s = vivant.current;
    const sens = s.attente;
    s.attente = null;
    if (!sens) return;
    v.dragX.setValue(0);
    v.dragY.setValue(0);
    v.opaciteDessus.setValue(1);
    if (sens === 'avant') {
      v.glisseAutres.setValue(0);
      v.glisseDessus.setValue(0);
      v.entree.setValue(0);
      Animated.timing(v.entree, { toValue: 1, duration: DUREE_ENTREE, easing: Easing.out(Easing.quad), useNativeDriver: false }).start(() => { s.occupe = false; });
    } else {
      v.glisseAutres.setValue(-s.pas);
      v.glisseDessus.setValue(-s.pas);
      Animated.parallel([
        Animated.timing(v.glisseAutres, { toValue: 0, duration: DUREE_ENVOL, easing: Easing.out(Easing.cubic), useNativeDriver: false }),
        Animated.timing(v.glisseDessus, { toValue: 0, duration: DUREE_ENVOL, easing: Easing.out(Easing.cubic), useNativeDriver: false }),
      ]).start(() => { s.occupe = false; });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debut]);

  useLayoutEffect(() => {
    const s = vivant.current;
    s.monte = true;
    return () => { s.monte = false; };
  }, []);

  useImperativeHandle(ref, () => ({ suivant: () => distribuer(-1, 0), precedent: remonter }));

  const gestes = useMemo(
    () =>
      PanResponder.create({
        // On ne prend le geste qu'APRÈS 8 px de glissement : un toucher reste un toucher et ouvre la carte.
        onMoveShouldSetPanResponderCapture: (_e, g) => !vivant.current.occupe && vivant.current.total > 1 && estBalayage(g.dx, g.dy),
        onPanResponderMove: (_e, g) => {
          v.dragX.setValue(g.dx);
          v.dragY.setValue(g.dy);
        },
        onPanResponderRelease: (_e, g) => {
          const vitesse = Math.sqrt(g.vx * g.vx + g.vy * g.vy);
          if (decisionRelache(g.dx, g.dy, vitesse, vivant.current.total) === 'distribuer') distribuer(g.dx, g.dy);
          else revenir();
        },
        onPanResponderTerminate: () => revenir(),
        onPanResponderTerminationRequest: () => false,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const tourne = v.dragX.interpolate({ inputRange: [-320, 0, 320], outputRange: ['-16deg', '0deg', '16deg'] });
  const entreeX = v.entree.interpolate({ inputRange: [0, 1], outputRange: [28, 0] });

  return (
    <View
      onLayout={(e) => setLargeurMesuree(e.nativeEvent.layout.width)}
      style={{ overflow: 'hidden' }}
      accessibilityActions={[{ name: 'increment', label: 'Carte suivante' }, { name: 'decrement', label: 'Carte précédente' }]}
      onAccessibilityAction={(e) => { if (e.nativeEvent.actionName === 'increment') distribuer(-1, 0); else if (e.nativeEvent.actionName === 'decrement') remonter(); }}
      {...gestes.panHandlers}>
      <View style={{ flexDirection: 'row', paddingHorizontal: marge, gap: ecart }}>
        {cartes.map((item, i) => {
          const k = cle(item);
          const dessus = i === 0;
          const arrivee = k === distribuee;
          return (
            <Animated.View
              key={k}
              style={{
                width: largeurCarte,
                flexShrink: 0,
                zIndex: dessus ? 2 : 1,
                opacity: dessus ? v.opaciteDessus : arrivee ? v.entree : 1,
                transform: dessus
                  ? [{ translateX: Animated.add(v.dragX, v.glisseDessus) }, { translateY: v.dragY }, { rotate: tourne }]
                  : [{ translateX: arrivee ? Animated.add(v.glisseAutres, entreeX) : v.glisseAutres }],
              }}>
              {rendu(item)}
            </Animated.View>
          );
        })}
      </View>
    </View>
  );
}

export const CarrouselCartes = forwardRef(CarrouselCartesInterne) as <T>(props: Props<T> & { ref?: Ref<CarrouselCartesHandle> }) => ReactElement | null;
