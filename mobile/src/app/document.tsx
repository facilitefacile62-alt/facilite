import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Platform, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';

import { composerMessage } from '@/lib/documentsOperationsLogique';
import { htmlPdf } from '@/lib/htmlPdf';
import { nettoyerTexte } from '@/lib/importDocumentLogique';

// Visionneuse de document — maquette « Profil — Visionneuse PDF » (39) :
// en-tête « ‹ Retour » + nom du fichier, bouton de téléchargement à droite,
// document affiché en plein écran, barre du bas toujours visible (elle est
// posée par le layout racine).
//
// Charte §4 : tous les documents sont des PDF ouverts dans une visionneuse
// INTÉGRÉE ; seule la pièce d'identité est une image. D'où les deux rendus.
//
// La WebView Android ne sait pas afficher un PDF (page blanche) : pdf.js le
// dessine sur le téléphone (lib/htmlPdf.ts), sans envoyer le fichier à un tiers.
// iOS et le web l'affichent directement.
//
// Audit du 28/12/2026 : avant, une WebView qui n'arrivait pas à charger (lien signé expiré, réseau coupé, fichier absent) restait BLANCHE, sans message,
// et le bouton « Télécharger » avalait ses erreurs. Maintenant : cercle de chargement, message clair avec la cause et un code (« Le document n'a pas pu
// être ouvert : … »), délai maximum de 30 s, bouton Réessayer, et une alerte si le téléchargement ne peut pas s'ouvrir.
const FOND_SOMBRE = '#1F2430';
const DELAI_AFFICHAGE_MS = 30_000;

export default function VisionneuseDocumentScreen() {
  const router = useRouter();
  const { url, titre, image } = useLocalSearchParams<{ url?: string; titre?: string; image?: string }>();
  const estImage = image === '1';
  const lien = typeof url === 'string' ? url : '';
  const [essai, setEssai] = useState(0);
  const [charge, setCharge] = useState(false);
  const [probleme, setProbleme] = useState<string | null>(null);

  // Délai maximum : si ni « chargé » ni erreur n'est arrivé au bout de 30 s, on le dit au lieu de laisser un écran vide.
  useEffect(() => {
    if (!lien || charge || probleme) return;
    const minuteur = setTimeout(() => {
      setProbleme(
        composerMessage('ouverture', 'ouverture-delai', "le document n'a pas répondu à temps. Vérifiez votre connexion internet puis touchez Réessayer.")
      );
    }, DELAI_AFFICHAGE_MS);
    return () => clearTimeout(minuteur);
  }, [lien, charge, probleme, essai]);

  const signaler = (code: string, raison: string, detail = '') =>
    setProbleme(composerMessage('ouverture', code, raison, nettoyerTexte(detail).slice(0, 80)));

  function retour() {
    if (router.canGoBack()) router.back();
    else router.replace('/profil');
  }

  function reessayer() {
    setProbleme(null);
    setCharge(false);
    setEssai((n) => n + 1);
  }

  function telecharger() {
    if (!lien) return;
    Linking.openURL(lien).catch((e: unknown) =>
      Alert.alert(
        'Téléchargement impossible',
        composerMessage('telechargement', 'telechargement-aucune-app', "aucune application n'a pu ouvrir ce fichier.", e instanceof Error ? nettoyerTexte(e.message).slice(0, 80) : '')
      )
    );
  }

  const enChargement = Boolean(lien) && !charge && !probleme;

  return (
    <View className="flex-1 bg-[#F2F0EA]">
      <SafeAreaView className="flex-1" edges={['top']}>
        <View className="flex-row items-center gap-3 px-4 py-3 bg-white border-b border-black/[0.06]">
          <Pressable
            onPress={retour}
            accessibilityLabel="Retour"
            className="flex-row items-center gap-1.5 bg-[#F2F0EA] rounded-full px-3 py-2">
            <Ionicons name="arrow-back" size={15} color="#1A1A1A" />
            <Text className="text-[12.5px] font-bold text-[#1A1A1A]">Retour</Text>
          </Pressable>
          <View className="flex-1 min-w-0">
            <Text className="text-[13.5px] font-extrabold text-[#1A1A1A]" numberOfLines={1}>
              {titre || 'Document'}
            </Text>
            <Text className="text-[11px] text-black/45">{estImage ? 'Image' : 'PDF'}</Text>
          </View>
          <Pressable
            onPress={telecharger}
            accessibilityLabel="Télécharger"
            className="w-9 h-9 rounded-xl bg-[#F2F0EA] items-center justify-center">
            <Ionicons name="download-outline" size={16} color="#1A1A1A" />
          </Pressable>
        </View>

        <View className="flex-1" style={{ backgroundColor: FOND_SOMBRE }}>
          {!lien ? (
            <View className="flex-1 items-center justify-center px-8">
              <Text className="text-white/70 text-[13px] text-center">Document introuvable.</Text>
            </View>
          ) : estImage ? (
            <Image
              key={essai}
              source={{ uri: lien }}
              alt={titre || 'Document'}
              style={{ flex: 1 }}
              contentFit="contain"
              onLoad={() => setCharge(true)}
              onError={(e) => signaler('ouverture-image', "l'image n'a pas pu s'afficher.", String((e as { error?: unknown }).error ?? ''))}
            />
          ) : Platform.OS === 'android' ? (
            <WebView
              key={essai}
              originWhitelist={['*']}
              source={{ html: htmlPdf(lien) }}
              javaScriptEnabled
              onMessage={(e) => {
                if (e.nativeEvent.data === 'ok') setCharge(true);
                else if (e.nativeEvent.data === 'erreur') signaler('ouverture-affichage', "le document n'a pas pu s'afficher.");
              }}
              onError={(e) => signaler('ouverture-affichage', "le document n'a pas pu s'afficher.", e.nativeEvent.description)}
              style={{ flex: 1, backgroundColor: FOND_SOMBRE }}
            />
          ) : (
            <WebView
              key={essai}
              source={{ uri: lien }}
              onLoad={() => setCharge(true)}
              onError={(e) => signaler('ouverture-affichage', "le document n'a pas pu s'afficher.", e.nativeEvent.description)}
              onHttpError={(e) =>
                signaler(
                  'ouverture-http',
                  e.nativeEvent.statusCode === 400 || e.nativeEvent.statusCode === 401 || e.nativeEvent.statusCode === 403
                    ? "le lien du document a expiré. Touchez Retour puis rouvrez le document."
                    : e.nativeEvent.statusCode === 404
                      ? "le fichier n'existe plus sur nos serveurs. Supprimez ce document puis ajoutez-le de nouveau."
                      : 'le service ne répond pas pour le moment. Réessayez dans quelques minutes.',
                  `HTTP ${e.nativeEvent.statusCode}`
                )
              }
              style={{ flex: 1, backgroundColor: FOND_SOMBRE }}
            />
          )}

          {enChargement ? (
            <View pointerEvents="none" className="absolute inset-0 items-center justify-center">
              <ActivityIndicator color="#FFFFFF" size="large" />
            </View>
          ) : null}

          {probleme ? (
            <View className="absolute inset-0 items-center justify-center px-8" style={{ backgroundColor: FOND_SOMBRE }}>
              <Ionicons name="cloud-offline-outline" size={34} color="rgba(255,255,255,0.5)" />
              <Text className="text-white text-[13px] text-center mt-3" accessibilityRole="alert">
                {probleme}
              </Text>
              <View className="flex-row gap-3 mt-5">
                <Pressable onPress={reessayer} accessibilityRole="button" accessibilityLabel="Réessayer" className="rounded-full bg-white px-5 py-2.5">
                  <Text className="text-[13px] font-bold text-[#1A1A1A]">Réessayer</Text>
                </Pressable>
                <Pressable onPress={telecharger} accessibilityRole="button" accessibilityLabel="Ouvrir dans le navigateur" className="rounded-full px-5 py-2.5" style={{ borderWidth: 1, borderColor: 'rgba(255,255,255,0.5)' }}>
                  <Text className="text-[13px] font-bold text-white">Ouvrir dans le navigateur</Text>
                </Pressable>
              </View>
            </View>
          ) : null}
        </View>
      </SafeAreaView>
    </View>
  );
}
