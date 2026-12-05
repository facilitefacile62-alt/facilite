import { useRouter } from 'expo-router';
import { setAudioModeAsync } from 'expo-audio';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import { BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { useSansBalayageRetour } from '@/lib/sansBalayageRetour';

import { CONTENU } from './contenu';
import { PREPARATION } from './preparation';
import { arreter, direAvecVoix } from './voix';

// Formation de lecture « Miki et Mimi » : les 65 pages (sommaire, leçons, révisions) dans une WebView plein écran,
// avec la voix de l'utilisateur (fichiers enregistrés) ou la voix de synthèse de l'iPhone. Écran de TEST : il n'est
// proposé dans le menu qu'en développement (Expo Go) et n'a aucun interrupteur de production.
const INDIGO = '#2b3a8f';
const FOND = '#fff8ec';

export default function FormationLecture() {
  // Les leçons se touchent et se tracent au doigt : un balayage de gauche à droite ne doit jamais faire quitter la formation (seul « ‹ Retour » en sort).
  useSansBalayageRetour();
  const router = useRouter();
  const marges = useSafeAreaInsets();
  const [page, setPage] = useState('index');
  const sommaire = page === 'index';

  const quitter = useCallback(() => {
    arreter();
    if (router.canGoBack()) router.back();
    else router.replace('/menu');
  }, [router]);

  // La voix doit être audible même quand l'interrupteur de sonnerie de l'iPhone est sur silence.
  useEffect(() => {
    setAudioModeAsync({ playsInSilentMode: true }).catch(() => {});
    return () => arreter();
  }, []);

  // Bouton retour d'Android : d'une leçon au sommaire de la formation ; du sommaire, retour normal dans l'application.
  useEffect(() => {
    const abonnement = BackHandler.addEventListener('hardwareBackPress', () => {
      if (page !== 'index') {
        arreter();
        setPage('index');
        return true;
      }
      return false;
    });
    return () => abonnement.remove();
  }, [page]);

  const surMessage = useCallback((evenement: WebViewMessageEvent) => {
    if (!CONTENU) return;
    let message: { type?: string; texte?: string; vitesse?: number; page?: string };
    try {
      message = JSON.parse(evenement.nativeEvent.data);
    } catch {
      return;
    }
    if (message.type === 'stop') {
      arreter();
    } else if (message.type === 'dire' && typeof message.texte === 'string') {
      const vitesse = Math.min(1, Math.max(0.5, Number(message.vitesse) || 0.8));
      direAvecVoix(CONTENU, message.texte, vitesse);
    } else if (message.type === 'ouvrir' && message.page && CONTENU.PAGES[message.page]) {
      arreter();
      setPage(message.page);
    }
  }, []);

  if (!CONTENU) {
    return (
      <View style={[styles.ecran, { paddingTop: marges.top }]}>
        <StatusBar style="light" />
        <View style={styles.barre}>
          <Pressable accessibilityRole="button" accessibilityLabel="Retour à l'application" onPress={quitter} style={styles.retour}>
            <Text style={styles.retourTexte}>‹ Retour</Text>
          </Pressable>
        </View>
        <View style={styles.absent}>
          <Text style={styles.absentTitre}>Formation de lecture non installée</Text>
          <Text style={styles.absentTexte}>
            Le contenu de « Miki et Mimi » n'est pas dans cette copie de l'application. Dans le dossier mobile, lance :{'\n\n'}npm run formation:sync{'\n\n'}puis recharge l'application.
          </Text>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.ecran, { paddingTop: marges.top }]}>
      <StatusBar style="light" />
      <View style={styles.barre}>
        {sommaire ? (
          <>
            <Pressable accessibilityRole="button" accessibilityLabel="Retour à l'application" onPress={quitter} style={styles.retour}>
              <Text style={styles.retourTexte}>‹ Retour</Text>
            </Pressable>
            <Text style={styles.titreCourt} numberOfLines={1}>Miki et Mimi</Text>
          </>
        ) : (
          <>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Retour au sommaire"
              onPress={() => { arreter(); setPage('index'); }}
              style={styles.retour}
            >
              <Text style={styles.retourTexte}>‹ Sommaire</Text>
            </Pressable>
            <Text style={styles.titreCourt} numberOfLines={1}>{CONTENU.TITRES[page]}</Text>
          </>
        )}
      </View>
      <WebView
        key={page}
        style={styles.web}
        source={{ html: CONTENU.PAGES[page], baseUrl: 'https://localhost/' }}
        originWhitelist={['*']}
        javaScriptEnabled
        domStorageEnabled
        injectedJavaScriptBeforeContentLoaded={PREPARATION}
        onMessage={surMessage}
        bounces={false}
        allowsInlineMediaPlayback
        contentInsetAdjustmentBehavior="never"
        automaticallyAdjustContentInsets={false}
        setSupportMultipleWindows={false}
      />
      <View style={{ height: marges.bottom, backgroundColor: FOND }} />
    </View>
  );
}

const styles = StyleSheet.create({
  ecran: { flex: 1, backgroundColor: INDIGO },
  barre: { height: 48, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, backgroundColor: INDIGO },
  titreCourt: { color: '#ffffff', fontSize: 16, fontWeight: '600', marginLeft: 10, flex: 1 },
  retour: { backgroundColor: '#f2a93b', borderRadius: 999, paddingVertical: 8, paddingHorizontal: 14 },
  retourTexte: { color: '#1f2552', fontSize: 16, fontWeight: '700' },
  web: { flex: 1, backgroundColor: FOND },
  absent: { flex: 1, backgroundColor: FOND, padding: 24, gap: 12 },
  absentTitre: { color: '#1f2552', fontSize: 20, fontWeight: '700' },
  absentTexte: { color: '#1f2552', fontSize: 16, lineHeight: 24 },
});
