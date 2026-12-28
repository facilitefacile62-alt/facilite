import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Linking, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import ApercuDocument from '@/components/ApercuDocument';
import AvatarProfil from '@/components/AvatarProfil';
import CatalogueCv from '@/components/CatalogueCv';
import CatalogueModelesDocuments from '@/components/CatalogueModelesDocuments';
import FaciliteHeader from '@/components/FaciliteHeader';
import { useImportDocument } from '@/components/FeuilleImportDocument';
import FeuillePhotoProfil from '@/components/FeuillePhotoProfil';
import LigneOutil from '@/components/LigneOutil';
import { useAuth } from '@/context/AuthContext';
import { usePaiementsAutorises } from '@/lib/biensNumeriques';
import {
  badgeDocument,
  estDocumentWord,
  chargerMesDocumentsBorne,
  dateLisible,
  supprimerDocument,
  urlSigneeDocument,
  type DocumentProfil,
} from '@/lib/documents';
import { classerErreurDocument, ErreurDocument } from '@/lib/documentsOperationsLogique';
import { useFonctionnalite, useFonctionnalites } from '@/lib/featureFlags';
import { marquerLivraisonsLues } from '@/lib/notifications';
import { OUTILS } from '@/lib/outils';
import { invaliderCompteurs } from '@/lib/useCompteursNonLus';
import { chargerMesBoutiques, type MaBoutique } from '@/lib/vendeur';
import { useT } from '@/lib/i18n';

// Profil Facilité — maquettes « Profil — Documents » (37) et
// « Profil — Fonctionnalités » (38).
//
// L'écran précédent était un menu à trois lignes (Informations
// personnelles / Mes CV et documents / Paramètres) avec un bouton
// Déconnexion : rien de commun avec les maquettes. Charte §4 : en-tête
// avec photo, nom de la boutique et sa description, boutons « Modifier
// infos » et « Paramètres », puis DEUX onglets — Documents et
// Fonctionnalités — et surtout PAS de déconnexion ici (elle vit dans les
// Réglages).
const CARTE = '#FFFFFF';
const BORDURE = 'rgba(0,0,0,0.06)';
const BLEU = '#2563EB';
const VERT = '#10B981';

type Onglet = 'documents' | 'fonctionnalites' | 'achat-cv' | 'modeles-documents';

export default function ProfilScreen() {
  const t = useT();
  const router = useRouter();
  const { user, profile, refreshProfile } = useAuth();
  const userId = user?.id;

  const achatsNumeriquesAutorises = usePaiementsAutorises();
  // Absent de la version boutiques (voir retrait-boutique.js).
  const modelesDocumentsOuverts = useFonctionnalite('app_modeles_documents');
  const autorise = useFonctionnalites();
  const fonctionnalitesOuvertes = autorise(['nav_plus_fonctionnalites', 'feat_app_fonctionnalites']);
  const outilsVisibles = OUTILS.filter((o) => autorise(o.interrupteur));

  // Ouvert depuis le menu ☰ (tuile « Fonctionnalités ») : l'onglet Fonctionnalités s'affiche d'emblée, avec un bouton Retour vers là d'où l'on vient.
  const { onglet: ongletDemande, retour: retourDemande } = useLocalSearchParams<{ onglet?: string; retour?: string }>();
  const [onglet, setOnglet] = useState<Onglet>(
    ongletDemande === 'fonctionnalites' && fonctionnalitesOuvertes ? 'fonctionnalites' : ongletDemande === 'achat-cv' && achatsNumeriquesAutorises ? 'achat-cv' : 'documents'
  );
  // Onglet affiché, lu par le chargement de la liste qui suit chaque retour sur Profil (voir plus bas) sans le relancer à chaque changement d'onglet.
  const ongletAffiche = useRef<Onglet>(onglet);
  useEffect(() => {
    ongletAffiche.current = onglet;
  }, [onglet]);
  const { width: largeurEcran } = useWindowDimensions();
  const rangeeOnglets = useRef<ScrollView>(null);
  const [documents, setDocuments] = useState<DocumentProfil[] | null>(null);
  // Message d'erreur de la LISTE (avec la cause et un code), ou null. « tentative » relance le chargement avec le bouton Réessayer.
  const [erreur, setErreur] = useState<string | null>(null);
  const [tentative, setTentative] = useState(0);
  const { ouvrir: importer, occupe: envoiEnCours, etape: etapeImport, feuille: feuilleImport } = useImportDocument((nouveau) =>
    setDocuments((liste) => [nouveau, ...(liste ?? [])])
  );
  const [boutique, setBoutique] = useState<MaBoutique | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (!userId) return;
      void tentative; // change à chaque « Réessayer » : relance ce chargement
      let annule = false;
      chargerMesDocumentsBorne(userId)
        .then((d) => {
          if (annule) return;
          setDocuments(d);
          setErreur(null);
          // Chaque retour sur Profil (liste Documents affichée) : les documents livrés par un administrateur depuis la dernière visite sont VUS, la pastille de l'onglet retombe. Avant le
          // 15/11/2026 cela ne se faisait qu'à la toute première ouverture de la liste : une livraison reçue ensuite laissait la pastille allumée même après avoir vu le document.
          if (ongletAffiche.current === 'documents') {
            marquerLivraisonsLues()
              .then((n) => {
                if (n > 0) invaliderCompteurs();
              })
              .catch(() => {});
          }
        })
        .catch((e) => {
          if (!annule) setErreur(classerErreurDocument(e, 'liste').message);
        });
      chargerMesBoutiques(userId)
        .then((liste) => {
          if (!annule) setBoutique(liste[0] ?? null);
        })
        .catch(() => {});
      return () => {
        annule = true;
      };
    }, [userId, tentative])
  );

  // La liste de Profil > Documents est affichée : les documents déposés par un administrateur sont vus, la pastille de l'onglet Profil retombe (la décision « remplacer ou refuser », quand
  // l'espace est plein, se prend sur le site : Sécurité du compte).
  const documentsAffiches = onglet === 'documents' && documents !== null;
  useEffect(() => {
    if (!userId || !documentsAffiches) return;
    marquerLivraisonsLues()
      .then((n) => {
        if (n > 0) invaliderCompteurs();
      })
      .catch(() => {});
  }, [userId, documentsAffiches]);

  // Ouvrir / Télécharger : le lien signé est demandé au serveur (jusqu'à 20 s au pire). Pendant ce temps un voile avec un cercle montre que ça travaille, les
  // touchers répétés sont ignorés, et un échec dit POURQUOI (réseau, session, fichier absent du stockage) avec un code, au lieu de ne rien faire.
  const [actionEnCours, setActionEnCours] = useState(false);
  const actionRef = useRef(false);
  const lancerAction = async (
    titreErreur: string,
    operation: 'ouverture' | 'telechargement',
    d: DocumentProfil,
    suite: (url: string) => void | Promise<void>
  ) => {
    if (actionRef.current) return;
    actionRef.current = true;
    setActionEnCours(true);
    try {
      await suite(await urlSigneeDocument(d.chemin, operation));
    } catch (e) {
      Alert.alert(titreErreur, classerErreurDocument(e, operation).message);
    } finally {
      actionRef.current = false;
      setActionEnCours(false);
    }
  };

  const ouvrirDocument = (d: DocumentProfil) =>
    lancerAction('Document indisponible', 'ouverture', d, async (url) => {
      if (estDocumentWord(d)) {
        // Ni l'aperçu ni la visionneuse (faits pour les PDF) ne savent afficher un fichier Word : on le confie à l'application du téléphone.
        await Linking.openURL(url).catch(() => {
          throw new ErreurDocument('ouverture', 'ouverture-aucune-app', "aucune application n'a pu ouvrir ce document Word.");
        });
        return;
      }
      router.push(`/document?url=${encodeURIComponent(url)}&titre=${encodeURIComponent(d.titre)}&image=${d.estImage ? '1' : '0'}`);
    });

  // « Télécharger » : on ouvre l'URL signée hors de l'app, c'est le
  // téléchargeur du téléphone qui prend le relais (aucun module de
  // téléchargement natif n'est installé, on ne simule rien).
  const telechargerDocument = (d: DocumentProfil) =>
    lancerAction('Téléchargement impossible', 'telechargement', d, async (url) => {
      await Linking.openURL(url).catch(() => {
        throw new ErreurDocument('telechargement', 'telechargement-aucune-app', "aucune application n'a pu ouvrir ce fichier.");
      });
    });

  const confirmerSuppression = (d: DocumentProfil) => {
    Alert.alert('Supprimer ce document ?', d.titre, [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Supprimer',
        style: 'destructive',
        onPress: () => {
          supprimerDocument(d.id)
            .then(() => setDocuments((liste) => (liste ?? []).filter((x) => x.id !== d.id)))
            .catch((e: unknown) => Alert.alert('Suppression impossible', classerErreurDocument(e, 'suppression').message));
        },
      },
    ]);
  };

  // Toucher la photo : feuille « Ma photo » (avatar au choix, ou photo / logo depuis la galerie).
  const [feuillePhoto, setFeuillePhoto] = useState(false);
  const changerPhoto = () => setFeuillePhoto(true);

  const nomAffiche = boutique?.nom || profile?.full_name || 'Mon profil';
  // Sous le nom : la description de la boutique, sinon le titre professionnel ou la bio
  // du profil (maquette 44) — jamais l'adresse e-mail du compte.
  const texteProfil = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  const sousTitre = boutique
    ? [boutique.quartier, boutique.ville].filter(Boolean).join(', ') || 'Boutique sur Facilité'
    : texteProfil(profile?.headline) ?? texteProfil(profile?.bio) ?? '';

  return (
    <View className="flex-1 bg-[#F2F0EA]">
      <SafeAreaView className="flex-1" edges={['top']}>
        <FaciliteHeader />
        {feuilleImport}
        <FeuillePhotoProfil visible={feuillePhoto} onClose={() => setFeuillePhoto(false)} aUneImage={Boolean(profile?.avatar_url)} />

        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 24 }}>
          {retourDemande ? (
            <View className="px-4 pt-3">
              <Pressable
                onPress={() => router.navigate('/menu' as Href)}
                accessibilityRole="button"
                accessibilityLabel="Retour"
                className="flex-row items-center gap-1.5 self-start rounded-full bg-white px-3.5"
                style={{ height: 40 }}>
                <Ionicons name="arrow-back" size={17} color="#1A1A1A" />
                <Text className="text-[13.5px] font-black text-[#1A1A1A]">{t('Retour')}</Text>
              </Pressable>
            </View>
          ) : null}
          {/* En-tête de profil : photo + « + », nom de la boutique, Modifier infos */}
          <View className="px-4 pt-4">
            <View className="flex-row items-center gap-3">
              <Pressable
                onPress={changerPhoto}
                accessibilityLabel="Photo de profil"
                className="w-[72px] h-[72px] rounded-full bg-[#E8E4DA] items-center justify-center">
                <AvatarProfil valeur={profile?.avatar_url} nom={String(profile?.full_name ?? '')} taille={72} fond="#E8E4DA" />
                <View
                  className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full items-center justify-center border-2 border-[#F2F0EA]"
                  style={{ backgroundColor: VERT }}>
                  <Ionicons name="add" size={14} color="#fff" />
                </View>
              </Pressable>

              {/* Nom sur toute la largeur, « Modifier infos » dessous (comme « Ma boutique ») : à côté, le bouton coupait le nom sur les petits téléphones. */}
              <View className="flex-1 min-w-0">
                <View className="flex-row items-center gap-1.5">
                  <Ionicons name="storefront" size={15} color="#B45309" />
                  <Text className="text-[16px] font-black text-[#1A1A1A] flex-1" numberOfLines={2}>
                    {nomAffiche}
                  </Text>
                </View>
                <Text className="text-[12px] text-black/50 mt-1" numberOfLines={2}>
                  {sousTitre}
                </Text>
                <Pressable
                  onPress={() => router.push('/mon-profil/a-propos')}
                  className="self-start flex-row items-center gap-1.5 bg-white rounded-xl px-3 py-2.5 mt-2"
                  style={{ borderWidth: 1, borderColor: BORDURE }}>
                  <Ionicons name="pencil" size={13} color="#1A1A1A" />
                  <Text className="text-[12px] font-bold text-[#1A1A1A]">{t('Modifier infos')}</Text>
                </Pressable>
              </View>
            </View>
          </View>

          {/* Onglets Documents / Fonctionnalités / Achat de CV (jamais « Publications »). « Achat de CV » est masqué sur iOS (biens numériques,
              règle Apple 3.1.1) : il ne reste alors que les deux premiers, comme avant. Les trois tiennent dans la largeur (marges 8 px, espace
              6 px) ; sur un très petit écran la rangée défile et l'onglet actif reste visible. */}
          {(() => {
            const liste = [
              { id: 'documents' as const, label: 'Documents', icone: 'document-text-outline' as const },
              ...(fonctionnalitesOuvertes ? [{ id: 'fonctionnalites' as const, label: 'Fonctionnalités', icone: 'flash-outline' as const }] : []),
              ...(achatsNumeriquesAutorises ? [{ id: 'achat-cv' as const, label: 'Achat de CV', icone: 'bag-handle-outline' as const }] : []),
              // Paiements fermés : « Modèles de documents » prend la place de « Achat de CV » (pas de prix ; un modèle choisi ouvre WhatsApp vers Facilité).
              ...(!achatsNumeriquesAutorises && modelesDocumentsOuverts ? [{ id: 'modeles-documents' as const, label: 'Modèles de documents', icone: 'document-text-outline' as const }] : []),
            ];
            const nb = liste.length;
            const marge = nb > 2 ? 8 : 16;
            const espace = nb > 2 ? 6 : 10;
            const largeur = Math.max(112, Math.floor((largeurEcran - marge * 2 - espace * (nb - 1)) / nb));
            return (
              <ScrollView
                ref={rangeeOnglets}
                horizontal
                showsHorizontalScrollIndicator={false}
                className="mt-4 flex-grow-0"
                contentContainerStyle={{ paddingHorizontal: marge, gap: espace }}>
                {liste.map((o, i) => {
                  const actif = onglet === o.id;
                  return (
                    <Pressable
                      key={o.id}
                      onPress={() => {
                        setOnglet(o.id);
                        rangeeOnglets.current?.scrollTo({ x: Math.max(0, i * (largeur + espace) - 24), animated: true });
                      }}
                      className="flex-row items-center justify-center gap-1.5 rounded-xl py-3"
                      style={{
                        width: largeur,
                        backgroundColor: CARTE,
                        borderWidth: actif ? 1.5 : 1,
                        borderColor: actif ? '#1A1A1A' : BORDURE,
                      }}>
                      <Ionicons name={o.icone} size={14} color="#1A1A1A" />
                      <Text className={`text-[13px] ${actif ? 'font-black' : 'font-semibold'} text-[#1A1A1A]`} numberOfLines={1}>{t(o.label)}</Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            );
          })()}

          {onglet === 'documents' ? (
            <View className="px-4 mt-3">
              <Pressable
                onPress={importer}
                disabled={envoiEnCours}
                className="rounded-2xl py-3.5 items-center justify-center flex-row gap-2"
                style={{ backgroundColor: CARTE, borderWidth: 1, borderColor: BORDURE, opacity: envoiEnCours ? 0.6 : 1 }}>
                {envoiEnCours ? (
                  <ActivityIndicator color={BLEU} size="small" />
                ) : (
                  <Ionicons name="add" size={16} color={BLEU} />
                )}
                <Text className="text-[13.5px] font-bold" style={{ color: BLEU }}>
                  {envoiEnCours ? t(etapeImport ?? 'Envoi en cours…') : t('Ajouter mes documents')}
                </Text>
              </Pressable>

              {documents === null ? (
                erreur ? (
                  <View className="py-12 px-6 items-center">
                    <Ionicons name="cloud-offline-outline" size={32} color="rgba(0,0,0,0.25)" />
                    <Text className="text-[13px] text-black/50 text-center mt-2">{erreur}</Text>
                    <Pressable
                      onPress={() => {
                        setErreur(null);
                        setTentative((n) => n + 1);
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={t('Réessayer')}
                      className="mt-4 rounded-full px-5 py-2.5"
                      style={{ backgroundColor: BLEU }}>
                      <Text className="text-white text-[13px] font-bold">{t('Réessayer')}</Text>
                    </Pressable>
                  </View>
                ) : (
                  <View className="py-12 items-center">
                    <ActivityIndicator color={BLEU} />
                  </View>
                )
              ) : documents.length === 0 ? (
                <View className="py-12 px-6 items-center">
                  <Ionicons name="document-outline" size={32} color="rgba(0,0,0,0.25)" />
                  <Text className="text-[13px] text-black/50 text-center mt-2">
                    {t("Aucun document pour l'instant. Ajoutez votre CV ou votre lettre de motivation.")}
                  </Text>
                </View>
              ) : (
                <View className="flex-row flex-wrap mt-3" style={{ gap: 12 }}>
                  {documents.map((d) => (
                    <CarteDocument
                      key={d.id}
                      document={d}
                      onOuvrir={() => ouvrirDocument(d)}
                      onTelecharger={() => telechargerDocument(d)}
                      onSupprimer={() => confirmerSuppression(d)}
                    />
                  ))}
                </View>
              )}
            </View>
          ) : onglet === 'achat-cv' && achatsNumeriquesAutorises ? (
            <CatalogueCv />
          ) : onglet === 'modeles-documents' && !achatsNumeriquesAutorises ? (
            <CatalogueModelesDocuments />
          ) : onglet === 'fonctionnalites' && fonctionnalitesOuvertes ? (
            <FlatList
              scrollEnabled={false}
              data={outilsVisibles}
              keyExtractor={(item) => item.id}
              contentContainerClassName="px-4 py-3"
              ItemSeparatorComponent={() => <View className="h-2.5" />}
              renderItem={({ item, index }) => <LigneOutil outil={item} vedette={index === 0} onPress={() => item.ouvrir(router)} />}
            />
          ) : null}
        </ScrollView>
      </SafeAreaView>
      {actionEnCours ? (
        <View className="absolute inset-0 items-center justify-center" style={{ backgroundColor: 'rgba(255,255,255,0.55)' }} accessibilityLabel={t('Ouverture du document…')}>
          <ActivityIndicator color={BLEU} size="large" />
        </View>
      ) : null}
    </View>
  );
}

/** Carte d'un document : aperçu, pastille PDF/PHOTO, nom, date, actions. */
function CarteDocument({
  document,
  onOuvrir,
  onTelecharger,
  onSupprimer,
}: {
  document: DocumentProfil;
  onOuvrir: () => void;
  onTelecharger: () => void;
  onSupprimer: () => void;
}) {
  return (
    <View
      className="rounded-2xl overflow-hidden"
      style={{ width: '47.5%', backgroundColor: CARTE, borderWidth: 1, borderColor: BORDURE }}>
      <Pressable onPress={onOuvrir} className="w-full aspect-[3/4] bg-[#E8E4DA] items-center justify-center">
        <ApercuDocument document={document} />
        <View className="absolute bottom-2 left-2 bg-black/70 rounded px-1.5 py-0.5">
          <Text className="text-white text-[9px] font-black">{badgeDocument(document)}</Text>
        </View>
      </Pressable>
      <View className="p-2.5">
        <Text className="text-[12px] font-bold text-[#1A1A1A]" numberOfLines={1}>
          {document.titre}
        </Text>
        <Text className="text-[10.5px] text-black/45 mt-0.5">{dateLisible(document.creeLe)}</Text>
        <View className="flex-row gap-2 mt-2">
          <Pressable
            onPress={onOuvrir}
            accessibilityLabel="Voir"
            className="w-8 h-8 rounded-lg bg-[#F2F0EA] items-center justify-center">
            <Ionicons name="eye-outline" size={14} color="#1A1A1A" />
          </Pressable>
          <Pressable
            onPress={onTelecharger}
            accessibilityLabel="Télécharger"
            className="w-8 h-8 rounded-lg bg-[#F2F0EA] items-center justify-center">
            <Ionicons name="download-outline" size={14} color="#1A1A1A" />
          </Pressable>
          <Pressable
            onPress={onSupprimer}
            accessibilityLabel="Supprimer"
            className="w-8 h-8 rounded-lg bg-red-50 items-center justify-center">
            <Ionicons name="trash-outline" size={14} color="#dc2626" />
          </Pressable>
        </View>
      </View>
    </View>
  );
}
