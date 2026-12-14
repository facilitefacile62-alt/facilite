import { contientTousLesMots } from '@/lib/texte';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useLocalSearchParams, useNavigation, useRouter, type Href } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, ScrollView, Text, TextInput, View, useWindowDimensions } from 'react-native';
import * as Location from 'expo-location';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { cadreItineraire } from '@/lib/cadreItineraire';
import { BLOC_CARTE, largeurElementCarte } from '@/lib/dimensionsBlocCarte';
import { versionBoutique } from '@/lib/featureFlagsLogique';
import { miseEnPageCommandesCarte } from '@/lib/miseEnPageCommandesCarte';
import { useSansBalayageRetour } from '@/lib/sansBalayageRetour';

import ModalTrouverLivreur from '@/components/ModalTrouverLivreur';
import CarteLeaflet, { type CommandesCarte, type MarqueurCarte, type PopupBoutique } from '@/components/CarteLeaflet';
import { chargerBoutiquesCarte, type BoutiqueCarte } from '@/lib/boutiquesCarte';
import { chargerArticles, distanceLisible, prixLisible, type ArticleMarketplace, type Position } from '@/lib/marketplace';
import { dataUriAvatarBoutique, svgAvatarBoutique } from '@/lib/avatarBoutique';
import { SvgXml } from 'react-native-svg';
import { useFonctionnalite } from '@/lib/featureFlags';
import { creerDemandesNumerotees } from '@/lib/demandesNumeroteesLogique';
import { calculerItineraire, echangerAlternative, libelleDifference, ligneDroite, type Itineraire } from '@/lib/itineraire';
import GuidageNavigation from '@/components/GuidageNavigation';
import { cap, distanceM, etatGuidage, extraireVirages, type EtatGuidage, type PointTrace } from '@/lib/guidage';
import { useLocalisation } from '@/lib/useLocalisation';
import { useMarketplaceArticles } from '@/lib/useMarketplaceArticles';

// « Marketplace — Autour de moi » (maquette 21) : carte sombre plein écran
// avec les boutiques, « Vous êtes ici », recherche, commandes de carte à
// droite, et en bas un carrousel Boutiques / Articles.
//
// Refonte du 18/10/2026 : la carte reprend le design de la carte « Locaux » du site (avatars Bitmoji
// dans un anneau avec la pastille « ● Nom · Quartier », touches Toutes / Carrousel / Rouvrir (les touches « Les plus visités » et
// « En stock (LIVE) » ont été retirées le 15/11/2026), boutons ronds, pastille bleue « … est ouvert à … », carrousel d'avatars).
// Un tap sur une boutique la FIXE : les autres boutiques disparaissent de la carte tant que son aperçu
// est ouvert, et reviennent à sa fermeture.
// Non reproduit, car sans donnée réelle : la météo à côté de la ville (« ☾ 30°C » est une valeur écrite
// en dur sur le site) ; « est ouvert à » est le texte du site, sans
// calcul d'horaires. Le compteur « N membres & boutiques » est le vrai nombre de boutiques affichées.
const VERT = '#10B981';
const BLEU = '#2563EB';
const CREME_RECHERCHE = '#EAE3D2';
const DAKAR: Position = { latitude: 14.7167, longitude: -17.4677 };

type Onglet = 'boutiques' | 'articles';

// Avatars de repli quand la boutique n'a pas encore créé son Bitmoji (mêmes emojis que le site).
const EMOJIS_REPLI = ['👩🏾‍🦱', '👨🏾‍💼', '👩🏾‍💼', '🧑🏾‍💻', '🧕🏾', '🧢'];

export default function AutourDeMoiScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  // Hauteurs mesurées : la colonne de boutons ne doit jamais passer sur le bloc du bas (voir miseEnPageCommandesCarte).
  const [hauteurEcran, setHauteurEcran] = useState(0);
  const [hauteurBloc, setHauteurBloc] = useState(0);
  const { width: largeurEcran } = useWindowDimensions();
  const element = largeurElementCarte(largeurEcran);
  const pasElement = element.largeur + BLOC_CARTE.element.ecart; // les flèches avancent d'une page entière : aucun élément coupé
  const mise = miseEnPageCommandesCarte({ hauteurEcran, hauteurBloc, margeHautNormale: insets.top + 140, margeHautCompacte: insets.top + 112 });
  // Un balayage de gauche à droite fait glisser la carte : il ne doit jamais faire revenir en arrière.
  useSansBalayageRetour();
  // Carte épurée (comme « Autour de moi » de Facilité) : un bouton masque tous les autres (fermeture, touches, commandes, carrousel) pour faire défiler la carte sans rien toucher par erreur ; seule la barre de recherche reste, avec le bouton qui rétablit le reste.
  const [epure, setEpure] = useState(false);
  const { etat, position, activer } = useLocalisation();
  const [boutiques, setBoutiques] = useState<BoutiqueCarte[] | null>(null);
  // Onglet de départ choisi par la ligne « Autour de moi » (Articles proches / Pleine carte).
  const { onglet: ongletParam, boutique: boutiqueParam, route: routeParam } = useLocalSearchParams<{ onglet?: string; boutique?: string; route?: string }>();
  const [onglet, setOnglet] = useState<Onglet>(ongletParam === 'articles' ? 'articles' : 'boutiques');
  // Un nouvel appui sur « Articles proches » / « Pleine carte » change le paramètre : on suit.
  const [paramVu, setParamVu] = useState(ongletParam);
  if (ongletParam !== paramVu) {
    setParamVu(ongletParam);
    if (ongletParam === 'articles' || ongletParam === 'boutiques') setOnglet(ongletParam);
  }
  // Plan clair (défaut, comme Google Maps) ou sombre : bouton soleil / lune des commandes de carte.
  const [sombre, setSombre] = useState(false);
  // Vue satellite façon Google Maps : photo aérienne et noms de lieux.
  const [satellite, setSatellite] = useState(false);
  const champRecherche = useRef<TextInput>(null);
  // Flèches du carrousel du bas : défilement par à-coups, avec le décalage courant mémorisé.
  const listeBoutiques = useRef<FlatList<BoutiqueCarte>>(null);
  const listeArticles = useRef<FlatList<ArticleMarketplace>>(null);
  const decalageBoutiques = useRef(0);
  const decalageArticles = useRef(0);
  const [saisie, setSaisie] = useState('');
  const [recherche, setRecherche] = useState('');
  const [selection, setSelection] = useState<string | null>(null);
  // « Itinéraire » (14/12/2026) : tant que la boutique visée est connue, la carte ne montre que ma position, elle, son carrousel et le trajet.
  const [destination, setDestination] = useState<string | null>(null);
  // Nombre de boutiques dont la bulle (carrousel) a été fermée par sa croix : annoncé par la carte ; la touche « Rouvrir » est blanche s'il y en a, sombre sinon.
  const [fermees, setFermees] = useState(0);
  // Commandes impératives de la carte (recentrer, zoom) : en état plutôt qu'en
  // ref, pour pouvoir les lire dans les gestionnaires posés pendant le rendu.
  const [carte, setCarte] = useState<CommandesCarte | null>(null);
  const { articles } = useMarketplaceArticles(null, recherche, position);
  // Recherche d'un produit : TOUS les articles correspondants de la plateforme (pas seulement les 40 premiers), pour que
  // toutes les boutiques qui le vendent apparaissent sur la carte et dans le carrousel.
  const [trouvesRecherche, setTrouvesRecherche] = useState<{ q: string; liste: ArticleMarketplace[] } | null>(null);
  useEffect(() => {
    const q = recherche.trim();
    if (!q) return;
    let annule = false;
    chargerArticles({ texte: q, limite: 500 })
      .then((liste) => {
        if (!annule) setTrouvesRecherche({ q, liste });
      })
      .catch(() => {
        if (!annule) setTrouvesRecherche({ q, liste: [] });
      });
    return () => {
      annule = true;
    };
  }, [recherche]);

  // La position est demandée à l'ouverture : l'écran n'a pas de sens sans elle.
  useEffect(() => {
    activer();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let annule = false;
    chargerBoutiquesCarte(position)
      .then((b) => {
        if (!annule) setBoutiques(b);
      })
      .catch(() => {
        if (!annule) setBoutiques([]);
      });
    return () => {
      annule = true;
    };
  }, [position]);

  // Recherche d'un produit : photo du premier article trouvé de chaque boutique (affichée sur son rond).
  const photosRecherche = useMemo(() => {
    const m = new Map<string, string>();
    if (!recherche.trim()) return m;
    const q = recherche.trim();
    const sources = [...(trouvesRecherche?.q === q ? trouvesRecherche.liste : []), ...(articles ?? [])];
    sources.forEach((a) => {
      if (a.boutiqueId && !m.has(a.boutiqueId)) m.set(a.boutiqueId, a.photos[0] ?? '');
    });
    return m;
  }, [articles, recherche, trouvesRecherche]);

  const visibles = useMemo(() => {
    const q = recherche.trim();
    if (!boutiques) return [];
    const base = boutiques;
    if (!q) return base;
    // Une boutique reste visible si son nom OU l'un de ses articles correspond à la recherche.
    return base.filter((b) => contientTousLesMots(`${b.nom} ${b.quartier ?? ''} ${b.ville ?? ''}`, q) || photosRecherche.has(b.id));
  }, [boutiques, recherche, photosRecherche]);

  // Avatar de chaque boutique : son Bitmoji (DiceBear, calculé sur l'appareil) ou, à défaut, un emoji.
  const avatars = useMemo(() => {
    const m = new Map<string, { uri?: string; xml?: string; emoji: string }>();
    (boutiques ?? []).forEach((b, i) => {
      let uri: string | undefined;
      let xml: string | undefined;
      if (b.avatarConfig) {
        try {
          uri = dataUriAvatarBoutique(b.avatarConfig, 104);
          xml = svgAvatarBoutique(b.avatarConfig, 104);
        } catch {
          uri = undefined;
        }
      }
      m.set(b.id, { uri, xml, emoji: EMOJIS_REPLI[i % EMOJIS_REPLI.length] });
    });
    return m;
  }, [boutiques]);

  // Boutiques posées sur la carte : la seule boutique visée pendant un itinéraire, sinon toutes celles affichées.
  const surCarte = useMemo(() => (destination ? (boutiques ?? []).filter((b) => b.id === destination) : visibles), [destination, boutiques, visibles]);

  const marqueurs = useMemo<MarqueurCarte[]>(() => {
    const liste: MarqueurCarte[] = surCarte.map((b) => ({
      id: b.id,
      lat: b.latitude,
      lng: b.longitude,
      couleur: VERT,
      libelle: b.nom,
      avatar: {
        uri: avatars.get(b.id)?.uri,
        photo: photosRecherche.get(b.id) || undefined,
        emoji: avatars.get(b.id)?.emoji,
        bordure: b.verifie ? BLEU : VERT,
        sous: b.quartier || b.ville || 'Dakar',
        selectionne: selection === b.id,
        actif: b.enStock,
      },
    }));
    if (position) {
      liste.push({
        id: 'moi',
        lat: position.latitude,
        lng: position.longitude,
        couleur: BLEU,
        halo: true,
        libelle: 'Vous êtes ici',
        avatar: { emoji: '🧑🏾', bordure: '#1877F2', moi: true },
      });
    }
    return liste;
  }, [surCarte, position, selection, avatars, photosRecherche]);

  // Recadrage de la carte : seulement quand la liste affichée change, jamais à la fermeture d'un aperçu.
  const cleListe = visibles.map((b) => b.id).join(',');
  const [cleAjustee, setCleAjustee] = useState('');
  useEffect(() => {
    if (!selection && cleListe !== cleAjustee) queueMicrotask(() => setCleAjustee(cleListe));
  }, [selection, cleListe, cleAjustee]);

  const [livreursOuverts, setLivreursOuverts] = useState(false);
  // « Trouver un livreur » : en pause pour le public (interrupteur nav_marketplace_livreur).
  const livreurOuvert = useFonctionnalite('nav_marketplace_livreur');

  const origine = position ?? DAKAR;
  const centre = { lat: origine.latitude, lng: origine.longitude };

  const choisirBoutique = useCallback(
    (id: string, zoom = 15) => {
      if (id === 'moi') return;
      carte?.memoriserVue();
      setSelection(id);
      const b = boutiques?.find((x) => x.id === id);
      // Sa bulle (carrousel) est montrée, rouverte si elle avait été fermée, SANS toucher aux autres bulles (demande du 14/11/2026).
      carte?.montrerBulle(id);
      // Remonte la boutique à l'écran : l'aperçu de ses articles occupe le bas et la cacherait. Le zoom demandé est un MINIMUM : un appui ne ramène jamais la carte en arrière
      // (le dézoom réorganisait toutes les bulles : « quand je zoome, ça revient »).
      if (b) carte?.centrer(b.latitude, b.longitude, zoom, -0.07, true);
    },
    [boutiques, carte]
  );

  // Arrivée depuis « M'y rendre » d'un article : la boutique est sélectionnée dès que les boutiques sont chargées.
  const boutiqueOuverte = useRef<string | null>(null);
  useEffect(() => {
    // « M'y rendre » (route=1) : aucune boutique n'est ouverte, la carte montre directement le trajet.
    if (routeParam || !boutiqueParam || !boutiques || !carte || boutiqueOuverte.current === boutiqueParam) return;
    if (!boutiques.some((b) => b.id === boutiqueParam)) return;
    boutiqueOuverte.current = boutiqueParam;
    // Avec « M'y rendre », la carte se cadre sur le trajet (voir plus bas) : pas de recentrage sur la boutique seule.
    queueMicrotask(() => choisirBoutique(boutiqueParam, 16));
  }, [boutiqueParam, routeParam, boutiques, carte, choisirBoutique]);

  // Trajet de « M'y rendre » : ligne bleue de ma position à la boutique, avec distance et durée.
  const [trajet, setTrajet] = useState<Itineraire | null>(null);
  // Chaque calcul de trajet reçoit un NUMÉRO : sa réponse n'est gardée que si c'est encore la dernière demande. La croix « Effacer le trajet » (et l'arrêt du guidage) change le numéro :
  // un calcul encore en cours — l'itinéraire routier d'une longue distance met plusieurs secondes — ne peut plus remettre le trajet que la personne vient d'effacer.
  const demandesTrajet = useRef(creerDemandesNumerotees());
  const demanderTrajet = useCallback((depart: Position, arrivee: Position) => {
    const numero = demandesTrajet.current.nouvelle();
    calculerItineraire(depart, arrivee).then((t) => {
      if (demandesTrajet.current.estCourante(numero)) setTrajet(t);
    });
  }, []);
  const effacerTrajet = () => {
    demandesTrajet.current.invalider();
    setTrajet(null);
    setDestination(null);
  };
  // Guidage « Démarrer » : la carte suit la personne et dit quelle direction prendre (comme Google Maps), sans quitter l'application.
  const [guidage, setGuidage] = useState<{ nom: string; latitude: number; longitude: number } | null>(null);
  const [positionLive, setPositionLive] = useState<Position | null>(null);
  const dernierRecalcul = useRef(0);
  const [vitesseKmh, setVitesseKmh] = useState(0);
  const capVehicule = useRef(0);
  const capGps = useRef<number | null>(null);
  const [nordHaut, setNordHaut] = useState(false);
  // Vue 3D (carte inclinée, comme Google Maps) : activée au démarrage du guidage, basculable en 2D.
  const [vue3d, setVue3d] = useState(true);
  // La carte suit la personne tant qu'elle n'est pas déplacée à la main ; « Recentrer » la remet à sa suite.
  const [suivi, setSuivi] = useState(true);
  useEffect(() => {
    setSuivi(true);
    setVue3d(true);
  }, [guidage]);
  const dernierReleve = useRef(0);
  const dernierePosition = useRef<Position | null>(null);
  const [routeFermee, setRouteFermee] = useState<string | null>(null);
  const routeActive = Boolean(routeParam && boutiqueParam && routeFermee !== boutiqueParam);
  const trajetCalcule = useRef<string | null>(null);
  useEffect(() => {
    if (!routeParam || !boutiqueParam || !position || !boutiques || trajetCalcule.current === boutiqueParam) return;
    const b = boutiques.find((x) => x.id === boutiqueParam);
    if (!b) return;
    trajetCalcule.current = boutiqueParam;
    const arrivee = { latitude: b.latitude, longitude: b.longitude };
    // La ligne droite apparaît tout de suite ; l'itinéraire routier la remplace dès qu'il est calculé.
    queueMicrotask(() => {
      setDestination(b.id);
      setTrajet(ligneDroite(position, arrivee));
    });
    demanderTrajet(position, arrivee);
  }, [routeParam, boutiqueParam, position, boutiques, demanderTrajet]);

  // Un appui sélectionne la boutique et ouvre l'aperçu fixe ; un second appui
  // sur la même boutique dans les 320 ms (pastille de la carte, carrousel ou
  // nom dans l'aperçu) ouvre la page de la boutique.
  const dernierAppui = useRef<{ id: string; t: number } | null>(null);
  const toucherBoutique = useCallback(
    (id: string) => {
      if (id === 'moi') return;
      const maintenant = Date.now();
      const precedent = dernierAppui.current;
      if (precedent && precedent.id === id && maintenant - precedent.t < 320) {
        dernierAppui.current = null;
        router.push(`/marketplace/boutique/${id}` as Href);
        return;
      }
      dernierAppui.current = { id, t: maintenant };
      if (id === destination) {
        carte?.montrerBulle(id);
        return;
      }
      choisirBoutique(id);
    },
    [choisirBoutique, router, destination, carte]
  );

  // Appui sur la carte : une boutique, ou une pastille de groupe (« groupe:id1,id2 »,
  // seulement pour des boutiques situées exactement au même endroit).
  const surMarqueur = useCallback(
    (id: string) => {
      if (id.startsWith('alternative:')) {
        // Un appui sur un trajet alternatif (« raccourci ») en fait le trajet principal.
        setTrajet((t) => (t ? echangerAlternative(t, Number(id.slice(12))) : t));
        return;
      }
      if (id === 'carte-deplacee') {
        setSuivi(false);
        return;
      }
      if (id === 'fermer') {
        setSelection(null);
        carte?.restaurerVue(); // la croix ramène la carte où elle était avant le zoom
        return;
      }
      if (id.startsWith('fermees:')) {
        // La carte annonce combien de bulles ont été fermées par leur croix (touche « Rouvrir »).
        setFermees(Number(id.slice(8)) || 0);
        return;
      }
      if (id === 'fermer-carrousel') {
        // La croix d'une bulle ne ferme QUE sa bulle, dans la page de la carte : le Carrousel reste activé et la carte ne change pas de zoom.
        return;
      }
      if (id.startsWith('boutique:')) {
        router.push(`/marketplace/boutique/${id.slice(9)}` as Href);
        return;
      }
      if (id.startsWith('itineraire:') || id.startsWith('demarrer:')) {
        const demarrer = id.startsWith('demarrer:');
        const b = boutiques?.find((x) => x.id === id.slice(demarrer ? 9 : 11));
        if (!b) return;
        if (!position) {
          activer();
          return;
        }
        const arrivee = { latitude: b.latitude, longitude: b.longitude };
        setTrajet(ligneDroite(position, arrivee));
        demanderTrajet(position, arrivee);
        carte?.memoriserVue();
        // « Itinéraire » : ne restent que ma position, cette boutique, son carrousel et le trajet (cadrés par la carte). « Démarrer » : le guidage commence, la carte suit la personne.
        setDestination(demarrer ? null : b.id);
        setSelection(null);
        if (demarrer) {
          setGuidage({ nom: b.nom, latitude: b.latitude, longitude: b.longitude });
          carte?.centrer(position.latitude, position.longitude, 18);
        } else carte?.montrerBulle(b.id);
        return;
      }
      if (id === 'itineraire') {
        const b = boutiques?.find((x) => x.id === selection);
        if (!b) return;
        if (!position) {
          activer();
          return;
        }
        const arrivee = { latitude: b.latitude, longitude: b.longitude };
        setTrajet(ligneDroite(position, arrivee));
        demanderTrajet(position, arrivee);
        carte?.memoriserVue();
        // L'aperçu fixe est remplacé par le carrousel de la seule boutique visée.
        setDestination(b.id);
        setSelection(null);
        carte?.montrerBulle(b.id);
        return;
      }
      if (id === 'demarrer') {
        const b = boutiques?.find((x) => x.id === selection);
        if (!b) return;
        if (!position) {
          activer();
          return;
        }
        const arrivee = { latitude: b.latitude, longitude: b.longitude };
        carte?.memoriserVue();
        setTrajet(ligneDroite(position, arrivee));
        demanderTrajet(position, arrivee);
        setSelection(null);
        setDestination(null);
        setGuidage({ nom: b.nom, latitude: b.latitude, longitude: b.longitude });
        carte?.centrer(position.latitude, position.longitude, 18);
        return;
      }
      if (id === 'boutique') {
        if (selection) router.push(`/marketplace/boutique/${selection}` as Href);
        return;
      }
      if (id.startsWith('article:')) {
        router.push(`/marketplace/${id.slice(8)}` as Href);
        return;
      }
      if (id.startsWith('groupe:')) {
        const premier = id.slice(7).split(',')[0];
        if (premier) choisirBoutique(premier, 18);
        return;
      }
      toucherBoutique(id);
    },
    [choisirBoutique, toucherBoutique, router, selection, boutiques, position, activer, carte, demanderTrajet]
  );

  // Guidage : suit la position réelle (GPS), recentre la carte sur la personne et recalcule le trajet si elle s'en écarte.
  useEffect(() => {
    if (!guidage) {
      setPositionLive(null);
      return undefined;
    }
    let abonnement: Location.LocationSubscription | null = null;
    let annule = false;
    const recevoir = (p: Location.LocationObject) => {
      if (annule) return;
      dernierReleve.current = Date.now();
      setPositionLive({ latitude: p.coords.latitude, longitude: p.coords.longitude });
      setVitesseKmh(Math.max(0, Math.round((p.coords.speed ?? 0) * 3.6)));
      // Cap du GPS quand on avance vraiment (> 1 m/s) ; sinon on garde le dernier cap connu.
      if (typeof p.coords.heading === 'number' && p.coords.heading >= 0 && (p.coords.speed ?? 0) > 1) capGps.current = p.coords.heading;
    };
    Location.watchPositionAsync({ accuracy: Location.Accuracy.High, distanceInterval: 1, timeInterval: 1000 }, recevoir)
      .then((s) => {
        if (annule) s.remove();
        else abonnement = s;
      })
      .catch(() => {});
    // Relevé de secours : si le suivi continu ne donne rien pendant 4 s (GPS lent, intérieur), on demande la position toutes les 3 s.
    const secours = setInterval(() => {
      if (Date.now() - dernierReleve.current < 4000) return;
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).then(recevoir).catch(() => {});
    }, 3000);
    return () => {
      annule = true;
      clearInterval(secours);
      abonnement?.remove();
    };
  }, [guidage]);
  const virages = useMemo(() => (trajet ? extraireVirages(trajet.points as PointTrace[]) : []), [trajet]);
  const consigne: EtatGuidage | null = useMemo(() => {
    const p = positionLive ?? position;
    return guidage && trajet && p ? etatGuidage(trajet.points as PointTrace[], p, virages) : null;
  }, [guidage, trajet, positionLive, position, virages]);
  useEffect(() => {
    // Sans relevé GPS tout de suite (intérieur, démarrage lent), le guidage part de la dernière position connue : la vue 3D et la rotation sont actives dès le départ.
    const pl = positionLive ?? position;
    if (!guidage || !pl) return;
    // Le suivi garde le zoom choisi par la personne (sinon chaque relevé GPS re-zoomait la carte) ; seul « Recentrer » remet le zoom 18.
    if (suivi) carte?.centrer(pl.latitude, pl.longitude);
    // La flèche s'oriente dans le sens du déplacement (cap entre deux positions éloignées d'au moins 3 m).
    const prec = dernierePosition.current;
    if (prec && distanceM([prec.latitude, prec.longitude], [pl.latitude, pl.longitude]) >= 3) {
      capVehicule.current = cap([prec.latitude, prec.longitude], [pl.latitude, pl.longitude]);
      dernierePosition.current = pl;
    } else if (!prec) dernierePosition.current = pl;
    if (capGps.current !== null) capVehicule.current = capGps.current;
    // La carte pivote : la direction de la marche est toujours vers le haut ; la flèche reste donc droite.
    // Nord en haut (boussole touchée) : la carte reste droite et la voiture tourne ; sinon la carte pivote et la voiture reste droite.
    carte?.incliner(vue3d ? 55 : 0);
    carte?.pivoter(nordHaut ? 0 : capVehicule.current);
    carte?.vehicule(pl.latitude, pl.longitude, nordHaut ? capVehicule.current : 0);
    if (consigne?.horsTrace && Date.now() - dernierRecalcul.current > 15000) {
      dernierRecalcul.current = Date.now();
      demanderTrajet(pl, { latitude: guidage.latitude, longitude: guidage.longitude });
    }
  }, [guidage, positionLive, position, consigne?.horsTrace, carte, nordHaut, suivi, vue3d, demanderTrajet]);
  // Durée restante : la durée du trajet au prorata de la distance restante (à défaut, 5 km/h à pied, 30 km/h en voiture).
  const minutesRestantes = useMemo(() => {
    if (!consigne || !trajet) return null;
    const totalM = Math.max(1, trajet.distanceKm * 1000);
    if (trajet.dureeMin != null) return Math.max(1, Math.round((trajet.dureeMin * consigne.restantM) / totalM));
    const kmh = trajet.profil === 'pieton' ? 5 : 30;
    return Math.max(1, Math.round((consigne.restantM / 1000 / kmh) * 60));
  }, [consigne, trajet]);
  const arreterGuidage = () => {
    carte?.vehicule(null);
    carte?.pivoter(null);
    capGps.current = null;
    dernierePosition.current = null;
    setGuidage(null);
    effacerTrajet();
    carte?.restaurerVue();
  };

  // Articles de la boutique sélectionnée, pour l'aperçu fixe.
  const [articlesSel, setArticlesSel] = useState<{ id: string; liste: ArticleMarketplace[] } | null>(null);
  useEffect(() => {
    if (!selection) return;
    let annule = false;
    chargerArticles({ boutiqueId: selection, limite: 20 })
      .then((liste) => {
        if (!annule) setArticlesSel({ id: selection, liste });
      })
      .catch(() => {
        if (!annule) setArticlesSel({ id: selection, liste: [] });
      });
    return () => {
      annule = true;
    };
  }, [selection]);
  const boutiqueSel = selection ? boutiques?.find((b) => b.id === selection) ?? null : null;

  // Bulle d'aperçu posée au-dessus du rond de la boutique fixée (même présentation que sur le site).
  const popup = useMemo<PopupBoutique | null>(() => {
    if (!boutiqueSel) return null;
    return {
      cle: boutiqueSel.id,
      lat: boutiqueSel.latitude,
      lng: boutiqueSel.longitude,
      titre: boutiqueSel.nom,
      sous: boutiqueSel.quartier || boutiqueSel.ville || 'Sénégal',
      articles:
        articlesSel?.id === boutiqueSel.id
          ? articlesSel.liste.map((a) => ({ id: a.id, titre: a.titre, prix: `${prixLisible(a.prixXof)} F`, photo: a.photos[0] }))
          : null,
      action: { id: 'itineraire', libelle: 'Itinéraire', icone: '🧭' },
      action2: versionBoutique() ? undefined : { id: 'demarrer', libelle: 'Démarrer', icone: '▶' },
    };
  }, [boutiqueSel, articlesSel]);

  // Touche « Carrousel » : la bulle de toutes les boutiques affichées reste ouverte (une bulle par boutique ; deux bulles qui se recouvrent partent l'une vers le haut, l'autre vers le bas, dans la carte).
  const [carrousel, setCarrousel] = useState(true); // Carrousel activé par défaut : les bulles des boutiques sont visibles dès l'entrée dans la carte
  // Toujours activé PAR DÉFAUT (demande du 14/11/2026) : la croix d'une bulle ou le guidage l'éteignent, mais à chaque retour sur la carte (l'écran reste monté sous les onglets) il est de nouveau
  // activé ; pendant un guidage il reste éteint (les bulles gêneraient le trajet).
  const guidageEnCours = useRef(false);
  useEffect(() => {
    guidageEnCours.current = guidage !== null;
  }, [guidage]);
  const navigation = useNavigation();
  useEffect(() => {
    return navigation.addListener('focus', () => {
      if (!guidageEnCours.current) setCarrousel(true);
    });
  }, [navigation]);
  // Pendant le guidage, les bulles des boutiques (carrousel) sont retirées de la carte ; elles reviennent à l'arrêt.
  const carrouselAvantGuidage = useRef<boolean | null>(null);
  useEffect(() => {
    if (guidage && carrouselAvantGuidage.current === null) {
      carrouselAvantGuidage.current = carrousel;
      setCarrousel(false);
    } else if (!guidage && carrouselAvantGuidage.current !== null) {
      setCarrousel(carrouselAvantGuidage.current);
      carrouselAvantGuidage.current = null;
    }
  }, [guidage, carrousel]);
  const [articlesToutes, setArticlesToutes] = useState<Record<string, ArticleMarketplace[]>>({});
  const articlesChargees = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!carrousel && !destination) return;
    // Les articles de TOUTES les boutiques sont chargés ensemble puis posés d'un seul coup : un arrivage par boutique reconstruisait toutes les bulles
    // à chaque fois (clignotement pendant plusieurs secondes). Les boutiques déjà chargées ne sont pas redemandées.
    const aCharger = surCarte.filter((b) => !articlesChargees.current.has(b.id));
    if (aCharger.length === 0) return;
    let annule = false;
    Promise.all(
      aCharger.map((b) =>
        Promise.race([
          chargerArticles({ boutiqueId: b.id, limite: 20 }),
          new Promise<ArticleMarketplace[]>((resoudre) => setTimeout(() => resoudre([]), 6000)), // une boutique lente ne bloque pas les autres
        ])
          .catch(() => [] as ArticleMarketplace[])
          .then((liste) => [b.id, liste] as const)
      )
    ).then((entrees) => {
      if (annule) return;
      entrees.forEach(([id]) => articlesChargees.current.add(id));
      setArticlesToutes((prev) => ({ ...prev, ...Object.fromEntries(entrees) }));
    });
    return () => {
      annule = true;
    };
  }, [carrousel, destination, surCarte]);
  // Sens du trajet : le carrousel de la boutique visée s'ouvre à l'opposé de ma position.
  const versLeSud = Boolean(destination && trajet && trajet.points[trajet.points.length - 1][0] < trajet.points[0][0]);
  const popups = useMemo<PopupBoutique[] | null>(() => {
    if (!carrousel && !destination) return null;
    if (!surCarte.every((b) => b.id in articlesToutes)) return null; // articles pas encore tous arrivés : pas de bulles à moitié remplies
    return surCarte.map((b) => ({
      versLeBas: versLeSud,
      cle: b.id,
      lat: b.latitude,
      lng: b.longitude,
      titre: b.nom,
      sous: b.quartier || b.ville || 'Sénégal',
      avatar: { uri: avatars.get(b.id)?.uri, emoji: avatars.get(b.id)?.emoji },
      articles: (articlesToutes[b.id] ?? []).map((a) => ({ id: a.id, titre: a.titre, prix: `${prixLisible(a.prixXof)} F`, photo: a.photos[0] })),
    }));
  }, [carrousel, destination, surCarte, versLeSud, articlesToutes, avatars]);

  // Le trajet donné à la carte ne change que s'il change vraiment : sinon la carte se recadrait à chaque rafraîchissement de l'écran.
  const trajetCarte = useMemo(
    () =>
      trajet
        ? {
            points: trajet.points,
            approximatif: trajet.approximatif,
            navigation: guidage != null,
            destinationNom: guidage?.nom,
            destination: guidage ? { lat: guidage.latitude, lng: guidage.longitude } : undefined,
            alternatives: (trajet.alternatives ?? []).map((x) => ({ points: x.points, libelle: libelleDifference(trajet.dureeMin, x.dureeMin) })),
            cadre: destination ? cadreItineraire({ largeurEcran, margeEncoche: insets.top, versLeSud }) : undefined,
          }
        : null,
    [trajet, guidage, destination, largeurEcran, insets.top, versLeSud]
  );

  // Bulles fermées : sans Carrousel il n'y a plus de bulles, donc plus rien à rouvrir.
  const nbFermees = carrousel ? fermees : 0;

  // La croix du trajet (ou une nouvelle recherche) remet toutes les boutiques.
  const quitterItineraire = () => {
    effacerTrajet();
    setRouteFermee(boutiqueParam ?? null);
    carte?.restaurerVue();
  };

  // Une recherche affiche tout de suite le carrousel des boutiques trouvées (moins de clics).
  const lancerRecherche = () => {
    setRecherche(saisie);
    setSelection(null);
    if (destination) quitterItineraire();
    if (saisie.trim()) setOnglet('boutiques');
  };

  return (
    <View className="flex-1" style={{ backgroundColor: '#1b2330' }} onLayout={(e) => setHauteurEcran(e.nativeEvent.layout.height)}>
      <CarteLeaflet
        centre={centre}
        zoom={13}
        // Pendant le guidage : plus de ronds de boutiques sur la carte (la flèche suffit) et aucun recadrage sur les boutiques — la carte reste au niveau de la rue.
        marqueurs={guidage ? [] : marqueurs}
        sombre={(sombre || guidage != null) && !satellite}
        satellite={satellite}
        regions
        margeHaut={insets.top + 125}
        margeBas={200}
        ajuster={!guidage && !destination && !selection && !routeActive && cleListe !== cleAjustee}
        focus={destination ?? selection ?? (routeActive ? boutiqueParam ?? null : null)}
        popup={carrousel || destination ? null : popup}
        popups={popups}
        trajet={trajetCarte}
        onMarqueur={surMarqueur}
        commandes={setCarte}
        style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
      />

      {/* En-tête : titre, nombre réel de boutiques, fermeture */}
      <View pointerEvents={epure ? 'box-none' : 'auto'} style={{ position: 'absolute', top: 0, left: 0, right: 0, paddingTop: insets.top + 8, paddingHorizontal: 14, gap: 10, display: guidage ? 'none' : 'flex' }}>
        {/* Barre de recherche tout en haut, avec la fermeture à sa droite (le titre « Autour de moi » est retiré : le bouton bleu de recentrage et le filtre suffisent). */}
        <View className="flex-row items-center gap-2.5">
        <View className="flex-1 flex-row items-center gap-2 rounded-[18px] pl-4 pr-1.5" style={{ height: 48, backgroundColor: CREME_RECHERCHE }}>
          <TextInput
            ref={champRecherche}
            value={saisie}
            onChangeText={setSaisie}
            onSubmitEditing={lancerRecherche}
            returnKeyType="search"
            placeholder="Rechercher un article, une boutique..."
            placeholderTextColor="rgba(0,0,0,0.45)"
            className="flex-1 text-[13.5px] text-[#1A1A1A]"
            style={{ minWidth: 0 }}
          />
          {/* Recherche par photo : retirée de l'application pour le moment (fonctions IA en pause). */}
          <Pressable
            onPress={lancerRecherche}
            accessibilityRole="button"
            className="flex-row items-center gap-1.5 rounded-[14px]"
            style={{ height: 40, paddingHorizontal: 14, backgroundColor: VERT }}>
            <Ionicons name="search" size={15} color="#fff" />
            <Text className="text-white text-[13.5px] font-black">Rechercher</Text>
          </Pressable>
        </View>
        {!epure ? (
        <Pressable
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/marketplace'))}
          accessibilityLabel="Fermer"
          className="items-center justify-center rounded-full"
          style={{ width: 44, height: 44, backgroundColor: 'rgba(20,24,33,0.78)' }}>
          <Ionicons name="close" size={20} color="#fff" />
        </Pressable>
        ) : null}
        </View>

        {/* Touches : Toutes les boutiques · Carrousel · Rouvrir (à la fin de la rangée). « Les plus visités » et « En stock (LIVE) » sont retirées (demande du 15/11/2026). */}
        {!epure ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingRight: 14 }} style={{ display: destination ? 'none' : 'flex' }}>
          <Pressable
            onPress={() => setSelection(null)}
            accessibilityRole="button"
            accessibilityState={{ selected: true }}
            className="flex-row items-center gap-1.5 rounded-full"
            style={{ height: 38, paddingHorizontal: 14, backgroundColor: '#fff' }}>
            <Ionicons name="compass" size={14} color={BLEU} />
            <Text className="text-[12.5px] font-black" style={{ color: '#1A1A1A' }}>Toutes les boutiques</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              setCarrousel((v) => !v);
              setSelection(null);
            }}
            accessibilityRole="button"
            accessibilityState={{ selected: carrousel }}
            className="flex-row items-center gap-1.5 rounded-full"
            style={{ height: 38, paddingHorizontal: 14, backgroundColor: carrousel ? '#fff' : 'rgba(20,24,33,0.92)', borderWidth: carrousel ? 0 : 1, borderColor: 'rgba(75,85,99,0.8)' }}>
            <Ionicons name="images" size={15} color="#EC4899" />
            <Text className="text-[12.5px] font-black" style={{ color: carrousel ? '#1A1A1A' : '#fff' }}>Carrousel</Text>
          </Pressable>
          {livreurOuvert ? (
            <Pressable
              onPress={() => setLivreursOuverts(true)}
              accessibilityRole="button"
              className="flex-row items-center gap-1.5 rounded-full"
              style={{ height: 38, paddingHorizontal: 14, backgroundColor: 'rgba(20,24,33,0.92)', borderWidth: 1, borderColor: 'rgba(75,85,99,0.8)' }}>
              <Ionicons name="bicycle" size={15} color="#FBBF24" />
              <Text className="text-[12.5px] font-black text-white">Trouver un livreur</Text>
            </Pressable>
          ) : null}
          {/* « Rouvrir » : à la FIN de la rangée. Blanche quand au moins un carrousel a été fermé par sa croix (un appui les rouvre tous), sombre sinon — comme la touche Carrousel
              (blanc = actif, sombre = inactif). Avec seulement trois touches avant elle, elle tient dans la largeur d'un écran étroit (elle restait cachée quand il y en avait cinq). */}
          <Pressable
            onPress={() => {
              if (nbFermees > 0) carte?.rouvrirBulles();
            }}
            accessibilityRole="button"
            accessibilityLabel="Rouvrir les carrousels fermés"
            accessibilityState={{ selected: nbFermees > 0, disabled: nbFermees === 0 }}
            className="flex-row items-center gap-1.5 rounded-full"
            style={{ height: 38, paddingHorizontal: 14, backgroundColor: nbFermees > 0 ? '#fff' : 'rgba(20,24,33,0.92)', borderWidth: nbFermees > 0 ? 0 : 1, borderColor: 'rgba(75,85,99,0.8)' }}>
            <Ionicons name="arrow-undo" size={15} color="#10B981" />
            <Text className="text-[12.5px] font-black" style={{ color: nbFermees > 0 ? '#1A1A1A' : '#fff' }}>{nbFermees > 0 ? `Rouvrir (${nbFermees})` : 'Rouvrir'}</Text>
          </Pressable>
        </ScrollView>
        ) : null}

        {!epure && (etat === 'refusee' || etat === 'erreur') ? (
          /* Entre les deux colonnes de boutons ronds : l'œil à gauche, les commandes à droite. */
          <Pressable onPress={() => activer()} className="self-center rounded-full px-3.5 py-2" style={{ backgroundColor: '#fff', marginHorizontal: 58 }}>
            <Text className="text-[12px] font-bold text-[#1A1A1A]">📍 Activer ma position pour voir les boutiques proches</Text>
          </Pressable>
        ) : null}
      </View>

      {/* Commandes de carte */}
      <View style={{ position: 'absolute', right: 14, top: mise.haut, gap: mise.ecart, display: guidage || epure ? 'none' : 'flex' }}>
        {[
          { icone: 'locate' as const, nom: 'Recentrer', action: () => position && carte?.centrer(position.latitude, position.longitude, 15), couleur: BLEU },
          { icone: (sombre ? 'moon' : 'sunny') as 'moon' | 'sunny', nom: sombre ? 'Carte claire' : 'Carte sombre', action: () => { setSatellite(false); setSombre((v) => !v); }, couleur: '#FBBF24' },
          { icone: 'layers' as const, nom: satellite ? 'Plan' : 'Satellite', action: () => setSatellite((v) => !v), couleur: satellite ? '#34D399' : '#fff' },
          { icone: 'add' as const, nom: 'Zoom avant', action: () => carte?.zoomer(1), couleur: '#fff' },
          { icone: 'remove' as const, nom: 'Zoom arrière', action: () => carte?.zoomer(-1), couleur: '#fff' },
        ].slice(0, mise.nombre).map((c) => (
          <Pressable
            key={c.nom}
            onPress={c.action}
            accessibilityLabel={c.nom}
            className="items-center justify-center rounded-full"
            style={{ width: mise.taille, height: mise.taille, backgroundColor: 'rgba(20,24,33,0.88)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' }}>
            <Ionicons name={c.icone} size={20} color={c.couleur} />
          </Pressable>
        ))}
      </View>

      {/* Carte épurée : ce bouton reste TOUJOURS affiché (hors guidage), à gauche et à la même place ; il masque ou rétablit tous les autres boutons. */}
      {!guidage ? (
        <Pressable
          onPress={() => setEpure((v) => !v)}
          accessibilityRole="button"
          accessibilityLabel={epure ? 'Afficher les boutons' : 'Masquer les boutons'}
          accessibilityState={{ selected: epure }}
          className="items-center justify-center rounded-full"
          style={{ position: 'absolute', left: 14, top: mise.haut, width: mise.taille, height: mise.taille, backgroundColor: 'rgba(20,24,33,0.88)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' }}>
          <Ionicons name={epure ? 'eye' : 'eye-off'} size={20} color={epure ? '#34D399' : '#fff'} />
        </Pressable>
      ) : null}

      {/* Guidage « Démarrer » : même interface que Google Maps (bandeau de direction, vitesse, Recentrer, durée et heure d'arrivée) */}
      {guidage ? (
        <GuidageNavigation
          etat={consigne}
          destination={guidage.nom}
          minutes={minutesRestantes}
          vitesseKmh={vitesseKmh}
          nordHaut={nordHaut}
          onBoussole={() => setNordHaut((v) => !v)}
          vue3d={vue3d}
          onVue3d={() => setVue3d((v) => !v)}
          onArreter={arreterGuidage}
          onRecentrer={() => {
            const p = positionLive ?? position;
            setSuivi(true);
            if (p) carte?.centrer(p.latitude, p.longitude, 18);
            carte?.pivoter(nordHaut ? 0 : capVehicule.current, true); // annule la rotation faite à la main
          }}
        />
      ) : null}

      {/* Bas : onglets Boutiques / Articles, puis le carrousel */}
      <View
        onLayout={(e) => setHauteurBloc(e.nativeEvent.layout.height)}
        pointerEvents={epure ? 'none' : 'auto'}
        accessibilityElementsHidden={epure}
        importantForAccessibility={epure ? 'no-hide-descendants' : 'auto'}
        style={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: BLOC_CARTE.panneau.marge, paddingBottom: BLOC_CARTE.margeBas, gap: BLOC_CARTE.ecartEntreBlocs, display: guidage ? 'none' : 'flex', opacity: epure ? 0 : 1 }}>
        {/* Trajet « M'y rendre » : distance et durée réelles (ligne droite signalée comme approximative) */}
        {trajet ? (
          <View className="self-center flex-row items-center gap-2 rounded-full bg-white" style={{ paddingLeft: 14, paddingRight: 6, paddingVertical: 6 }}>
            <Ionicons name={trajet.profil === 'pieton' ? 'walk' : 'car'} size={16} color="#0284C7" />
            <Text className="text-[12.5px] font-extrabold text-[#1A1A1A]">
              {trajet.approximatif ? 'À vol d’oiseau · ' : ''}
              {trajet.distanceKm.toLocaleString('fr-FR')} km{trajet.dureeMin != null ? ` · ${trajet.dureeMin} min` : ''}
            </Text>
            <Pressable onPress={quitterItineraire} accessibilityLabel="Effacer le trajet" hitSlop={8} className="items-center justify-center rounded-full" style={{ width: 28, height: 28, backgroundColor: '#EFEDE7' }}>
              <Ionicons name="close" size={15} color="#1A1A1A" />
            </Pressable>
          </View>
        ) : null}
        {/* Itinéraire : il ne reste en bas que la distance et la durée (les autres boutiques reviennent avec la croix). */}
        <View style={{ display: destination ? 'none' : 'flex', gap: BLOC_CARTE.ecartEntreBlocs }}>
        {/* Pastille d'information (texte du site) : masquée quand une boutique est sélectionnée, son nom est déjà dans la bulle */}
        {boutiqueSel ? null : (
        <View className="self-center flex-row items-center gap-2 rounded-full" style={{ backgroundColor: 'rgba(24,119,242,0.96)', paddingHorizontal: BLOC_CARTE.bandeau.paddingHorizontal, paddingVertical: BLOC_CARTE.bandeau.paddingVertical, maxWidth: '100%' }}>
          <Ionicons name="storefront" size={BLOC_CARTE.bandeau.icone} color="#fff" />
          <Text className="font-extrabold text-white" style={{ fontSize: BLOC_CARTE.bandeau.texte }} numberOfLines={1}>
            {recherche.trim()
                ? `${visibles.length} boutique${visibles.length > 1 ? 's' : ''} ${visibles.length > 1 ? 'proposent' : 'propose'} « ${recherche.trim()} »`
                : `${visibles.length} boutique${visibles.length > 1 ? 's' : ''} vérifiée${visibles.length > 1 ? 's' : ''} prête${visibles.length > 1 ? 's' : ''} à vous servir au Sénégal`}
          </Text>
        </View>
        )}
        <View className="flex-row self-center rounded-full" style={{ backgroundColor: 'rgba(20,24,33,0.9)', padding: BLOC_CARTE.bascule.cadre }}>
          {(['boutiques', 'articles'] as const).map((o) => {
            const actif = onglet === o;
            return (
              <Pressable
                key={o}
                onPress={() => setOnglet(o)}
                accessibilityRole="tab"
                accessibilityState={{ selected: actif }}
                hitSlop={{ top: BLOC_CARTE.bascule.zoneTactile, bottom: BLOC_CARTE.bascule.zoneTactile }}
                className="rounded-full items-center justify-center"
                style={{ height: BLOC_CARTE.bascule.hauteur, paddingHorizontal: BLOC_CARTE.bascule.paddingHorizontal, backgroundColor: actif ? '#fff' : 'transparent' }}>
                <Text className="font-black" style={{ fontSize: BLOC_CARTE.bascule.texte, color: actif ? '#1A1A1A' : 'rgba(255,255,255,0.75)' }}>
                  {o === 'boutiques' ? 'Boutiques' : 'Articles'}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={{ backgroundColor: 'rgba(20,24,33,0.92)', borderRadius: BLOC_CARTE.panneau.rayon, paddingVertical: BLOC_CARTE.panneau.paddingVertical, minHeight: BLOC_CARTE.panneau.hauteurMin }}>
          {/* Flèches FIXES (elles ne défilent pas), à la couleur de la barre de navigation du bas. */}
          {([
            { sens: -1, cote: 'left', icone: 'chevron-back', nom: 'Précédent' },
            { sens: 1, cote: 'right', icone: 'chevron-forward', nom: 'Suivant' },
          ] as const).map((f) => (
            <Pressable
              key={f.cote}
              onPress={() => {
                const boutiquesActif = onglet === 'boutiques';
                const decalage = boutiquesActif ? decalageBoutiques : decalageArticles;
                const cible = Math.max(0, decalage.current + f.sens * element.visibles * pasElement);
                (boutiquesActif ? listeBoutiques : listeArticles).current?.scrollToOffset({ offset: cible, animated: true });
              }}
              accessibilityLabel={f.nom}
              hitSlop={BLOC_CARTE.fleche.zoneTactile}
              className="absolute items-center justify-center rounded-full"
              style={{ [f.cote]: 6, top: BLOC_CARTE.fleche.haut, width: BLOC_CARTE.fleche.taille, height: BLOC_CARTE.fleche.taille, backgroundColor: '#e3dbcc', zIndex: 5, boxShadow: '0 2px 6px rgba(0,0,0,0.35)' }}>
              <Ionicons name={f.icone} size={BLOC_CARTE.fleche.icone} color="#1A1A1A" />
            </Pressable>
          ))}
          {onglet === 'boutiques' ? (
            boutiques === null ? (
              <View className="justify-center" style={{ height: BLOC_CARTE.pastille.diametreActif }}><ActivityIndicator color={VERT} /></View>
            ) : visibles.length === 0 ? (
              <View className="justify-center" style={{ height: BLOC_CARTE.pastille.diametreActif }}><Text className="text-center text-[12.5px]" style={{ color: 'rgba(255,255,255,0.6)' }}>Aucune boutique ne correspond.</Text></View>
            ) : (
              <FlatList
                ref={listeBoutiques}
                onScroll={(e) => { decalageBoutiques.current = e.nativeEvent.contentOffset.x; }}
                scrollEventThrottle={32}
                horizontal
                data={visibles}
                keyExtractor={(b) => b.id}
                showsHorizontalScrollIndicator={false}
                style={{ marginHorizontal: BLOC_CARTE.fleche.taille + 10 }}
                contentContainerStyle={{ paddingHorizontal: BLOC_CARTE.element.marge, gap: BLOC_CARTE.element.ecart }}
                snapToInterval={pasElement}
                decelerationRate="fast"
                renderItem={({ item }) => {
                  const actif = selection === item.id;
                  const distance = distanceLisible(item.distanceKm);
                  return (
                    <Pressable onPress={() => toucherBoutique(item.id)} hitSlop={BLOC_CARTE.element.zoneTactile} className="flex-row items-center" style={{ width: element.largeur, height: BLOC_CARTE.pastille.diametreActif }}>
                      <View
                        className="items-center justify-center rounded-full overflow-hidden"
                        style={{ width: actif ? BLOC_CARTE.pastille.diametreActif : BLOC_CARTE.pastille.diametre, height: actif ? BLOC_CARTE.pastille.diametreActif : BLOC_CARTE.pastille.diametre, backgroundColor: '#111827', borderWidth: actif ? BLOC_CARTE.pastille.bordureActive : BLOC_CARTE.pastille.bordure, borderColor: actif ? '#fff' : 'rgba(255,255,255,0.55)' }}>
                        {photosRecherche.get(item.id) ? (
                          <Image source={{ uri: photosRecherche.get(item.id) }} alt={item.nom} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                        ) : avatars.get(item.id)?.xml ? (
                          <SvgXml xml={avatars.get(item.id)!.xml!} width="100%" height="100%" />
                        ) : (
                          <Text style={{ fontSize: BLOC_CARTE.pastille.nombre }}>{avatars.get(item.id)?.emoji ?? '🏪'}</Text>
                        )}
                      </View>
                      <View className="flex-1" style={{ marginLeft: BLOC_CARTE.pastille.ecartTexte }}>
                        <Text className="font-bold text-white" style={{ fontSize: BLOC_CARTE.pastille.ville }} numberOfLines={1}>{item.nom}</Text>
                        <Text style={{ fontSize: BLOC_CARTE.pastille.texte, color: 'rgba(255,255,255,0.55)' }} numberOfLines={1}>{distance ?? item.quartier ?? item.ville ?? ''}</Text>
                      </View>
                    </Pressable>
                  );
                }}
              />
            )
          ) : articles === null ? (
            <View className="justify-center" style={{ height: BLOC_CARTE.pastille.diametreActif }}><ActivityIndicator color={VERT} /></View>
          ) : articles.length === 0 ? (
            <View className="justify-center" style={{ height: BLOC_CARTE.pastille.diametreActif }}><Text className="text-center text-[12.5px]" style={{ color: 'rgba(255,255,255,0.6)' }}>Aucun article à proximité.</Text></View>
          ) : (
            <FlatList
              ref={listeArticles}
              onScroll={(e) => { decalageArticles.current = e.nativeEvent.contentOffset.x; }}
              scrollEventThrottle={32}
              horizontal
              data={articles.slice(0, 20)}
              keyExtractor={(a) => a.id}
              showsHorizontalScrollIndicator={false}
              style={{ marginHorizontal: BLOC_CARTE.fleche.taille + 10 }}
                contentContainerStyle={{ paddingHorizontal: BLOC_CARTE.element.marge, gap: BLOC_CARTE.element.ecart }}
              snapToInterval={pasElement}
              decelerationRate="fast"
              renderItem={({ item }: { item: ArticleMarketplace }) => (
                <Pressable onPress={() => router.push(`/marketplace/${item.id}` as Href)} hitSlop={BLOC_CARTE.element.zoneTactile} className="flex-row items-center" style={{ width: element.largeur, height: BLOC_CARTE.offre.cote }}>
                  <View className="rounded-[10px] overflow-hidden items-center justify-center" style={{ width: BLOC_CARTE.offre.cote, height: BLOC_CARTE.offre.cote, backgroundColor: '#E4DED2' }}>
                    {item.photos[0] ? (
                      <Image source={{ uri: item.photos[0] }} alt={item.titre} style={{ width: BLOC_CARTE.offre.cote, height: BLOC_CARTE.offre.cote }} contentFit="cover" />
                    ) : (
                      <Ionicons name="image-outline" size={18} color="rgba(0,0,0,0.3)" />
                    )}
                  </View>
                  <View className="flex-1" style={{ marginLeft: BLOC_CARTE.pastille.ecartTexte }}>
                    <Text className="font-bold text-white" style={{ fontSize: BLOC_CARTE.offre.titre }} numberOfLines={1}>{item.titre}</Text>
                    <Text className="font-black" style={{ fontSize: BLOC_CARTE.offre.entreprise, color: '#FBBF24' }} numberOfLines={1}>{prixLisible(item.prixXof)} FCFA</Text>
                  </View>
                </Pressable>
              )}
            />
          )}
        </View>
        </View>
      </View>
      <ModalTrouverLivreur visible={livreursOuverts} onFermer={() => setLivreursOuverts(false)} />
    </View>
  );
}
