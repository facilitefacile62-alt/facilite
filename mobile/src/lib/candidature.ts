import * as DocumentPicker from 'expo-document-picker';

import { avecAnnulation, classerErreurDocument, DELAIS_OPERATION_MS, erreurServeurCandidature } from '@/lib/documentsOperationsLogique';
import { versionBoutique } from '@/lib/featureFlagsLogique';
import { choisirDansFichiers } from '@/lib/importDocumentFlux';
import { supabase } from '@/lib/supabase';
import { SITE_URL } from '@/lib/webEcrans';
import { ajouterFichier } from './fichierFormData';

// Candidature rapide (maquettes 08 « Candidature Rapide » et 09
// « Candidature Envoyée »). Port natif de src/components/ApplyModal.jsx :
// aucune route n'est créée, on appelle la même `/api/postuler` que le site,
// avec le jeton de session en Bearer et le même FormData. C'est la route qui
// fait le travail — envoi de l'e-mail au recruteur, copie dans la
// messagerie, enregistrement de la candidature, règles métier.
//
// Règle métier relayée par la route ET vérifiée ici avant d'ouvrir le
// formulaire : un e-mail CONFIRMÉ est obligatoire pour candidater. Un compte
// créé par téléphone n'en a pas.

export type CvEnregistre = {
  id: string;
  titre: string;
  creeLe: string;
};

export type ContexteCandidature = {
  nomComplet: string;
  email: string;
  emailConfirme: boolean;
  cvs: CvEnregistre[];
};

export type OffrePourCandidature = {
  id: string;
  titre: string;
  entreprise: string;
  contactEmail?: string;
};

/** « 29/08/2026 » sous chaque CV de la liste. */
export function dateCourte(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

export async function chargerContexteCandidature(userId: string): Promise<ContexteCandidature> {
  const { data: sessionData } = await supabase.auth.getSession();
  const user = sessionData.session?.user;

  const { data: profil } = await supabase.from('profiles').select('full_name').eq('id', userId).maybeSingle();

  // Seuls les CV qui ont un vrai fichier (comme le site), le CV épinglé
  // d'abord, puis les plus récents.
  const { data: lignes } = await supabase
    .from('resumes')
    .select('id, title, created_at')
    .eq('user_id', userId)
    .not('file_url', 'is', null)
    .order('is_pinned', { ascending: false })
    .order('created_at', { ascending: false });

  const meta = user?.user_metadata as { full_name?: string } | undefined;
  return {
    nomComplet: profil?.full_name || meta?.full_name || (user?.email ? user.email.split('@')[0] : ''),
    email: user?.email ?? '',
    emailConfirme: Boolean(user?.email_confirmed_at),
    cvs: (lignes ?? []).map((l) => ({ id: l.id as string, titre: (l.title as string) || 'CV', creeLe: l.created_at as string })),
  };
}

/** Candidature déjà envoyée sur CETTE offre : évite de remplir le formulaire pour rien. */
export async function dejaPostule(userId: string, offreId: string): Promise<boolean> {
  const { count } = await supabase
    .from('candidatures')
    .select('id', { count: 'exact', head: true })
    .eq('job_offer_id', offreId)
    .eq('user_id', userId);
  return (count ?? 0) > 0;
}

export type FichierLocal = { uri: string; nom: string; type: string };

/** Sélecteur de fichier PDF / Word. Renvoie null si l'utilisateur ferme sans choisir. Même durcissement que l'import du profil (liste de types puis repli « tous types »,
 *  extension et taille contrôlées par l'application) ; les erreurs sont des ErreurDocument qui disent POURQUOI. */
export async function choisirFichierCv(): Promise<FichierLocal | null> {
  try {
    const f = await choisirDansFichiers(
      (types) => DocumentPicker.getDocumentAsync({ type: types, copyToCacheDirectory: true, multiple: false }),
      {
        types: [
          'application/pdf',
          'application/msword',
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        ],
        extensions: ['pdf', 'doc', 'docx'],
        libelle: 'PDF ou Word',
      }
    );
    if (!f) return null;
    return { uri: f.uri, nom: f.name || 'cv.pdf', type: f.mimeType || 'application/pdf' };
  } catch (e) {
    throw classerErreurDocument(e, 'piece-jointe');
  }
}

export async function envoyerCandidature(champs: {
  offre: OffrePourCandidature;
  nomComplet: string;
  email: string;
  emailRecruteur: string;
  objet: string;
  message: string;
  cvExistantsIds: string[];
  nouveauxFichiers: FichierLocal[];
}): Promise<void> {
  const { data } = await supabase.auth.getSession();
  const jeton = data.session?.access_token;
  if (!jeton) throw new Error('Votre session a expiré. Veuillez vous reconnecter.');

  const formData = new FormData();
  formData.append('jobId', champs.offre.id);
  formData.append('jobTitle', champs.offre.titre);
  formData.append('subject', champs.objet.trim());
  formData.append('company', champs.offre.entreprise);
  formData.append('fullName', champs.nomComplet.trim());
  formData.append('email', champs.email.trim());
  formData.append('coverLetter', champs.message.trim());
  if (champs.emailRecruteur.trim()) formData.append('recruiterEmail', champs.emailRecruteur.trim());

  // Version des boutiques : le site ne doit envoyer le CV à aucune IA.
  if (versionBoutique()) formData.append('sans_ia', '1');

  champs.cvExistantsIds.forEach((id) => formData.append('existingCvIds', id));
  // Les fichiers partent en Blob : le fetch d'Expo SDK 57 refuse la forme { uri, name, type }. Chaque lecture a son délai (45 s) et est ANNULÉE à l'échéance :
  // un fichier iCloud non téléchargé ne fait plus tourner le bouton « Envoyer » sans fin.
  for (const f of champs.nouveauxFichiers) {
    await avecAnnulation(DELAIS_OPERATION_MS['piece-jointe'], 'piece-jointe', (signal) => ajouterFichier(formData, 'cvFiles', f, signal));
  }
  // Compatibilité avec les anciens champs au singulier lus par la route.
  if (champs.cvExistantsIds.length > 0) formData.append('existingCvId', champs.cvExistantsIds[0]);
  if (champs.nouveauxFichiers.length > 0) {
    await avecAnnulation(DELAIS_OPERATION_MS['piece-jointe'], 'piece-jointe', (signal) => ajouterFichier(formData, 'cvFile', champs.nouveauxFichiers[0], signal));
  }

  // L'envoi a un délai maximum de 2 minutes ; au-delà, un message clair (« regardez si votre candidature n'est pas déjà partie ») et non plus un bouton qui tourne.
  await avecAnnulation(DELAIS_OPERATION_MS.candidature, 'candidature', async (signal) => {
    const reponse = await fetch(`${SITE_URL}/api/postuler`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${jeton}` },
      body: formData,
      signal,
    });
    const resultat = await reponse.json().catch(() => ({}));
    if (!reponse.ok || !resultat?.success) throw erreurServeurCandidature(reponse.status, resultat);
  });
}
