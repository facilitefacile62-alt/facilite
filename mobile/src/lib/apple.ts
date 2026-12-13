import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import { Platform } from 'react-native';

import { supabase } from './supabase';
import { SITE_URL } from './webEcrans';

// « Se connecter avec Apple » (obligatoire sur iPhone dès qu'on propose Google). Flux natif : l'iPhone remet un jeton d'identité signé par Apple, qu'on
// donne à Supabase (signInWithIdToken pour se connecter, linkIdentity pour rattacher Apple à un compte déjà ouvert). Un « nonce » aléatoire protège contre
// le rejeu : Apple reçoit son empreinte (SHA-256), Supabase reçoit le nonce brut.

/** Vrai seulement sur un iPhone ou un iPad où la connexion Apple est possible. */
export async function connexionAppleDisponible(): Promise<boolean> {
  if (Platform.OS !== 'ios') return false;
  try {
    return await AppleAuthentication.isAvailableAsync();
  } catch {
    return false;
  }
}

type IdentifiantApple = { jeton: string; code: string | null; nonce: string; prenom: string | null; nomFamille: string | null };

/** Ouvre la fenêtre d'Apple. Retourne null si la personne l'a fermée (pas une erreur). */
async function demanderIdentifiantApple(): Promise<IdentifiantApple | null> {
  const nonceBrut = Crypto.randomUUID();
  const nonceHache = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, nonceBrut);

  let identifiant: AppleAuthentication.AppleAuthenticationCredential;
  try {
    identifiant = await AppleAuthentication.signInAsync({
      requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL],
      nonce: nonceHache,
    });
  } catch (e) {
    if ((e as { code?: string })?.code === 'ERR_REQUEST_CANCELED') return null;
    throw e;
  }
  if (!identifiant.identityToken) throw new Error('Réponse Apple incomplète.');
  return { jeton: identifiant.identityToken, code: identifiant.authorizationCode, nonce: nonceBrut, prenom: identifiant.fullName?.givenName ?? null, nomFamille: identifiant.fullName?.familyName ?? null };
}

/**
 * Apple ne donne le nom qu'à la toute première connexion à l'application : on le garde pour préremplir « nom et prénom ». On n'écrase jamais un nom que la
 * personne a déjà saisi, et un échec ici ne bloque jamais la connexion.
 */
async function memoriserNomApple(identifiant: IdentifiantApple, nomExistant: unknown): Promise<void> {
  const { prenom, nomFamille } = identifiant;
  if (!prenom && !nomFamille) return;
  if (typeof nomExistant === 'string' && nomExistant.trim()) return;
  try {
    const complet = [prenom, nomFamille].filter(Boolean).join(' ');
    await supabase.auth.updateUser({ data: { full_name: complet, given_name: prenom ?? undefined, family_name: nomFamille ?? undefined } });
  } catch {
    // le nom se saisira à l'écran suivant
  }
}

/**
 * Apple demande que la suppression d'un compte retire aussi « Se connecter avec Apple ». Le site a besoin pour cela du code remis à la connexion (valable
 * 5 minutes). Envoi sans attendre : un échec ne bloque jamais la connexion.
 */
function confierCodeApple(code: string | null): void {
  if (!code) return;
  supabase.auth
    .getSession()
    .then(({ data }) => {
      const acces = data.session?.access_token;
      if (!acces) return;
      const entetes = { 'Content-Type': 'application/json', Authorization: `Bearer ${acces}` };
      return fetch(`${SITE_URL}/api/compte/apple`, { method: 'POST', headers: entetes, body: JSON.stringify({ code }) });
    })
    .catch(() => {});
}

/** Retourne false si l'utilisateur a fermé la fenêtre d'Apple (pas une erreur), true quand la session est ouverte. */
export async function seConnecterAvecApple(): Promise<boolean> {
  const identifiant = await demanderIdentifiantApple();
  if (!identifiant) return false;

  const { data, error } = await supabase.auth.signInWithIdToken({ provider: 'apple', token: identifiant.jeton, nonce: identifiant.nonce });
  if (error) throw error;

  confierCodeApple(identifiant.code);
  await memoriserNomApple(identifiant, data?.user?.user_metadata?.full_name);
  return true;
}

/**
 * Rattache Apple au compte DÉJÀ connecté (par exemple une personne inscrite avec son seul numéro de téléphone qui confirme son compte) : même compte, mêmes
 * données, aucun second compte. Retourne false si la fenêtre d'Apple a été fermée. Le « rattachement manuel » doit être activé chez Supabase.
 */
export async function lierCompteApple(): Promise<boolean> {
  const identifiant = await demanderIdentifiantApple();
  if (!identifiant) return false;

  const { data, error } = await supabase.auth.linkIdentity({ provider: 'apple', token: identifiant.jeton, nonce: identifiant.nonce });
  if (error) throw error;

  await memoriserNomApple(identifiant, data?.user?.user_metadata?.full_name);
  await supabase.auth.refreshSession().catch(() => {});
  confierCodeApple(identifiant.code);
  return true;
}
