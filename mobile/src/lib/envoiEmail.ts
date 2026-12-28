import { supabase } from '@/lib/supabase';
import { SITE_URL } from '@/lib/webEcrans';
import * as DocumentPicker from 'expo-document-picker';
import type { FichierLocal } from '@/lib/candidature';
import { avecAnnulation, classerErreurDocument, DELAIS_OPERATION_MS, ErreurDocument } from '@/lib/documentsOperationsLogique';
import { choisirDansFichiers } from '@/lib/importDocumentFlux';
import { convertirHeicEnJpeg } from '@/lib/convertirPhoto';
import { ajouterFichier } from './fichierFormData';

// « Écrire un e-mail » : envoi par la route /api/envoyer-email du site, qui
// contrôle la session, plafonne à 10 envois par 24 h et envoie depuis le domaine
// de Facilité avec « Répondre à » = l'adresse de l'utilisateur.
export const MAX_PIECES = 3;

/** Choisit sur l'appareil un fichier à joindre : PDF, Word ou image. */
export async function choisirPieceJointe(): Promise<FichierLocal | null> {
  try {
    const f = await choisirDansFichiers((types) => DocumentPicker.getDocumentAsync({ type: types, copyToCacheDirectory: true, multiple: false }), {
      types: [
        'application/pdf',
        'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'image/jpeg',
        'image/png',
      ],
      extensions: ['pdf', 'doc', 'docx', 'jpg', 'jpeg', 'png'],
      libelle: 'PDF, Word ou photo JPEG/PNG',
      convertir: convertirHeicEnJpeg,
    });
    if (!f) return null;
    return { uri: f.uri, nom: f.name || 'document', type: f.mimeType || 'application/octet-stream' };
  } catch (e) {
    throw classerErreurDocument(e, 'piece-jointe');
  }
}

export async function envoyerEmail(champs: { to: string; subject: string; message: string; pieces: FichierLocal[]; resumeIds?: string[] }): Promise<void> {
  const { data } = await supabase.auth.getSession();
  const jeton = data.session?.access_token;
  if (!jeton) throw new Error('Votre session a expiré. Veuillez vous reconnecter.');

  const formData = new FormData();
  formData.append('to', champs.to.trim());
  formData.append('subject', champs.subject.trim());
  formData.append('message', champs.message.trim());
  // « Joindre : Mon CV · Lettre » : seuls les identifiants partent ; le serveur relit lui-même les documents de l'utilisateur.
  (champs.resumeIds ?? []).forEach((id) => formData.append('resume_ids', id));
  for (const f of champs.pieces) {
    await avecAnnulation(DELAIS_OPERATION_MS['piece-jointe'], 'piece-jointe', (signal) => ajouterFichier(formData, 'pieces', f, signal));
  }

  // Délai maximum de 2 minutes : sans lui, « Envoyer » pouvait tourner sans fin si le réseau coupait en route.
  await avecAnnulation(DELAIS_OPERATION_MS.candidature, 'candidature', async (signal) => {
    const reponse = await fetch(`${SITE_URL}/api/envoyer-email`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${jeton}` },
      body: formData,
      signal,
    });
    const resultat = await reponse.json().catch(() => ({}));
    if (!reponse.ok || !resultat?.success) {
      const raison = typeof resultat?.error === 'string' ? resultat.error : "L'e-mail n'a pas pu être envoyé.";
      // Le message du serveur est déjà en français : on le garde, avec le code HTTP comme cause.
      throw new ErreurDocument('candidature', 'email-serveur', raison, `HTTP ${reponse.status}`);
    }
  }).catch((e: unknown) => {
    // « La candidature n'a pas pu être envoyée » ne convient pas à un e-mail : on garde la raison et le code, avec la bonne phrase d'ouverture.
    const err = classerErreurDocument(e, 'candidature');
    throw new Error(err.code === 'candidature-delai' ? "L'e-mail n'a pas pu être envoyé : l'envoi a pris trop de temps. Vérifiez votre connexion internet puis réessayez.\n\n(Code : email-delai)" : `L'e-mail n'a pas pu être envoyé : ${err.raison.replace(/\.?\s*$/, '')}.\n\n(Code : ${err.code}${err.detail ? ` · cause : ${err.detail}` : ''})`);
  });
}
