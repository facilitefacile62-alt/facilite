import * as Crypto from 'expo-crypto';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { documentDejaPresent } from '@/lib/doublonDocumentLogique';
import { permissionGalerie } from '@/lib/galerie';
import { choisirDansFichiers, controlerFichierChoisi, importerFichier, type FichierChoisi } from '@/lib/importDocumentFlux';
import { convertirHeicEnJpeg } from '@/lib/convertirPhoto';
import { avecDelai, classerErreur, DELAIS_IMPORT_MS, estPhotoHeic, nouvelEtatImport, type EtapeImport, type EtatImport } from '@/lib/importDocumentLogique';
import { avecDelaiDocument, DELAIS_OPERATION_MS, ErreurDocument } from '@/lib/documentsOperationsLogique';

import { supabase } from '@/lib/supabase';

// Documents du profil (maquettes « Profil — Documents » 37 et
// « Visionneuse PDF » 39). Mêmes conventions que le site
// (src/app/profil/page.js), vérifiées ligne à ligne :
// - table `public.resumes` : title, type (« CV », « Lettre de motivation »…),
//   file_url, created_at ; RLS par propriétaire.
// - bucket PRIVÉ `resumes`, chemin `${userId}/${uuid}.${ext}` (jamais le nom
//   d'origine du fichier : il reste dans la colonne title) — l'URL n'est
//   jamais publique, elle est signée à la demande. Les anciens documents
//   gardent leur chemin `${userId}/cvs/...`.
// - suppression via la fonction SECURITY DEFINER `delete_own_resume`, qui
//   renvoie le chemin de stockage à retirer ensuite.

const BUCKET = 'resumes';
const DUREE_URL_SIGNEE_S = 300;

export type DocumentProfil = {
  id: string;
  titre: string;
  categorie: string | null;
  chemin: string | null;
  creeLe: string;
  /** Seule la pièce d'identité est une image ; tout le reste est un PDF. */
  estImage: boolean;
  /** Taille du fichier en octets, connue pour les documents importés avec l'anti-doublon (content.size) ; sinon null. */
  taille?: number | null;
};

type LigneResume = {
  id: string;
  title: string | null;
  type: string | null;
  file_url: string | null;
  created_at: string;
  /** content->>size (texte) : on ne lit PAS tout `content`, qui peut contenir un CV entier. */
  taille?: string | null;
};

function extension(nom: string): string {
  const m = /\.([a-z0-9]+)(?:\?|$)/i.exec(nom || '');
  return m ? m[1].toLowerCase() : '';
}

export function estFichierImage(nomOuChemin: string): boolean {
  return ['jpg', 'jpeg', 'png', 'webp', 'heic', 'gif'].includes(extension(nomOuChemin));
}

/** Vrai pour un fichier Word (.doc, .docx) : ni l'aperçu ni la visionneuse de l'app (faits pour les PDF) ne savent l'afficher. */
export function estDocumentWord(d: Pick<DocumentProfil, 'titre' | 'chemin'>): boolean {
  return ['doc', 'docx'].includes(extension(d.titre)) || (d.chemin ? ['doc', 'docx'].includes(extension(d.chemin)) : false);
}

/** « PDF », « WORD » ou « PHOTO » — la pastille de la maquette 37. */
export function badgeDocument(d: DocumentProfil): string {
  return d.estImage ? 'PHOTO' : estDocumentWord(d) ? 'WORD' : 'PDF';
}

/** "05/09/2026" — format court sous le nom du document. */
export function dateLisible(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const jj = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${jj}/${mm}/${d.getFullYear()}`;
}

function versDocument(r: LigneResume): DocumentProfil {
  const chemin = r.file_url ?? null;
  const titre = r.title || 'Document';
  return {
    id: r.id,
    titre,
    categorie: r.type ?? null,
    chemin,
    creeLe: r.created_at,
    estImage: estFichierImage(titre) || (chemin ? estFichierImage(chemin) : false),
    taille: r.taille && Number.isFinite(Number(r.taille)) ? Number(r.taille) : null,
  };
}

export async function chargerMesDocuments(userId: string): Promise<DocumentProfil[]> {
  const { data, error } = await supabase
    .from('resumes')
    .select('id, title, type, file_url, created_at, taille:content->>size')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return ((data ?? []) as LigneResume[]).map(versDocument);
}

/**
 * URL consultable d'un document. Le bucket est privé : on signe le chemin.
 * Les anciennes lignes peuvent contenir une URL complète ou un base64 de
 * secours (voir le site) — dans ce cas on la renvoie telle quelle.
 */
export async function urlDocument(chemin: string | null): Promise<string | null> {
  if (!chemin) return null;
  if (/^(https?:|data:)/.test(chemin)) return chemin;
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(chemin, DUREE_URL_SIGNEE_S);
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}

/** La liste du profil, bornée par un délai : sans lui, le cercle de chargement pouvait tourner sans fin si le réseau ne répondait plus. */
export function chargerMesDocumentsBorne(userId: string): Promise<DocumentProfil[]> {
  return avecDelaiDocument(chargerMesDocuments(userId), DELAIS_OPERATION_MS.liste, 'liste');
}

/**
 * URL signée pour OUVRIR ou TÉLÉCHARGER un document. Contrairement à `urlDocument` (qui renvoie null sans explication), elle est bornée par un délai et
 * dit POURQUOI elle échoue : document sans fichier, fichier absent du stockage, session expirée, réseau coupé.
 */
export async function urlSigneeDocument(chemin: string | null, operation: 'ouverture' | 'telechargement'): Promise<string> {
  if (!chemin) {
    throw new ErreurDocument(operation, `${operation}-sans-fichier`, "ce document n'a pas de fichier enregistré. Supprimez-le puis ajoutez-le de nouveau.");
  }
  if (/^(https?:|data:)/.test(chemin)) return chemin;
  return avecDelaiDocument(
    (async () => {
      const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(chemin, DUREE_URL_SIGNEE_S);
      if (error || !data?.signedUrl) throw new Error(error?.message || 'Object not found');
      return data.signedUrl;
    })(),
    DELAIS_OPERATION_MS[operation],
    operation
  );
}

/** Supprime un document du profil (ligne puis fichier), borné par un délai : une erreur dit pourquoi, au lieu d'attendre sans fin. */
export function supprimerDocument(id: string): Promise<void> {
  return avecDelaiDocument(supprimerDocumentSansDelai(id), DELAIS_OPERATION_MS.suppression, 'suppression');
}

async function supprimerDocumentSansDelai(id: string): Promise<void> {
  const { data: chemin, error } = await supabase.rpc('delete_own_resume', { resume_id: id });
  if (error) throw new Error(error.message);
  if (typeof chemin === 'string' && chemin && !/^(https?:|data:)/.test(chemin)) {
    // Échec de nettoyage du fichier : la ligne est déjà supprimée, le
    // document n'apparaît plus. On ne fait pas échouer l'action pour ça.
    await supabase.storage.from(BUCKET).remove([chemin]).catch(() => {});
  }
}

/**
 * Lecture des octets d'un fichier local : directement en tableau d'octets. Pas de Blob ni de FileReader : sous Expo SDK 58, Response.blob() copie le
 * fichier dans le magasin natif de React Native puis le relit en base64 (lent, et c'était un endroit où la lecture pouvait ne jamais se terminer).
 * `signal` est annulé par le déroulé quand le délai de lecture est dépassé.
 */
async function lireOctetsLocal(uri: string, signal: AbortSignal): Promise<Uint8Array> {
  const reponse = await fetch(uri, { signal });
  if (!reponse.ok && reponse.status !== 0) throw new Error('Lecture du fichier impossible.');
  return new Uint8Array(await reponse.arrayBuffer());
}

/** Nombre maximum de documents importés par personne (choix du 21/10/2026). */
export const MAX_DOCUMENTS = 2;

export type SourceDocument = 'photo' | 'camera' | 'pdf';
export type { FichierChoisi };

/**
 * ÉTAPE 1 — le choix du fichier : « Fichiers » (PDF, Word, photos — liste de types, avec repli sur tous les types puis contrôle de l'extension par
 * nous), galerie ou appareil photo. Aucun délai : la personne prend son temps. Renvoie null si elle a simplement fermé le sélecteur. Séparée de
 * l'envoi pour que l'écran « Envoi en cours… » ne tourne JAMAIS pendant le choix.
 */
export async function choisirFichierDocument(source: SourceDocument = 'pdf'): Promise<FichierChoisi | null> {
  try {
    if (source === 'photo' || source === 'camera') {
      const permission = source === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : await permissionGalerie();
      if (!permission.granted) throw new Error(source === 'camera' ? "Autorisez l'accès à l'appareil photo pour prendre une photo." : "Autorisez l'accès à vos photos pour en choisir une.");
      const choix =
        source === 'camera'
          ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.85 })
          : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.85 });
      if (choix.canceled || !choix.assets?.length) return null;
      const photo = choix.assets[0];
      let fichier: FichierChoisi = { uri: photo.uri, name: photo.fileName, size: photo.fileSize, mimeType: photo.mimeType ?? 'image/jpeg' };
      controlerFichierChoisi(fichier);
      // Une photo de la galerie peut arriver en HEIC (le format par défaut de l'iPhone) : convertie en JPEG avant l'envoi, que le site lit.
      if (estPhotoHeic(fichier.name, fichier.mimeType)) {
        fichier = await convertirHeicEnJpeg(fichier);
        controlerFichierChoisi(fichier);
      }
      return fichier;
    }
    return await choisirDansFichiers((types) => DocumentPicker.getDocumentAsync({ type: types, copyToCacheDirectory: true, multiple: false }), { convertir: convertirHeicEnJpeg });
  } catch (e) {
    throw classerErreur(e, 'selection');
  }
}

const COLONNES_DOCUMENT = 'id, title, type, file_url, created_at, taille:content->>size';

/**
 * ÉTAPE 2 — l'envoi du fichier choisi : liste (anti-doublon), lecture, stockage, enregistrement dans le profil. Chaque étape a un délai maximum ; toute
 * erreur est une ErreurImport claire. `etat` permet de REPRENDRE à l'étape qui a échoué (fichier déjà envoyé : pas renvoyé ; ligne déjà créée : pas
 * doublée). Aucun fichier n'est jamais supprimé automatiquement.
 */
export async function importerFichierDocument(
  userId: string,
  fichier: FichierChoisi,
  etat: EtatImport = nouvelEtatImport(),
  surEtape?: (etape: EtapeImport) => void
): Promise<DocumentProfil> {
  return importerFichier<DocumentProfil>(userId, fichier, etat, {
    verifierDoublon: async (f) => {
      const doublon = documentDejaPresent({ nom: f.name ?? '', taille: f.size }, await chargerMesDocuments(userId));
      if (doublon) throw new Error(`« ${doublon.titre} » est déjà dans votre profil. Supprimez-le d'abord si vous voulez en importer une autre version.`);
    },
    lireOctets: lireOctetsLocal,
    envoyer: async (chemin, octets, contentType) => {
      const { error } = await supabase.storage.from(BUCKET).upload(chemin, octets, { contentType, upsert: true });
      if (error) throw new Error(error.message);
    },
    trouverLigne: async (chemin) => {
      const { data, error } = await supabase.from('resumes').select(COLONNES_DOCUMENT).eq('file_url', chemin).maybeSingle();
      if (error) throw new Error(error.message);
      return data ? versDocument(data as LigneResume) : null;
    },
    enregistrer: async ({ chemin, titre, taille }) => {
      const { data, error } = await supabase
        .from('resumes')
        .insert({
          user_id: userId,
          title: titre,
          // La classification automatique (CV / lettre) est faite par une route serveur côté site ; ici on enregistre le document sans
          // deviner sa nature plutôt que de lui coller une étiquette fausse.
          type: 'imported',
          file_url: chemin,
          content: { fileName: titre, uploadedAt: new Date().toISOString(), size: taille },
        })
        .select(COLONNES_DOCUMENT)
        .single();
      if (error) throw new Error(error.message);
      return versDocument(data as LigneResume);
    },
    uuid: () => Crypto.randomUUID(),
    surEtape,
  });
}

/** Choix + envoi en une seule fonction (conservée pour les appels existants). Renvoie null si la personne a fermé le sélecteur. */
export async function ajouterDocument(userId: string, source: SourceDocument = 'pdf'): Promise<DocumentProfil | null> {
  const fichier = await choisirFichierDocument(source);
  if (!fichier) return null;
  return importerFichierDocument(userId, fichier);
}

/** Refuse (en lançant une erreur claire) quand la personne a déjà importé le maximum de documents. */
export async function verifierLimiteDocuments(userId: string): Promise<void> {
  const existants = await avecDelai(chargerMesDocuments(userId), DELAIS_IMPORT_MS.liste, 'liste');
  if (existants.length >= MAX_DOCUMENTS) {
    throw new Error(`Vous pouvez importer ${MAX_DOCUMENTS} documents au maximum. Supprimez-en un dans Profil > Documents pour en ajouter un autre.`);
  }
}
