import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Platform, Pressable, ScrollView, Share, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import EnteteProfilLocaux from '@/components/EnteteProfilLocaux';
import FeuilleImageProfil from '@/components/FeuilleImageProfil';
import PanneauNotifications from '@/components/PanneauNotifications';
import { useAuth } from '@/context/AuthContext';
import { SITE_URL, urlPhoto } from '@/lib/marketplace';
import { urlPhotoCouverture, urlPhotoProfil } from '@/lib/photoProfil';
import {
  chargerChiffresBoutique,
  choisirImageProfil,
  compresserImageProfil,
  enregistrerImageVisiteur,
  retirerImageVisiteur,
  type SourceImage,
} from '@/lib/profilLocaux';
import { messagePartage, reglagesImage, visiteurPeutChoisirImages, type ChiffreProfil, type PlateformeAppareil, type TypeImageProfil } from '@/lib/profilLocauxLogique';
import { useCompteursNonLus } from '@/lib/useCompteursNonLus';
import {
  chargerMesBoutiques,
  definirCouvertureBoutique,
  definirLogoBoutique,
  envoyerPhotoArticle,
  supprimerPhotoBoutique,
  type MaBoutique,
} from '@/lib/vendeur';

// Profil de Locaux (maquette 33), mise en page façon TikTok (demande du 15/11/2026) : grande couverture fondue, photo ronde à cheval à droite, nom en gros avec le badge « vérifié »,
// chiffres côte à côte (pas d'@identifiant) ; retour, notifications et partager sur la couverture. On y arrive en touchant la carte d'identité du profil Locaux (59).
// Le profil de Locaux est SÉPARÉ de celui de Facilité : jamais la photo ni la couverture de Facilité. Une boutique montre SON logo et SA couverture (réglés ici ou dans « Modifier infos »
// de Ma boutique) ; un visiteur a les siennes (profiles.locaux_cover_url / locaux_avatar_url, une seule de chaque, remplacées à chaque changement), sinon une couverture par défaut aux
// couleurs de Locaux et son avatar actuel (l'initiale du nom). « Modifier le profil » ouvre l'écran 34 ; « Devenir actif » mène à la création de boutique.
const FOND = '#F2F0EA';

export default function MonProfilVisiteurScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, profile, refreshProfile } = useAuth();
  const compteurs = useCompteursNonLus();
  const userId = user?.id;

  const [boutique, setBoutique] = useState<MaBoutique | null>(null);
  const [chiffres, setChiffres] = useState<ChiffreProfil[]>([]);
  const [couvertureVisiteur, setCouvertureVisiteur] = useState<string | null>(null);
  const [photoVisiteur, setPhotoVisiteur] = useState<string | null>(null);
  const [notifsOuvertes, setNotifsOuvertes] = useState(false);
  const [feuille, setFeuille] = useState<TypeImageProfil | null>(null);
  const [enCours, setEnCours] = useState(false);

  const estActif = Boolean(boutique);
  const nom = boutique?.nom || (profile?.full_name as string | undefined) || user?.email || 'Mon compte';
  const bio = (profile?.bio as string | undefined) || '';
  const cheminCouvertureVisiteur = (profile?.locaux_cover_url as string | null | undefined) ?? null;
  const cheminPhotoVisiteur = (profile?.locaux_avatar_url as string | null | undefined) ?? null;
  // Un visiteur ne peut changer ses images que si la base a les colonnes (migration 20261115100000) ; une boutique le peut toujours.
  const peutChoisir = estActif || visiteurPeutChoisirImages(profile);

  const recharger = useCallback(async () => {
    if (!userId) return;
    let ma: MaBoutique | null = null;
    try {
      ma = (await chargerMesBoutiques(userId))[0] ?? null;
    } catch {
      ma = null;
    }
    setBoutique(ma);
    // Boutique : seulement son nombre d'articles. Visiteur : aucun chiffre.
    setChiffres(ma ? await chargerChiffresBoutique([ma.id]).catch(() => []) : []);
    // Visiteur : les images sont dans des buckets privés, l'adresse est signée à la lecture.
    setCouvertureVisiteur(ma ? null : await urlPhotoCouverture(cheminCouvertureVisiteur));
    setPhotoVisiteur(ma ? null : await urlPhotoProfil(cheminPhotoVisiteur));
  }, [userId, cheminCouvertureVisiteur, cheminPhotoVisiteur]);

  useFocusEffect(
    useCallback(() => {
      recharger();
    }, [recharger])
  );

  const couvertureUri = boutique ? urlPhoto(boutique.cover_photo) : couvertureVisiteur;
  const photoUri = boutique ? urlPhoto(boutique.logo_photo) : photoVisiteur;

  function retour() {
    if (router.canGoBack()) router.back();
    // Sans écran précédent : un vendeur (dont l'onglet Profil mène ici) retourne à Locaux ; un visiteur, à son menu de profil.
    else router.replace((estActif ? '/marketplace' : '/marketplace/profil') as Href);
  }

  // Partage : un visiteur partage le lien de l'application ; un vendeur partage sa boutique (le lien vers sa boutique, et celui de l'application).
  async function partager() {
    const plateforme: PlateformeAppareil = Platform.OS === 'android' ? 'android' : Platform.OS === 'ios' ? 'ios' : 'web';
    try {
      await Share.share({ message: messagePartage(boutique ? { id: boutique.id, nom: boutique.nom } : null, plateforme, SITE_URL) });
    } catch {
      /* partage annulé */
    }
  }

  // Choisir ou prendre une image (recadrée avant l'enregistrement, réduite à 1 200 px pour la couverture et 400 px pour la photo), puis l'enregistrer EN REMPLAÇANT l'ancienne.
  async function changer(type: TypeImageProfil, source: SourceImage) {
    if (!userId || enCours) return;
    setEnCours(true);
    try {
      const image = await choisirImageProfil(type, source);
      if (!image) return;
      if (boutique) {
        const chemin = await envoyerPhotoArticle(image.uri, { width: image.width, height: image.height }, userId, reglagesImage(type).largeur);
        if (type === 'couverture') {
          await definirCouvertureBoutique(boutique.id, chemin);
          await supprimerPhotoBoutique(boutique.cover_photo);
        } else {
          await definirLogoBoutique(boutique.id, chemin);
          await supprimerPhotoBoutique(boutique.logo_photo);
        }
      } else {
        await enregistrerImageVisiteur(userId, type, await compresserImageProfil(image, type));
        await refreshProfile();
      }
      setFeuille(null);
      await recharger();
    } catch (e) {
      Alert.alert(type === 'couverture' ? 'Couverture' : 'Photo de profil', e instanceof Error ? e.message : 'Action impossible pour le moment.');
    } finally {
      setEnCours(false);
    }
  }

  async function retirer(type: TypeImageProfil) {
    if (!userId || enCours) return;
    setEnCours(true);
    try {
      if (boutique) {
        if (type === 'couverture') {
          await definirCouvertureBoutique(boutique.id, null);
          await supprimerPhotoBoutique(boutique.cover_photo);
        } else {
          await definirLogoBoutique(boutique.id, null);
          await supprimerPhotoBoutique(boutique.logo_photo);
        }
      } else {
        await retirerImageVisiteur(userId, type);
        await refreshProfile();
      }
      setFeuille(null);
      await recharger();
    } catch (e) {
      Alert.alert('Retrait impossible', e instanceof Error ? e.message : 'Réessayez dans un instant.');
    } finally {
      setEnCours(false);
    }
  }

  const aUneImage = feuille === 'couverture' ? Boolean(couvertureUri) : Boolean(photoUri);

  return (
    <View className="flex-1" style={{ backgroundColor: FOND }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 28, gap: 14 }} showsVerticalScrollIndicator={false}>
        <EnteteProfilLocaux
          fond={FOND}
          margeHaut={insets.top}
          couvertureUri={couvertureUri}
          photoUri={photoUri}
          nom={nom}
          chiffres={estActif ? chiffres : []}
          onRetour={retour}
          // Visiteur (page « Devenir actif ») : seulement le retour sur la couverture, ni notifications, ni partage, ni nombre d'articles (demande du 15/11/2026). Un vendeur garde les trois.
          onNotifications={estActif ? () => setNotifsOuvertes(true) : undefined}
          notificationsNonLues={estActif ? compteurs.notifications : undefined}
          onPartager={estActif ? partager : undefined}
          onChangerCouverture={peutChoisir ? () => setFeuille('couverture') : undefined}
          onChangerPhoto={peutChoisir ? () => setFeuille('photo') : undefined}
          enfants={
            <>
              {bio ? (
                <Text className="text-[13.5px] mt-3" style={{ color: 'rgba(0,0,0,0.55)' }}>
                  {bio}
                </Text>
              ) : null}
              <Pressable
                onPress={() => router.push('/marketplace/modifier-profil' as Href)}
                className="flex-row items-center justify-center gap-2 mt-4"
                style={{ height: 52, borderRadius: 16, backgroundColor: '#fff', borderWidth: 1, borderColor: 'rgba(0,0,0,0.08)' }}>
                <Ionicons name="pencil" size={14} color="#1A1A1A" />
                <Text className="text-[14.5px] font-black text-[#1A1A1A]">Modifier le profil</Text>
              </Pressable>
            </>
          }
        />

        <View className="mx-3 bg-white p-3 gap-1" style={{ borderRadius: 22 }}>
          <Pressable
            // Un vendeur ouvre « Ma boutique » avec ?profil=1 : l'entrée « Profil » de la barre du bas reste allumée.
            onPress={() => router.push((estActif ? '/marketplace/vendre/ma-boutique?profil=1' : '/marketplace/vendre') as Href)}
            className="flex-row items-center gap-3"
            style={{ backgroundColor: '#ECFDF5', borderRadius: 14, borderWidth: 1, borderColor: '#A7F3D0', padding: 14 }}>
            <Ionicons name="storefront" size={18} color="#047857" />
            <Text className="text-[15px] font-black" style={{ color: '#047857' }}>{estActif ? 'Ma boutique' : 'Devenir actif'}</Text>
          </Pressable>
          <Pressable onPress={() => router.push('/web/faq' as Href)} className="flex-row items-center gap-3" style={{ padding: 14 }}>
            <Ionicons name="help-circle-outline" size={20} color="#1A1A1A" />
            <Text className="text-[15px] font-black text-[#1A1A1A]">Foire aux questions</Text>
          </Pressable>
          <Pressable onPress={() => router.push('/marketplace/reglages' as Href)} className="flex-row items-center gap-3" style={{ padding: 14 }}>
            <Ionicons name="settings-outline" size={19} color="#1A1A1A" />
            <Text className="text-[15px] font-black text-[#1A1A1A]">Réglages</Text>
          </Pressable>
        </View>

        {!estActif ? (
          <View className="mx-3 bg-white items-center" style={{ borderRadius: 22, padding: 22 }}>
            <View className="items-center justify-center" style={{ width: 58, height: 58, borderRadius: 18, backgroundColor: '#ECFDF5' }}>
              <Ionicons name="storefront" size={26} color="#047857" />
            </View>
            {/* Seulement l'icône et le titre (demande du 15/11/2026) : le texte d'explication et le bouton du bas sont retirés, « Devenir actif » est déjà dans la liste juste au-dessus. */}
            <Text className="text-[18px] font-black text-[#1A1A1A] text-center mt-4">Devenez actif pour publier vos articles</Text>
          </View>
        ) : null}
      </ScrollView>

      <FeuilleImageProfil
        visible={feuille !== null}
        titre={feuille === 'couverture' ? 'Photo de couverture' : 'Photo de profil'}
        enCours={enCours}
        onFermer={() => !enCours && setFeuille(null)}
        onGalerie={() => feuille && changer(feuille, 'galerie')}
        onCamera={() => feuille && changer(feuille, 'camera')}
        onRetirer={aUneImage && feuille ? () => retirer(feuille) : undefined}
      />
      <PanneauNotifications visible={notifsOuvertes} onFermer={() => setNotifsOuvertes(false)} />
    </View>
  );
}
