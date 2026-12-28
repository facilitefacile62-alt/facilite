import * as ImageManipulator from 'expo-image-manipulator';
import { avecDelai, ErreurImport, nomEnJpeg } from './importDocumentLogique';
import type { FichierChoisi } from './importDocumentFlux';

/**
 * Convertit une photo HEIC / HEIF (format par défaut de l'iPhone) en JPEG, sur le téléphone, AVANT tout envoi : le site, son stockage et ses analyses ne lisent pas
 * le HEIC. Renvoie un nouveau fichier local (nom en .jpg, type image/jpeg) ; l'original n'est ni modifié ni supprimé. Même bibliothèque que la photo de profil
 * (aucun nouveau module natif, donc aucun build supplémentaire pour elle). Échec ou délai dépassé : ErreurImport claire, jamais d'envoi du HEIC tel quel.
 */
const DELAI_CONVERSION_MS = 30_000;

export async function convertirHeicEnJpeg(fichier: FichierChoisi): Promise<FichierChoisi> {
  try {
    const resultat = await avecDelai(
      ImageManipulator.manipulateAsync(fichier.uri, [], { compress: 0.85, format: ImageManipulator.SaveFormat.JPEG }),
      DELAI_CONVERSION_MS,
      'selection'
    );
    return { uri: resultat.uri, name: nomEnJpeg(fichier.name), size: null, mimeType: 'image/jpeg' };
  } catch (e) {
    if (e instanceof ErreurImport) throw e;
    throw new ErreurImport(
      'selection',
      'selection-heic',
      "cette photo (format HEIC) n'a pas pu être convertie en JPEG. Choisissez-la depuis votre galerie photo, ou prenez-la avec l'appareil photo.",
      e instanceof Error ? e.message.slice(0, 80) : ''
    );
  }
}
