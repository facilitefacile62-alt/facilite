import { definirUserMode, obtenirUserMode } from '@/lib/userMode';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider, useGlobalSearchParams, usePathname, useRouter, useSegments, type Href } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useRef, type ReactNode } from 'react';
import { LogBox, View } from 'react-native';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import AvisSuppressionPrevue from '@/components/AvisSuppressionPrevue';
import ConteneurClavier, { useClavierOuvert } from '@/components/ConteneurClavier';
import FaciliteBottomBar from '@/components/FaciliteBottomBar';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { fondSombre } from '@/components/themeSombre';
import { useGardeEcransMasques } from '@/lib/gardeEcransMasques';
import { ThemeAppProvider, ThemeFrontiere, useThemeApp } from '@/context/ThemeApp';
import { LangueProvider } from '@/lib/i18n';
import { bienvenueDejaVue, ETAPES_INSCRIPTION, etapeEmailVue, etapeInscriptionMemorisee, memoriserEtapeInscription, etapeMotDePasseVue, nomDejaConfirme, sessionAFermerAuDemarrage } from '@/lib/preferencesConnexion';

import '../global.css';

SplashScreen.preventAutoHideAsync();

// Mode essai seulement (LogBox n'a aucun effet dans une version construite) : quand l'application rouvre sur Locaux, les onglets sont remplacés avant d'avoir
// fini de s'installer et la bibliothèque de navigation l'écrit en rouge. Rien n'est cassé ; sans ceci, l'alerte couvre le bas de l'écran dans Expo Go.
LogBox.ignoreLogs([/'ROUTE_NAMES_CHANGED'.*was not handled/]);

/**
 * Garde d'authentification — redirige entre le groupe (auth) (login,
 * register, verifiez-votre-email) et le groupe (tabs) (contenu réel de
 * l'app) selon la présence d'une session. Doit vivre SOUS AuthProvider
 * (useAuth) et AU-DESSUS de <Slot /> (elle ne rend rien elle-même, elle
 * laisse juste passer les enfants une fois la redirection décidée).
 */
function AuthGate({ children }: { children: ReactNode }) {
  const { session, profile, profilChargePour, loading, signOut } = useAuth();
  const segments = useSegments();
  const router = useRouter();
  const pathname = usePathname();
  const { onboarding: paramOnboarding } = useGlobalSearchParams<{ onboarding?: string }>();
  // Compte pour lequel l'onboarding a déjà été examiné pendant cette
  // ouverture de l'app : il n'est proposé qu'à l'ouverture (ou à la
  // connexion), pas à chaque navigation — sinon le scan de document (écran
  // 24) renverrait sans cesse à « Bienvenue ». Tant que onboarding_done reste
  // false, l'ouverture suivante le propose de nouveau.
  const onboardingExamine = useRef<string | null>(null);
  // Session héritée d'un lancement précédent : vérifiée une seule fois.
  const sessionVerifiee = useRef(false);
  // Dernier univers (Facilité / Locaux) : relu une seule fois par lancement, puis suivi à chaque changement d'univers.
  const universRestaure = useRef(false);
  const universPret = useRef(false);

  useEffect(() => {
    if (loading) return;
    const dansGroupeAuth = segments[0] === '(auth)';
    // Lien « mot de passe oublié » : accessible sans session, et jamais renvoyé ailleurs pendant la session de récupération.
    if ((segments[0] as string) === 'nouveau-mot-de-passe') return;
    const surNomPrenom = dansGroupeAuth && (segments as string[])[1] === 'nom-prenom';
    if (!session) {
      onboardingExamine.current = null;
      sessionVerifiee.current = false;
      universRestaure.current = false;
      if (!dansGroupeAuth) {
        // Écran « Bienvenue » au tout premier lancement, connexion ensuite.
        bienvenueDejaVue().then((vu) => router.replace((vu ? '/login' : '/bienvenue') as Href));
      }
      return;
    }

    // « Enregistre tes informations de connexion » décoché : une session
    // laissée par un lancement précédent est fermée.
    if (!sessionVerifiee.current) {
      sessionVerifiee.current = true;
      sessionAFermerAuDemarrage().then((fermer) => {
        if (fermer) signOut();
      });
    }

    // Le profil réel de CET utilisateur doit être lu avant de décider (le
    // cache local peut venir d'un autre compte ou être périmé).
    if (profilChargePour !== session.user.id) return;

    // Strictement `=== false` : colonne absente, profil non lu ou erreur
    // réseau ne déclenchent jamais l'onboarding.
    const aOnboarding = profile?.id === session.user.id && profile?.onboarding_done === false;
    if (onboardingExamine.current !== session.user.id) {
      onboardingExamine.current = session.user.id;
      if (aOnboarding) {
        // Nouveau compte : « Nom et prénom » une seule fois, puis l'onboarding.
        // Reprise là où la personne s'était arrêtée : nom, mot de passe, e-mail, puis bienvenue — aucune étape sautée.
        const emailAFaire = !session.user.email_confirmed_at;
        // L'écran exact où l'on s'était arrêté (retenu à chaque étape) prime sur ce calcul.
        Promise.all([nomDejaConfirme(session.user.id), etapeMotDePasseVue(session.user.id), etapeEmailVue(session.user.id), etapeInscriptionMemorisee(session.user.id)]).then(
          ([confirme, mdpVu, emailVu, memorisee]) =>
            router.replace(
              (memorisee ??
                (!confirme ? '/nom-prenom' : !mdpVu ? '/onboarding/mot-de-passe' : emailAFaire && !emailVu ? '/onboarding/email' : '/onboarding/bienvenue')) as Href
            )
        );
        return;
      }
    }
    if (dansGroupeAuth && !surNomPrenom) router.replace('/');
    // Pendant une inscription non terminée, on ne saute jamais à Locaux : l'étape retenue doit rester affichée.
    if (!universRestaure.current && !surNomPrenom && !aOnboarding) {
      universRestaure.current = true;
      obtenirUserMode().then((m) => {
        universPret.current = true;
        // Application fermée sur Locaux : on y revient à la réouverture.
        if (m === 'business') router.replace('/marketplace' as Href);
      });
    }
  }, [session, profile, profilChargePour, loading, segments, router, signOut]);

  // Inscription non terminée : on retient l'écran courant pour le rouvrir si l'app est quittée.
  const idUtilisateur = session?.user.id;
  const inscriptionEnCours = profile?.id === idUtilisateur && profile?.onboarding_done === false;
  useEffect(() => {
    if (!idUtilisateur || !inscriptionEnCours || !ETAPES_INSCRIPTION.includes(pathname)) return;
    if (pathname === '/confirmer-compte') {
      if (paramOnboarding === '1') memoriserEtapeInscription(idUtilisateur, '/onboarding/email');
      return;
    }
    memoriserEtapeInscription(idUtilisateur, pathname);
  }, [idUtilisateur, inscriptionEnCours, pathname, paramOnboarding]);

  const racineActuelle = segments[0] as string | undefined;
  useEffect(() => {
    if (!universPret.current) return;
    if (racineActuelle === 'marketplace') definirUserMode('business');
    else if (racineActuelle === '(tabs)') definirUserMode('facilite');
  }, [racineActuelle]);

  return children;
}

/**
 * Barre du bas de Facilité pour les écrans poussés PAR-DESSUS les onglets
 * (fiche offre, chat, recherche, fonctionnalités, mon-profil...). La charte
 * §1.1 la veut visible partout ; ces écrans vivent hors du groupe (tabs),
 * qui rend déjà la sienne, d'où ce second point de rendu.
 *
 * Exclus : (auth) et onboarding (aucune barre sur les maquettes 23-27,
 * 43-45, 57-58), (tabs) (sa propre barre) et marketplace (la barre de
 * l'autre plateforme, règle §1.3 — ne jamais mélanger les deux).
 */
function BarreFaciliteHorsOnglets() {
  const segments = useSegments();
  const racine = segments[0];
  const { onboarding } = useGlobalSearchParams<{ onboarding?: string }>();
  if (racine === undefined) return null;
  // « Confirmer mon compte » ouvert depuis l'inscription : pas de barre du bas (on ne contourne pas l'inscription).
  if ((racine as string) === 'confirmer-compte' && onboarding === '1') return null;
  if (racine === '(auth)' || racine === '(tabs)' || racine === 'marketplace' || racine === 'onboarding' || (racine as string) === 'nouveau-mot-de-passe') return null;
  return <FaciliteBottomBar />;
}

/** Contenu racine : navigation et écrans, aux couleurs du thème choisi (clair, sombre ou automatique). */
function ContenuRacine() {
  // Écrans masqués (interrupteurs fermés) : renvoyés à l'accueil, quelle que soit la façon d'y arriver (lien profond, notification, bouton).
  useGardeEcransMasques();
  const clavierOuvert = useClavierOuvert();
  const { sombre } = useThemeApp();
  const fond = sombre ? fondSombre('#F2F0EA') : '#F2F0EA';
  return (
    <ThemeProvider value={sombre ? DarkTheme : DefaultTheme}>
      <AnimatedSplashOverlay />
      <AvisSuppressionPrevue />
      <ThemeFrontiere>
        <AuthGate>
          <View style={{ flex: 1 }}>
            {/* Clavier ouvert : la page s'arrête au-dessus du clavier et le champ en cours de saisie reste visible (toute l'application). */}
            <ConteneurClavier>
              <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: fond } }} />
            </ConteneurClavier>
            {clavierOuvert ? null : <BarreFaciliteHorsOnglets />}
          </View>
        </AuthGate>
      </ThemeFrontiere>
    </ThemeProvider>
  );
}

export default function RootLayout() {
  return (
    <LangueProvider>
    <AuthProvider>
      <ThemeAppProvider>
        <ContenuRacine />
      </ThemeAppProvider>
    </AuthProvider>
    </LangueProvider>
  );
}
