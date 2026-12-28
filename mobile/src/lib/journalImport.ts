import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

import { ajouterAuJournal, entreeJournal, type EntreeJournalImport, type ErreurImport } from '@/lib/importDocumentLogique';

// Journal local des échecs d'import de document : les 20 derniers, rangés sur le téléphone (jamais envoyés nulle part), SANS donnée personnelle
// (voir entreeJournal : type MIME, taille arrondie, étape, code court, texte technique nettoyé). Il sert à comprendre un échec constaté en essai.
const CLE = 'journal_import_document_v1';

export async function journaliserEchecImport(
  e: ErreurImport,
  brut: unknown,
  contexte: { type?: string | null; tailleOctets?: number | null; dureeMs?: number | null }
): Promise<void> {
  const entree = entreeJournal(e, brut, { ...contexte, plateforme: `${Platform.OS} ${String(Platform.Version)}` });
  if (__DEV__) console.warn('[import-document]', JSON.stringify(entree));
  try {
    const actuel = await lireJournalImport();
    await AsyncStorage.setItem(CLE, JSON.stringify(ajouterAuJournal(actuel, entree)));
  } catch {
    // Le journal ne doit jamais faire échouer l'import ni masquer son message d'erreur.
  }
}

export async function lireJournalImport(): Promise<EntreeJournalImport[]> {
  try {
    const texte = await AsyncStorage.getItem(CLE);
    const liste = texte ? JSON.parse(texte) : [];
    return Array.isArray(liste) ? (liste as EntreeJournalImport[]) : [];
  } catch {
    return [];
  }
}
