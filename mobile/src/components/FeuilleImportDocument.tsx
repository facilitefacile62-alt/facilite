import { Ionicons } from '@expo/vector-icons';
import { useRef, useState, type ReactElement } from 'react';
import { Alert, Modal, Platform, Pressable, Text, View } from 'react-native';

import { useAuth } from '@/context/AuthContext';
import {
  choisirFichierDocument,
  importerFichierDocument,
  verifierLimiteDocuments,
  type DocumentProfil,
  type FichierChoisi,
  type SourceDocument,
} from '@/lib/documents';
import { classerErreur, horloge, LIBELLE_ETAPE, messageImport, nouvelEtatImport, type EtapeImport, type EtatImport } from '@/lib/importDocumentLogique';
import { journaliserEchecImport } from '@/lib/journalImport';

// « Importer un document » (choix du 21/10/2026) : une feuille sombre posée en bas de l'écran, avec trois ronds — Document
// (fichier PDF, Word ou photo), Caméra (prendre une photo), Galerie (choisir une photo). Elle s'ouvre sur place, sans changer
// d'écran ; la limite de 2 documents est vérifiée avant de l'ouvrir.
const CHOIX: { id: SourceDocument; libelle: string; icone: keyof typeof Ionicons.glyphMap; couleur: string }[] = [
  { id: 'pdf', libelle: 'Document', icone: 'document-text', couleur: '#8B5CF6' },
  { id: 'camera', libelle: 'Caméra', icone: 'camera', couleur: '#EC4899' },
  { id: 'photo', libelle: 'Galerie', icone: 'images', couleur: '#3B82F6' },
];

/** Un import qui a échoué : ce qu'il faut pour le reprendre là où il s'est arrêté. */
type EssaiEnCours = { source: SourceDocument; fichier: FichierChoisi; etat: EtatImport };

export function useImportDocument(onAjoute?: (d: DocumentProfil) => void): {
  ouvrir: () => void;
  occupe: boolean;
  /** Étape en cours (« Envoi du fichier… ») ; null quand rien n'est en cours. */
  etape: string | null;
  feuille: ReactElement;
} {
  const { user } = useAuth();
  const [visible, setVisible] = useState(false);
  const [occupe, setOccupe] = useState(false);
  const [etape, setEtape] = useState<string | null>(null);

  // Sur iPhone, un sélecteur (fichiers, photos, appareil photo) ouvert PENDANT que cette feuille se ferme n'apparaît jamais et sa promesse ne se
  // termine jamais : l'écran « Envoi en cours… » tournait sans fin, sans message. On attend donc la fin de la fermeture (onDismiss) avant de l'ouvrir.
  const choixEnAttente = useRef<SourceDocument | null>(null);
  const enCours = useRef(false);
  const dernierEssai = useRef<EssaiEnCours | null>(null);

  const ouvrir = () => {
    if (!user?.id) {
      Alert.alert('Connexion requise', 'Connectez-vous pour importer un document.');
      return;
    }
    if (occupe) return;
    verifierLimiteDocuments(user.id)
      .then(() => setVisible(true))
      .catch((e: unknown) => {
        const erreur = classerErreur(e, 'liste');
        Alert.alert('Ajout impossible', erreur.code.endsWith('-regle') ? (e instanceof Error ? e.message : messageImport(erreur)) : messageImport(erreur));
      });
  };

  /** Envoi borné dans le temps d'un fichier déjà choisi (première fois ou reprise). Toute erreur : message avec code et cause, journal sans donnée personnelle, « Réessayer ». */
  const executer = async (essai: EssaiEnCours) => {
    if (!user?.id || enCours.current) return;
    enCours.current = true;
    setOccupe(true);
    setEtape(LIBELLE_ETAPE.liste);
    const debut = horloge();
    try {
      const d = await importerFichierDocument(user.id, essai.fichier, essai.etat, (e: EtapeImport) => {
        if (e !== 'selection') setEtape(LIBELLE_ETAPE[e]);
      });
      dernierEssai.current = null;
      onAjoute?.(d);
      Alert.alert('Document ajouté', `« ${d.titre} » est dans Profil > Documents.`);
    } catch (e) {
      const erreur = classerErreur(e, 'envoi');
      journaliserEchecImport(erreur, e, { type: essai.fichier.mimeType, tailleOctets: essai.fichier.size, dureeMs: horloge() - debut }).catch(() => {});
      dernierEssai.current = essai;
      Alert.alert('Import impossible', messageImport(erreur), [
        { text: 'Annuler', style: 'cancel', onPress: () => (dernierEssai.current = null) },
        { text: 'Réessayer', onPress: () => reessayer() },
      ]);
    } finally {
      enCours.current = false;
      setOccupe(false);
      setEtape(null);
    }
  };

  /** Reprend à l'étape qui a échoué (le fichier déjà envoyé n'est pas renvoyé). */
  const reessayer = () => {
    const essai = dernierEssai.current;
    if (essai) executer(essai);
  };

  /** Choix du fichier (sans « Envoi en cours »), puis envoi. */
  const lancer = async (source: SourceDocument) => {
    if (!user?.id || enCours.current) return;
    let fichier: FichierChoisi | null = null;
    try {
      fichier = await choisirFichierDocument(source);
    } catch (e) {
      const erreur = classerErreur(e, 'selection');
      journaliserEchecImport(erreur, e, { type: null, tailleOctets: null, dureeMs: null }).catch(() => {});
      Alert.alert('Import impossible', messageImport(erreur), [
        { text: 'Annuler', style: 'cancel' },
        { text: 'Réessayer', onPress: () => choisir(source) },
      ]);
      return;
    }
    if (!fichier) return; // sélecteur fermé : ce n'est pas une erreur
    await executer({ source, fichier, etat: nouvelEtatImport() });
  };

  const choisir = (source: SourceDocument) => {
    if (!user?.id) return;
    if (visible && Platform.OS === 'ios') {
      // La feuille est encore ouverte : on la ferme et on lance le choix quand iOS a fini de la fermer.
      choixEnAttente.current = source;
      setVisible(false);
      // Filet de sécurité si iOS n'appelait pas onDismiss (feuille déjà fermée) : on lance quand même après 700 ms.
      setTimeout(() => {
        const s = choixEnAttente.current;
        if (s) {
          choixEnAttente.current = null;
          lancer(s);
        }
      }, 700);
      return;
    }
    setVisible(false);
    lancer(source);
  };

  const finDeFermeture = () => {
    const s = choixEnAttente.current;
    if (s) {
      choixEnAttente.current = null;
      lancer(s);
    }
  };

  const feuille = (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={() => setVisible(false)} onDismiss={finDeFermeture}>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'flex-end' }} onPress={() => setVisible(false)}>
        <Pressable
          onPress={() => {}}
          style={{ backgroundColor: '#1F2023', borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: 22, paddingBottom: 30, paddingHorizontal: 20 }}>
          <Text style={{ color: '#fff', fontSize: 15, fontWeight: '800', textAlign: 'center', marginBottom: 18 }}>Importer un document</Text>
          <View style={{ flexDirection: 'row', justifyContent: 'space-around' }}>
            {CHOIX.map((c) => (
              <Pressable key={c.id} onPress={() => choisir(c.id)} accessibilityRole="button" accessibilityLabel={c.libelle} style={{ alignItems: 'center', gap: 8, width: 84 }}>
                <View style={{ width: 58, height: 58, borderRadius: 29, backgroundColor: '#2E3034', alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name={c.icone} size={26} color={c.couleur} />
                </View>
                <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 13, fontWeight: '600' }}>{c.libelle}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={{ color: 'rgba(255,255,255,0.55)', fontSize: 11.5, textAlign: 'center', marginTop: 16 }}>PDF, Word ou photo · 10 Mo maximum</Text>
        </Pressable>
      </Pressable>
    </Modal>
  );

  return { ouvrir, occupe, etape, feuille };
}
