import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { WebView } from 'react-native-webview';

import { estDocumentWord, urlDocument, type DocumentProfil } from '@/lib/documents';
import { htmlPdf } from '@/lib/htmlPdf';

// Vignette d'un document du profil : la PREMIÈRE PAGE du PDF (dessinée par pdf.js dans une petite WebView
// sans interaction) ou la photo elle-même. Tant que l'aperçu n'est pas prêt, ou s'il échoue, l'icône de
// document reste affichée dessous : la carte n'est jamais vide ni cassée.
export default function ApercuDocument({ document }: { document: DocumentProfil }) {
  const [url, setUrl] = useState<string | null>(null);
  const [pret, setPret] = useState(false);

  useEffect(() => {
    let annule = false;
    urlDocument(document.chemin)
      .then((u) => {
        if (!annule) setUrl(u);
      })
      .catch(() => {}); // la vignette reste l'icône du document : jamais d'erreur affichée pour un simple aperçu
    return () => {
      annule = true;
    };
  }, [document.chemin]);

  const word = estDocumentWord(document);
  const html = useMemo(() => (url && !document.estImage && !word ? htmlPdf(url, { premiereSeulement: true }) : null), [url, document.estImage, word]);

  return (
    <View className="absolute inset-0 items-center justify-center" pointerEvents="none">
      <Ionicons name={document.estImage ? 'image-outline' : 'document-text-outline'} size={30} color="rgba(0,0,0,0.3)" />
      {url && document.estImage ? (
        <Image source={{ uri: url }} alt={document.titre} style={{ position: 'absolute', width: '100%', height: '100%' }} contentFit="cover" />
      ) : null}
      {html ? (
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: pret ? 1 : 0, backgroundColor: '#fff' }}>
          <WebView
            originWhitelist={['*']}
            source={{ html }}
            javaScriptEnabled
            scrollEnabled={false}
            onMessage={(e) => setPret(e.nativeEvent.data === 'ok')}
            style={{ flex: 1, backgroundColor: '#fff' }}
          />
        </View>
      ) : null}
    </View>
  );
}
