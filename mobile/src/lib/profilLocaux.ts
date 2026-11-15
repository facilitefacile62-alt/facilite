import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

import { permissionGalerie } from '@/lib/galerie';
import { supabase } from '@/lib/supabase';
import {
  chiffresBoutique,
  chiffresVisiteur,
  cheminImageVisiteur,
  dimensionsReduites,
  reglagesImage,
  type ChiffreProfil,
  type TypeImageProfil,
} from '@/lib/profilLocauxLogique';

// Profil Locaux (mise en page façon TikTok) : choix et envoi des images, chiffres du profil.
// Visiteur : une seule couverture et une seule photo par compte, dans ses dossiers des buckets privés « covers » et « avatars » (même nom à chaque fois, remplacé), chemin gardé
// dans profiles.locaux_cover_url / locaux_avatar_url par la fonction definir_image_profil_locaux (migration 20261115100000, à appliquer). Boutique : logo et couverture de la boutique
// (voir vendeur.ts), l'ancienne image est supprimée du bucket quand une nouvelle la remplace.

export type SourceImage = 'galerie' | 'camera';

/** Image choisie dans la galerie (sélecteur système) ou prise avec l'appareil photo, recadrée au format voulu (3:1 pour la couverture, carré pour la photo). null : annulé. */
export async function choisirImageProfil(type: TypeImageProfil, source: SourceImage): Promise<ImagePicker.ImagePickerAsset | null> {
  const { aspect } = reglagesImage(type);
  if (source === 'camera') {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) throw new Error('Facilité a besoin de l’appareil photo pour prendre cette photo.');
    const prise = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1, allowsEditing: true, aspect });
    return prise.canceled ? null : prise.assets[0];
  }
  await permissionGalerie();
  const choix = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1, allowsEditing: true, aspect });
  return choix.canceled ? null : choix.assets[0];
}

/** Réduit l'image (couverture 1 200 px de large au plus, photo 400 px) et la renvoie en JPEG, en octets (un Blob local arrive typé « text/plain » sur Android et le bucket le refuse). */
export async function compresserImageProfil(image: { uri: string; width: number; height: number }, type: TypeImageProfil): Promise<Uint8Array> {
  const { largeur } = reglagesImage(type);
  const taille = dimensionsReduites(image.width, image.height, largeur);
  const reduite = await ImageManipulator.manipulateAsync(image.uri, [{ resize: taille }], {
    compress: type === 'couverture' ? 0.75 : 0.8,
    format: ImageManipulator.SaveFormat.JPEG,
    base64: true,
  });
  return Uint8Array.from(atob(reduite.base64 ?? ''), (c) => c.charCodeAt(0));
}

const BUCKET_VISITEUR: Record<TypeImageProfil, string> = { couverture: 'covers', photo: 'avatars' };

/** Visiteur : envoie l'image (remplace la précédente, même chemin) puis enregistre le chemin sur le profil. */
export async function enregistrerImageVisiteur(userId: string, type: TypeImageProfil, octets: Uint8Array): Promise<string> {
  const chemin = cheminImageVisiteur(userId, type);
  const { error } = await supabase.storage.from(BUCKET_VISITEUR[type]).upload(chemin, octets, { contentType: 'image/jpeg', upsert: true });
  if (error) throw new Error(`Envoi de l’image impossible : ${error.message}`);
  const { error: erreurProfil } = await supabase.rpc('definir_image_profil_locaux', { p_type: type === 'couverture' ? 'cover' : 'avatar', p_chemin: chemin });
  if (erreurProfil) throw new Error(`Enregistrement impossible : ${erreurProfil.message}`);
  return chemin;
}

/** Visiteur : retire l'image (le profil retrouve la couverture par défaut / l'avatar actuel) et supprime le fichier. */
export async function retirerImageVisiteur(userId: string, type: TypeImageProfil): Promise<void> {
  const { error } = await supabase.rpc('definir_image_profil_locaux', { p_type: type === 'couverture' ? 'cover' : 'avatar', p_chemin: null });
  if (error) throw new Error(`Retrait impossible : ${error.message}`);
  await supabase.storage.from(BUCKET_VISITEUR[type]).remove([cheminImageVisiteur(userId, type)]).catch(() => undefined);
}

/** Chiffres du profil d'un visiteur : ses favoris et ses commandes (null = illisible, la ligne n'est alors pas affichée). */
export async function chargerChiffresVisiteur(userId: string): Promise<ChiffreProfil[]> {
  const [favoris, commandes] = await Promise.all([
    supabase.from('marketplace_favoris').select('product_id', { count: 'exact', head: true }).eq('user_id', userId),
    supabase.from('marketplace_commandes').select('id', { count: 'exact', head: true }).eq('acheteur_id', userId),
  ]);
  return chiffresVisiteur(favoris.error ? null : favoris.count ?? 0, commandes.error ? null : commandes.count ?? 0);
}

/** Chiffres d'une boutique : ses articles actifs et ses commandes livrées. */
export async function chargerChiffresBoutique(idsBoutiques: string[]): Promise<ChiffreProfil[]> {
  if (idsBoutiques.length === 0) return [];
  const [articles, ventes] = await Promise.all([
    supabase.from('marketplace_items').select('id', { count: 'exact', head: true }).in('store_id', idsBoutiques).eq('actif', true),
    supabase.from('marketplace_commandes').select('id', { count: 'exact', head: true }).in('store_id', idsBoutiques).eq('statut', 'livree'),
  ]);
  return chiffresBoutique(articles.error ? null : articles.count ?? 0, ventes.error ? null : ventes.count ?? 0);
}
