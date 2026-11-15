import { useFonctionnalite } from '@/lib/featureFlags';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, ScrollView, Share, Switch, Text, TextInput, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import BoutonAction from '@/components/BoutonAction';
import EnteteProfilLocaux from '@/components/EnteteProfilLocaux';
import FeuilleImageProfil from '@/components/FeuilleImageProfil';
import MarketplaceHeader from '@/components/MarketplaceHeader';
import PanneauNotifications from '@/components/PanneauNotifications';
import { useAuth } from '@/context/AuthContext';
import { usePaiementsAutorises } from '@/lib/biensNumeriques';
import { CATEGORIES_ETABLISSEMENT, METIERS_SERVICE, libelleCategorieEtablissement } from '@/lib/boutiqueCategories';
import { NOM_JOUR, chargerHoraires, estAujourdhui, type HoraireJour } from '@/lib/horaires';
import { SITE_URL, prixLisible, urlPhoto } from '@/lib/marketplace';
import { chargerChiffresBoutique, choisirImageProfil, type SourceImage } from '@/lib/profilLocaux';
import { messagePartage, reglagesImage, type ChiffreProfil, type PlateformeAppareil, type TypeImageProfil } from '@/lib/profilLocauxLogique';
import { useCompteursNonLus } from '@/lib/useCompteursNonLus';
import {
  chargerMesArticles,
  chargerMesBoutiques,
  supprimerPhotoBoutique,
  definirCouvertureBoutique,
  definirDisponibiliteBoutique,
  definirLogoBoutique,
  definirVisibiliteBoutique,
  envoyerPhotoArticle,
  modifierBoutique,
  retirerArticle,
  type MaBoutique,
  type MonArticle,
} from '@/lib/vendeur';

// « Ma boutique » du vendeur. Depuis le 18/10/2026 elle a EXACTEMENT l'aspect de l'onglet Profil
// de Facilité (src/app/(tabs)/profil.tsx), à la demande du propriétaire : même bloc d'en-tête (photo
// ronde avec son « + », nom, lieu, « Modifier infos »), mêmes onglets à bordure, même bouton
// « + Ajouter … » et mêmes cartes à vignette et petites actions. Le contenu reste celui des maquettes
// « Boutique » (Article, Service, Établissement, interrupteur « Rendre … visible »). « Devenir
// livreur » est dans SERVICE.
//
// Les données sont les vraies (boutique, articles, horaires du vendeur). Le logo est une vraie photo
// choisie par le vendeur (colonne logo_photo, fonction definir_logo_ma_boutique). Le compteur
// « 4 K ami(e)s » des maquettes n'est pas affiché : aucun système d'amis.
const VERT = '#10B981';
const BLEU = '#2563EB';
const VIOLET = '#7C3AED';
const FOND = '#F2F0EA';
// Mêmes valeurs que l'onglet Profil (src/app/(tabs)/profil.tsx) : la boutique et le profil ont le même aspect.
const CARTE = '#FFFFFF';
const BORDURE = 'rgba(0,0,0,0.06)';
const STYLE_CARTE = { borderRadius: 16, backgroundColor: CARTE, borderWidth: 1, borderColor: BORDURE } as const;

type Onglet = 'article' | 'service' | 'etablissement';

export default function MaBoutiqueScreen() {
  const router = useRouter();
  const livreurOuvert = useFonctionnalite('nav_marketplace_livreur');
  const achatsNumeriquesAutorises = usePaiementsAutorises();
  const { user } = useAuth();
  const userId = user?.id;
  const insets = useSafeAreaInsets();
  const compteurs = useCompteursNonLus();
  const [boutique, setBoutique] = useState<MaBoutique | null | undefined>(undefined); // undefined = chargement
  const [articles, setArticles] = useState<MonArticle[]>([]);
  const [horaires, setHoraires] = useState<HoraireJour[]>([]);
  const [onglet, setOnglet] = useState<Onglet>('article');
  const [basculeEnCours, setBasculeEnCours] = useState(false);
  // En-tête façon TikTok (profil Locaux) : nombre d'articles, feuille « couverture / photo », panneau des notifications.
  const [chiffres, setChiffres] = useState<ChiffreProfil[]>([]);
  const [feuille, setFeuille] = useState<TypeImageProfil | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [notifsOuvertes, setNotifsOuvertes] = useState(false);

  const [editionMetier, setEditionMetier] = useState(false);
  const [metierSaisi, setMetierSaisi] = useState('');
  const [descriptionSaisie, setDescriptionSaisie] = useState('');
  const [editionEtablissement, setEditionEtablissement] = useState(false);
  const [categorieSaisie, setCategorieSaisie] = useState<string | null>(null);
  const [enregistrement, setEnregistrement] = useState(false);

  const recharger = useCallback(async () => {
    if (!userId) return;
    try {
      const active = (await chargerMesBoutiques(userId))[0] ?? null;
      setBoutique(active);
      if (active) {
        const [a, h] = await Promise.all([chargerMesArticles(active.id), chargerHoraires(active.id).catch(() => [])]);
        setArticles(a);
        setHoraires(h);
        setChiffres(await chargerChiffresBoutique([active.id]).catch(() => []));
      }
    } catch (e) {
      setBoutique(null);
      Alert.alert('Erreur', e instanceof Error ? e.message : 'Chargement impossible.');
    }
  }, [userId]);

  useFocusEffect(
    useCallback(() => {
      recharger();
    }, [recharger])
  );

  async function basculerVisibilite(valeur: boolean) {
    if (!boutique || basculeEnCours) return;
    setBasculeEnCours(true);
    try {
      await definirVisibiliteBoutique(boutique.id, valeur);
      setBoutique({ ...boutique, actif: valeur });
    } catch (e) {
      Alert.alert('Erreur', e instanceof Error ? e.message : 'Impossible de changer la visibilité.');
    } finally {
      setBasculeEnCours(false);
    }
  }

  async function basculerDisponibilite(valeur: boolean) {
    if (!boutique || basculeEnCours) return;
    setBasculeEnCours(true);
    try {
      await definirDisponibiliteBoutique(boutique.id, valeur);
      setBoutique({ ...boutique, disponible_manuel: valeur });
    } catch (e) {
      Alert.alert('Erreur', e instanceof Error ? e.message : 'Impossible de changer la disponibilité.');
    } finally {
      setBasculeEnCours(false);
    }
  }

  async function enregistrerRubrique(champs: { metier?: string; descriptionPrestation?: string; categorieEtablissement?: string; typeBoutique: 'service' | 'etablissement' }) {
    if (!boutique) return;
    setEnregistrement(true);
    try {
      await modifierBoutique(boutique.id, {
        nom: boutique.nom,
        quartier: boutique.quartier,
        ville: boutique.ville,
        telephoneWhatsapp: boutique.telephone_whatsapp,
        ...champs,
      });
      setEditionMetier(false);
      setEditionEtablissement(false);
      await recharger();
    } catch (e) {
      Alert.alert('Erreur', e instanceof Error ? e.message : 'Enregistrement impossible.');
    } finally {
      setEnregistrement(false);
    }
  }

  // Logo (rond, carré 400 px au plus) et couverture (format 3:1, 1 200 px au plus) : galerie ou appareil photo, recadrage avant l'enregistrement, ancienne image supprimée (une seule de chaque).
  async function changerImage(type: TypeImageProfil, source: SourceImage) {
    if (!boutique || !userId || enCours) return;
    setEnCours(true);
    try {
      const image = await choisirImageProfil(type, source);
      if (!image) return;
      const chemin = await envoyerPhotoArticle(image.uri, { width: image.width, height: image.height }, userId, reglagesImage(type).largeur);
      if (type === 'couverture') {
        await definirCouvertureBoutique(boutique.id, chemin);
        await supprimerPhotoBoutique(boutique.cover_photo);
        setBoutique({ ...boutique, cover_photo: chemin });
      } else {
        await definirLogoBoutique(boutique.id, chemin);
        await supprimerPhotoBoutique(boutique.logo_photo);
        setBoutique({ ...boutique, logo_photo: chemin });
      }
      setFeuille(null);
    } catch (e) {
      Alert.alert(type === 'couverture' ? 'Couverture impossible' : 'Logo impossible', e instanceof Error ? e.message : 'Réessayez dans un instant.');
    } finally {
      setEnCours(false);
    }
  }

  async function retirerImage(type: TypeImageProfil) {
    if (!boutique || enCours) return;
    setEnCours(true);
    try {
      if (type === 'couverture') {
        await definirCouvertureBoutique(boutique.id, null);
        await supprimerPhotoBoutique(boutique.cover_photo);
        setBoutique({ ...boutique, cover_photo: null });
      } else {
        await definirLogoBoutique(boutique.id, null);
        await supprimerPhotoBoutique(boutique.logo_photo);
        setBoutique({ ...boutique, logo_photo: null });
      }
      setFeuille(null);
    } catch (e) {
      Alert.alert('Retrait impossible', e instanceof Error ? e.message : 'Réessayez dans un instant.');
    } finally {
      setEnCours(false);
    }
  }

  // Partage : sa boutique (nom, lien vers la boutique, lien de l'application).
  async function partager() {
    if (!boutique) return;
    const plateforme: PlateformeAppareil = Platform.OS === 'android' ? 'android' : Platform.OS === 'ios' ? 'ios' : 'web';
    try {
      await Share.share({ message: messagePartage({ id: boutique.id, nom: boutique.nom }, plateforme, SITE_URL) });
    } catch {
      /* partage annulé */
    }
  }

  function ouvrirModification(a: MonArticle) {
    router.push(
      `/marketplace/vendre/modifier-article?${new URLSearchParams({
        id: a.id,
        titre: a.titre,
        categorie: a.categorie,
        prix: String(a.prix_xof),
        quantite: String(a.quantite),
        description: a.description || '',
        photos: JSON.stringify(a.photos),
      }).toString()}` as Href
    );
  }

  function confirmerRetrait(a: MonArticle) {
    Alert.alert('Retirer cet article ?', `« ${a.titre} » ne sera plus visible par les acheteurs.`, [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Retirer',
        style: 'destructive',
        onPress: () => {
          retirerArticle(a.id)
            .then(() => setArticles((liste) => liste.filter((x) => x.id !== a.id)))
            .catch((e: Error) => Alert.alert('Retrait impossible', e.message));
        },
      },
    ]);
  }

  const retour = () => (router.canGoBack() ? router.back() : router.replace('/marketplace'));

  if (boutique === undefined) {
    return (
      <View className="flex-1" style={{ backgroundColor: FOND }}>
        <SafeAreaView edges={['top']} style={{ backgroundColor: '#e3dbcc' }}>
          <MarketplaceHeader />
        </SafeAreaView>
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator color={VERT} />
        </View>
      </View>
    );
  }

  if (boutique === null) {
    return (
      <View className="flex-1" style={{ backgroundColor: FOND }}>
        <SafeAreaView edges={['top']} style={{ backgroundColor: '#e3dbcc' }}>
          <MarketplaceHeader />
        </SafeAreaView>
        <View className="flex-1 items-center justify-center px-8 gap-4">
          <Text className="text-[14px] text-center" style={{ color: 'rgba(0,0,0,0.55)' }}>Tu n&apos;as pas encore de boutique.</Text>
          <BoutonAction titre="Devenir actif" sousTitre="Créer ma boutique" icone="storefront-outline" onPress={() => router.replace('/marketplace/vendre')} />
        </View>
      </View>
    );
  }

  const lieuVirgule = [boutique.quartier, boutique.ville].filter(Boolean).join(', ') || 'Boutique sur Facilité';

  const blocDisponibilite = (
    <View className="p-3.5 gap-2.5" style={STYLE_CARTE}>
      <View className="flex-row items-center gap-2">
        <View style={{ width: 13, height: 13, borderRadius: 7, borderWidth: 2, borderColor: VERT }} />
        <Text className="text-[13px] font-black text-[#111]">Disponibilité</Text>
      </View>
      <View className="flex-row gap-2">
        {[
          { valeur: true, libelle: 'Disponible maintenant', icone: 'flash' as const },
          { valeur: false, libelle: 'Indisponible', icone: 'pause' as const },
        ].map((o) => {
          const actif = boutique.disponible_manuel === o.valeur;
          return (
            <Pressable
              key={o.libelle}
              onPress={() => basculerDisponibilite(o.valeur)}
              disabled={basculeEnCours}
              className="flex-1 flex-row items-center justify-center gap-1.5"
              style={{ height: 44, borderRadius: 12, backgroundColor: actif ? (o.valeur ? VERT : '#374151') : '#EFEDE7' }}>
              <Ionicons name={o.icone} size={13} color={actif ? '#fff' : o.valeur ? '#F59E0B' : 'rgba(0,0,0,0.5)'} />
              <Text className="text-[12px] font-black" style={{ color: actif ? '#fff' : '#1A1A1A' }}>{o.libelle}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );

  const interrupteur = (libelle: string) => (
    <View className="flex-row items-center justify-between px-3 py-3" style={STYLE_CARTE}>
      <View className="flex-1 pr-2">
        <Text className="text-[12.5px] font-black text-[#111]">{libelle}</Text>
        <Text className="text-[11.5px] mt-0.5" style={{ color: 'rgba(0,0,0,0.5)' }}>
          {boutique.actif ? 'Visible par les utilisateurs' : 'Masqué aux utilisateurs'}
        </Text>
      </View>
      <Switch value={boutique.actif} onValueChange={basculerVisibilite} disabled={basculeEnCours} trackColor={{ true: VERT, false: '#D1D5DB' }} thumbColor="#fff" />
    </View>
  );

  const aUneImage = feuille === 'couverture' ? Boolean(boutique.cover_photo) : Boolean(boutique.logo_photo);

  return (
    <View className="flex-1" style={{ backgroundColor: FOND }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 28 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        {/* En-tête façon TikTok (demande du 15/11/2026) : grande couverture fondue (dégradé aux couleurs de Locaux à défaut de photo), retour / notifications / partager sur la couverture,
            photo ronde à cheval à droite, nom et nombre d'articles dans des boutons à bordure, lieu et « Modifier infos » dessous. C'est la page « Profil » du vendeur : une seule page. */}
        <EnteteProfilLocaux
          fond={FOND}
          margeHaut={insets.top}
          couvertureUri={boutique.cover_photo ? urlPhoto(boutique.cover_photo) : null}
          photoUri={boutique.logo_photo ? urlPhoto(boutique.logo_photo) : null}
          nom={boutique.nom}
          chiffres={chiffres}
          onRetour={retour}
          onNotifications={() => setNotifsOuvertes(true)}
          notificationsNonLues={compteurs.notifications}
          onPartager={partager}
          onChangerCouverture={() => setFeuille('couverture')}
          onChangerPhoto={() => setFeuille('photo')}
          enfants={
            <>
              <Text className="text-[13px] mt-3" style={{ color: 'rgba(0,0,0,0.5)' }} numberOfLines={2}>
                {lieuVirgule}
              </Text>
              <Pressable
                onPress={() => router.push('/marketplace/modifier-infos?boutique=1' as Href)}
                className="flex-row items-center justify-center gap-2 mt-3"
                style={{ height: 52, borderRadius: 16, backgroundColor: '#fff', borderWidth: 1, borderColor: 'rgba(0,0,0,0.08)' }}>
                <Ionicons name="pencil" size={14} color="#1A1A1A" />
                <Text className="text-[14.5px] font-black text-[#1A1A1A]">Modifier infos</Text>
              </Pressable>
            </>
          }
        />

        {/* Page de facturation : jetons et mise en avant (Premium) de la boutique. Masquée sur iOS (biens numériques, règle Apple 3.1.1). */}
        {achatsNumeriquesAutorises ? (
          <View className="px-4 mt-3">
            <BoutonAction
              titre="Page de facturation"
              sousTitre="Jetons et mise en avant de la boutique"
              icone="ribbon-outline"
              iconeCouronne
              onPress={() => router.push('/marketplace/vendre/facturation' as Href)}
            />
          </View>
        ) : null}

        {/* Onglets Article / Service / Établissement — même style que Documents / Fonctionnalités */}
        <View className="flex-row gap-2.5 px-4 mt-3">
          {(
            [
              { id: 'article' as const, label: 'Article', icone: 'pricetag-outline' as const },
              { id: 'service' as const, label: 'Service', icone: 'construct-outline' as const },
              // « Établissement » est masqué pour le moment (18/10/2026) : le code de la rubrique est conservé.
            ]
          ).map((o) => {
            const actif = onglet === o.id;
            return (
              <Pressable
                key={o.id}
                onPress={() => setOnglet(o.id)}
                accessibilityRole="tab"
                accessibilityState={{ selected: actif }}
                className="flex-1 flex-row items-center justify-center gap-1.5 rounded-xl py-3"
                style={{ backgroundColor: CARTE, borderWidth: actif ? 1.5 : 1, borderColor: actif ? '#1A1A1A' : BORDURE }}>
                <Ionicons name={o.icone} size={14} color="#1A1A1A" />
                <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} className={`text-[13px] ${actif ? 'font-black' : 'font-semibold'} text-[#1A1A1A] shrink`}>
                  {o.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View className="px-4 mt-3 gap-3">
          {onglet === 'article' ? (
            <>
              {/* Interrupteur de visibilité et « Ajouter un article » partagent la même ligne (gain de place). */}
              <View className="flex-row gap-2.5">
                <View style={{ flex: 1 }}>{interrupteur('Rendre mes articles visibles')}</View>
                <Pressable
                  onPress={() => router.push('/marketplace/vendre/publier' as Href)}
                  className="rounded-2xl px-2 items-center justify-center flex-row gap-1.5"
                  style={{ flex: 1, backgroundColor: CARTE, borderWidth: 1, borderColor: BORDURE }}>
                  <Ionicons name="add" size={16} color={BLEU} />
                  <Text className="text-[13.5px] font-bold" style={{ color: BLEU }}>Ajouter un article</Text>
                </Pressable>
              </View>

              {articles.length === 0 ? (
                <View className="py-10 px-6 items-center">
                  <Ionicons name="pricetags-outline" size={32} color="rgba(0,0,0,0.25)" />
                  <Text className="text-[13px] text-black/50 text-center mt-2">Aucun article publié pour l&apos;instant.</Text>
                </View>
              ) : (
                <View className="flex-row flex-wrap" style={{ gap: 12 }}>
                  {articles.map((a) => (
                    <CarteArticle
                      key={a.id}
                      article={a}
                      onVoir={() => router.push(`/marketplace/${a.id}` as Href)}
                      onModifier={() => ouvrirModification(a)}
                      onRetirer={() => confirmerRetrait(a)}
                    />
                  ))}
                </View>
              )}
            </>
          ) : null}

          {onglet === 'service' ? (
            <>
              {/* Rubrique Service : pour le moment, seul « Devenir livreur » est proposé (18/10/2026). */}
              {livreurOuvert ? (
                <BoutonAction titre="Devenir livreur" sousTitre="Livrez les commandes autour de vous" icone="bicycle-outline" onPress={() => router.push('/marketplace/vendre/livreur')} />
              ) : (
                <View className="items-center py-10 px-6">
                  <Ionicons name="bicycle-outline" size={32} color="rgba(0,0,0,0.25)" />
                  <Text className="text-[13px] text-black/50 text-center mt-2">Cette rubrique n&apos;est pas disponible pour le moment.</Text>
                </View>
              )}
            </>
          ) : null}

          {onglet === 'etablissement' ? (
            <>
              {interrupteur('Rendre mon établissement visible')}

              <View className="p-3.5 gap-2.5" style={STYLE_CARTE}>
                <Text className="text-[13px] font-black text-[#111]">Catégorie de l&apos;établissement :</Text>
                {editionEtablissement ? (
                  <View className="gap-2.5">
                    <View className="flex-row flex-wrap gap-1.5">
                      {CATEGORIES_ETABLISSEMENT.map((c) => (
                        <Pressable key={c.id} onPress={() => setCategorieSaisie(c.id)} className="rounded-full px-3 py-1.5" style={{ backgroundColor: categorieSaisie === c.id ? BLEU : '#EFEDE7' }}>
                          <Text className="text-[11px] font-bold" style={{ color: categorieSaisie === c.id ? '#fff' : '#374151' }}>{c.label}</Text>
                        </Pressable>
                      ))}
                    </View>
                    <View className="flex-row gap-2">
                      <Pressable onPress={() => setEditionEtablissement(false)} className="flex-1 items-center justify-center" style={{ height: 44, borderRadius: 12, backgroundColor: '#EFEDE7' }}>
                        <Text className="text-[12.5px] font-black" style={{ color: 'rgba(0,0,0,0.6)' }}>Annuler</Text>
                      </Pressable>
                      <Pressable
                        onPress={() => categorieSaisie && enregistrerRubrique({ categorieEtablissement: categorieSaisie, typeBoutique: 'etablissement' })}
                        disabled={enregistrement || !categorieSaisie}
                        className="flex-1 items-center justify-center"
                        style={{ height: 44, borderRadius: 12, backgroundColor: BLEU, opacity: enregistrement || !categorieSaisie ? 0.6 : 1 }}>
                        {enregistrement ? <ActivityIndicator color="#fff" /> : <Text className="text-[12.5px] font-black text-white">Enregistrer</Text>}
                      </Pressable>
                    </View>
                  </View>
                ) : (
                  <View className="flex-row items-center gap-2">
                    <View className="rounded-full px-2.5 py-1" style={{ backgroundColor: '#D1FAE5' }}>
                      <Text className="text-[10.5px] font-black" style={{ color: '#047857', letterSpacing: 0.4 }}>
                        {libelleCategorieEtablissement(boutique.categorie_etablissement).toUpperCase()}
                      </Text>
                    </View>
                    <Pressable
                      onPress={() => {
                        setCategorieSaisie(boutique.categorie_etablissement ?? null);
                        setEditionEtablissement(true);
                      }}
                      accessibilityLabel="Modifier la catégorie"
                      hitSlop={8}
                      className="items-center justify-center rounded-full"
                      style={{ width: 26, height: 26, backgroundColor: '#D1FAE5' }}>
                      <Ionicons name="pencil" size={12} color="#047857" />
                    </Pressable>
                  </View>
                )}
              </View>

              {blocDisponibilite}

              <View className="p-3.5 gap-2.5" style={STYLE_CARTE}>
                <View className="flex-row items-center gap-2">
                  <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: VIOLET }} />
                  <Text className="text-[13px] font-black text-[#111]">Horaires d&apos;ouverture</Text>
                  <Pressable
                    onPress={() => router.push('/marketplace/vendre/horaires' as Href)}
                    className="flex-row items-center gap-1 rounded-full px-2.5 py-1"
                    style={{ backgroundColor: '#E6EEFD' }}>
                    <Ionicons name="calendar-outline" size={11} color={BLEU} />
                    <Text className="text-[11px] font-black" style={{ color: BLEU }}>Programmer</Text>
                  </Pressable>
                  <Text className="text-[10px] ml-auto" style={{ color: 'rgba(0,0,0,0.4)' }}>Africa/Dakar</Text>
                </View>
                <View style={{ borderRadius: 14, borderWidth: 1, borderColor: 'rgba(0,0,0,0.08)', overflow: 'hidden' }}>
                  {horaires.map((h, i) => {
                    const aujourdhui = estAujourdhui(h.jour);
                    return (
                      <View
                        key={h.jour}
                        className="flex-row items-center justify-between px-3 py-3"
                        style={{ borderTopWidth: i === 0 ? 0 : 1, borderTopColor: 'rgba(0,0,0,0.06)', backgroundColor: aujourdhui ? '#F6FAF8' : '#fff' }}>
                        <View className="flex-row items-center gap-2">
                          <Text className="text-[13px] font-black text-[#111]">{NOM_JOUR[h.jour]}</Text>
                          {aujourdhui ? (
                            <View className="rounded px-1.5 py-0.5" style={{ backgroundColor: '#E6EEFD' }}>
                              <Text className="text-[8.5px] font-black" style={{ color: BLEU }}>AUJOURD&apos;HUI</Text>
                            </View>
                          ) : null}
                        </View>
                        <Text className="text-[13px] font-black" style={{ color: h.ferme ? '#DC2626' : aujourdhui ? '#059669' : '#111' }}>
                          {h.ferme ? 'Fermé' : `${h.ouverture ?? '--:--'} – ${h.fermeture ?? '--:--'}`}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              </View>
            </>
          ) : null}
        </View>
      </ScrollView>

      <FeuilleImageProfil
        visible={feuille !== null}
        titre={feuille === 'couverture' ? 'Photo de couverture' : 'Logo de la boutique'}
        enCours={enCours}
        onFermer={() => !enCours && setFeuille(null)}
        onGalerie={() => feuille && changerImage(feuille, 'galerie')}
        onCamera={() => feuille && changerImage(feuille, 'camera')}
        onRetirer={aUneImage && feuille ? () => retirerImage(feuille) : undefined}
      />
      <PanneauNotifications visible={notifsOuvertes} onFermer={() => setNotifsOuvertes(false)} />
    </View>
  );
}

/** Carte d'un article : même cadre que les cartes de documents du Profil (vignette, nom, détail, trois actions). */
function CarteArticle({
  article,
  onVoir,
  onModifier,
  onRetirer,
}: {
  article: MonArticle;
  onVoir: () => void;
  onModifier: () => void;
  onRetirer: () => void;
}) {
  const photo = article.photos[0] ? urlPhoto(article.photos[0]) : null;
  return (
    <View className="rounded-2xl overflow-hidden" style={{ width: '47.5%', backgroundColor: CARTE, borderWidth: 1, borderColor: BORDURE }}>
      <Pressable onPress={onModifier} className="w-full aspect-square bg-[#E8E4DA] items-center justify-center">
        {photo ? (
          <Image source={{ uri: photo }} alt={article.titre} style={{ width: '100%', height: '100%' }} contentFit="cover" />
        ) : (
          <>
            <Ionicons name="image-outline" size={30} color="rgba(0,0,0,0.3)" />
            <Text className="text-[11px] font-bold mt-1" style={{ color: 'rgba(0,0,0,0.45)' }}>Photo produit</Text>
          </>
        )}
        {article.quantite > 0 ? (
          <View className="absolute top-2 left-2 rounded px-1.5 py-0.5" style={{ backgroundColor: '#DC2626' }}>
            <Text className="text-white text-[9px] font-black">LIVE</Text>
          </View>
        ) : null}
      </Pressable>
      <View className="p-2.5">
        <Text className="text-[12px] font-bold text-[#1A1A1A]" numberOfLines={1}>
          {article.titre}
        </Text>
        <Text className="text-[12px] font-black text-[#1A1A1A] mt-0.5">{prixLisible(article.prix_xof)} CFA</Text>
        <View className="flex-row gap-2 mt-2">
          <Pressable onPress={onVoir} accessibilityLabel="Voir" className="w-8 h-8 rounded-lg bg-[#F2F0EA] items-center justify-center">
            <Ionicons name="eye-outline" size={14} color="#1A1A1A" />
          </Pressable>
          <Pressable onPress={onModifier} accessibilityLabel="Modifier" className="w-8 h-8 rounded-lg bg-[#F2F0EA] items-center justify-center">
            <Ionicons name="pencil-outline" size={14} color="#1A1A1A" />
          </Pressable>
          <Pressable onPress={onRetirer} accessibilityLabel="Retirer" className="w-8 h-8 rounded-lg bg-red-50 items-center justify-center">
            <Ionicons name="trash-outline" size={14} color="#dc2626" />
          </Pressable>
        </View>
      </View>
    </View>
  );
}
