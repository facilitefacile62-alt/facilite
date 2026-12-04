import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import { Platform } from 'react-native';

import { supabase } from './supabase';

// « Se connecter avec Apple » (obligatoire sur iPhone dès qu'on propose Google). Flux natif : l'iPhone remet un jeton d'identité signé par Apple, qu'on
// donne à Supabase (signInWithIdToken). Un « nonce » aléatoire protège contre le rejeu : Apple reçoit son empreinte (SHA-256), Supabase reçoit le nonce brut.

/** Vrai seulement sur un iPhone ou un iPad où la connexion Apple est possible. */
export async function connexionAppleDisponible(): Promise<boolean> {
  if (Platform.OS !== 'ios') return false;
  try {
    return await AppleAuthentication.isAvailableAsync();
  } catch {
    return false;
  }
}

/** Retourne false si l'utilisateur a fermé la fenêtre d'Apple (pas une erreur), true quand la session est ouverte. */
export async function seConnecterAvecApple(): Promise<boolean> {
  const nonceBrut = Crypto.randomUUID();
  const nonceHache = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, nonceBrut);

  let identifiant: AppleAuthentication.AppleAuthenticationCredential;
  try {
    identifiant = await AppleAuthentication.signInAsync({
      requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL],
      nonce: nonceHache,
    });
  } catch (e) {
    if ((e as { code?: string })?.code === 'ERR_REQUEST_CANCELED') return false;
    throw e;
  }
  if (!identifiant.identityToken) throw new Error('Réponse Apple incomplète.');

  const { error } = await supabase.auth.signInWithIdToken({ provider: 'apple', token: identifiant.identityToken, nonce: nonceBrut });
  if (error) throw error;

  // Apple ne donne le nom qu'à la toute première connexion : on le garde pour préremplir « nom et prénom », sans jamais bloquer la connexion.
  const { givenName, familyName } = identifiant.fullName ?? {};
  if (givenName || familyName) {
    try {
      const complet = [givenName, familyName].filter(Boolean).join(' ');
      await supabase.auth.updateUser({ data: { full_name: complet, given_name: givenName ?? undefined, family_name: familyName ?? undefined } });
    } catch {
      // le nom se saisira à l'écran suivant
    }
  }
  return true;
}
