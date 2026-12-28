// Déroulé d'un import de document (28/12/2026) : choix du fichier, puis liste → lecture → envoi → enregistrement.
// Fichier PUR (aucun import React Native) : tout ce qui touche le téléphone ou Supabase est passé en paramètre, donc testable avec des doublures,
// sans compte réel ni écriture en production.
//
// Garanties :
//  - chaque étape a un délai maximum (DELAIS_IMPORT_MS) : jamais d'attente sans fin ;
//  - un échec à n'importe quelle étape lève une ErreurImport claire (étape, code, cause courte) ;
//  - la reprise (« Réessayer ») repart de l'étape qui a échoué : un fichier déjà envoyé n'est pas renvoyé, une ligne déjà créée n'est pas doublée ;
//  - AUCUNE suppression de fichier, jamais (il n'existe d'ailleurs aucune fonction de suppression dans les dépendances).

import {
  avecDelai,
  cheminStockage,
  classerErreur,
  DELAIS_IMPORT_MS,
  ErreurImport,
  estPhotoHeic,
  TYPES_SELECTEUR_DOCUMENT,
  verifierTypeFichier,
  type EtapeImport,
  type EtatImport,
} from './importDocumentLogique';

export type FichierChoisi = { uri: string; name?: string | null; size?: number | null; mimeType?: string | null };

export const TAILLE_MAX_O = 10 * 1024 * 1024; // 10 Mo, comme le site

/** Ce que renvoie le sélecteur de fichiers (même forme qu'expo-document-picker). */
export type ResultatSelecteur = { canceled: boolean; assets?: FichierChoisi[] | null };

/** Contrôles communs à tout fichier choisi (document, photo ou appareil photo) : taille, puis type (PDF, Word, photo). */
export function controlerFichierChoisi(fichier: FichierChoisi): void {
  if (typeof fichier.size === 'number' && fichier.size > TAILLE_MAX_O) {
    throw new ErreurImport('selection', 'selection-taille', 'fichier trop lourd : 10 Mo maximum');
  }
  verifierTypeFichier(fichier.name, fichier.mimeType);
}

/**
 * Choix d'un fichier dans « Fichiers ». Liste de types d'abord ; si iOS la refuse (erreur du sélecteur), nouvel essai avec « tous les types » et
 * contrôle de l'extension par nous. Renvoie null si la personne a fermé le sélecteur. Aucun délai : elle prend son temps.
 */
export async function choisirDansFichiers(
  ouvrir: (types: string[] | string) => Promise<ResultatSelecteur>,
  options: {
    types?: string[];
    extensions?: string[];
    libelle?: string;
    /** Convertit une photo HEIC/HEIF en JPEG (fournie par l'application : expo-image-manipulator). Sans elle, le fichier est rendu tel quel. */
    convertir?: (fichier: FichierChoisi) => Promise<FichierChoisi>;
  } = {}
): Promise<FichierChoisi | null> {
  let resultat: ResultatSelecteur;
  try {
    resultat = await ouvrir(options.types ?? TYPES_SELECTEUR_DOCUMENT);
  } catch {
    resultat = await ouvrir('*/*');
  }
  if (resultat.canceled || !resultat.assets?.length) return null;
  let fichier = resultat.assets[0];
  controlerFichierChoisi(fichier);
  // Photo d'iPhone au format HEIC : convertie en JPEG tout de suite, donc acceptée partout où le JPEG l'est (et lue par le site, qui ne connaît pas le HEIC).
  if (options.convertir && estPhotoHeic(fichier.name, fichier.mimeType)) {
    fichier = await options.convertir(fichier);
    controlerFichierChoisi(fichier);
  }
  // Usage plus strict que « PDF, Word ou photo » (ex. candidature : PDF ou Word) : l'extension est contrôlée par nous, même après le repli sur « tous les types ».
  if (options.extensions) {
    const { extension } = verifierTypeFichier(fichier.name, fichier.mimeType);
    if (!options.extensions.includes(extension)) {
      throw new ErreurImport('selection', 'selection-type', `ce type de fichier n'est pas accepté ici (${options.libelle ?? options.extensions.join(', ')}).`, `extension .${extension}`);
    }
  }
  return fichier;
}

export type DepsImport<Doc> = {
  /** Lève une erreur (message métier en français) si le même fichier est déjà dans le profil. */
  verifierDoublon: (fichier: FichierChoisi) => Promise<void>;
  /** Lit les octets du fichier local. `signal` est annulé quand le délai de lecture est dépassé. */
  lireOctets: (uri: string, signal: AbortSignal) => Promise<Uint8Array>;
  /** Envoie au stockage (clé déjà propre). Lève une erreur si le stockage refuse. */
  envoyer: (chemin: string, octets: Uint8Array, contentType: string) => Promise<void>;
  /** Ligne déjà créée pour cette clé (reprise après un délai dépassé), ou null. */
  trouverLigne: (chemin: string) => Promise<Doc | null>;
  enregistrer: (p: { chemin: string; titre: string; taille: number | null }) => Promise<Doc>;
  /** Un UUID neuf (expo-crypto sur le téléphone). */
  uuid: () => string;
  /** Prévenu à chaque changement d'étape (pour l'affichage). */
  surEtape?: (etape: EtapeImport) => void;
  /** Délais de remplacement (tests). */
  delais?: Partial<typeof DELAIS_IMPORT_MS>;
};

export async function importerFichier<Doc>(userId: string, fichier: FichierChoisi, etat: EtatImport, deps: DepsImport<Doc>): Promise<Doc> {
  let etape: EtapeImport = 'liste';
  const delais = { ...DELAIS_IMPORT_MS, ...deps.delais };
  const passerA = (e: Exclude<EtapeImport, 'selection'>) => {
    etape = e;
    deps.surEtape?.(e);
  };
  try {
    // Filet de sécurité : un HEIC non converti ne part JAMAIS au stockage (le site ne sait pas le lire).
    if (estPhotoHeic(fichier.name, fichier.mimeType)) {
      throw new ErreurImport('selection', 'selection-heic', "cette photo est au format HEIC, que le site ne lit pas. Choisissez-la de nouveau : elle sera convertie en JPEG.", 'heic non converti');
    }
    const { extension, contentType } = verifierTypeFichier(fichier.name, fichier.mimeType);

    passerA('liste');
    if (fichier.name) await avecDelai(deps.verifierDoublon(fichier), delais.liste, 'liste');

    // La clé est choisie UNE fois par import : une reprise réutilise la même (pas de deuxième fichier).
    if (!etat.chemin) etat.chemin = cheminStockage(userId, deps.uuid(), extension);

    if (!etat.envoye) {
      passerA('lecture');
      const annulation = new AbortController();
      let octets: Uint8Array;
      try {
        octets = await avecDelai(deps.lireOctets(fichier.uri, annulation.signal), delais.lecture, 'lecture');
      } catch (e) {
        annulation.abort();
        throw e;
      }
      if (octets.length === 0) throw new ErreurImport('lecture', 'lecture-vide', 'le fichier est vide. Choisissez-le de nouveau.');
      if (octets.length > TAILLE_MAX_O) throw new ErreurImport('lecture', 'lecture-taille', 'fichier trop lourd : 10 Mo maximum');

      passerA('envoi');
      await avecDelai(deps.envoyer(etat.chemin, octets, contentType), delais.envoi, 'envoi');
      etat.envoye = true;
    }

    passerA('enregistrement');
    const existante = await avecDelai(deps.trouverLigne(etat.chemin), delais.enregistrement, 'enregistrement');
    if (existante) return existante;
    return await avecDelai(
      deps.enregistrer({ chemin: etat.chemin, titre: fichier.name || 'document', taille: typeof fichier.size === 'number' ? fichier.size : null }),
      delais.enregistrement,
      'enregistrement'
    );
  } catch (e) {
    throw classerErreur(e, etape);
  }
}
