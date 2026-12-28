import { mapperChampsExtraits, type DonneesExtraites } from '@/lib/scanLogique';

// Les types et la lecture des champs extraits (réutilisés pour les CV déjà enregistrés sur Facilité) vivent dans scanLogique.ts.
export type { DonneesExtraites, ExperienceExtraite, FormationExtraite, LangueExtraite } from '@/lib/scanLogique';
import { supabase } from '@/lib/supabase';
import { ajouterFichier } from './fichierFormData';
import { avecAnnulation, classerErreurDocument, DELAIS_OPERATION_MS } from './documentsOperationsLogique';

// Client mobile pour les deux endpoints réels déjà utilisés par
// src/app/profil/page.js (handleImportAndParseCv) côté web — aucune route
// API n'est créée ici, seulement appelée depuis l'app native. Même ordre
// de priorité que le web : on vérifie TOUJOURS d'abord si le document est
// une pièce d'identité (CNI/passeport, endpoint 100% éphémère, rien
// stocké) avant de tenter l'extraction CV générique — une pièce
// d'identité ne doit jamais atteindre /api/parse-document.
//
// Volontairement permissif sur le type de fichier envoyé (photo OU PDF/
// Word) : c'est le serveur (Gemini) qui décide de la nature du document,
// pas un filtre client — cohérent avec le choix produit déjà fait pour ce
// bouton côté web (aucune restriction de type avant l'appel), important
// pour des utilisateurs qui ne savent pas toujours lire les instructions
// de format.
const SITE_URL = 'https://ffacilite.com';

export type ResultatScanIdentite = {
  isIdentityDocument: boolean;
  nom?: string;
  prenom?: string;
  quartier?: string;
  error?: string;
};

async function enteteAuth(): Promise<Record<string, string> | undefined> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : undefined;
}

/**
 * Envoie le fichier à la route du site, avec un délai maximum de 90 s : à l'échéance, la lecture du fichier (iCloud non téléchargé) et la requête sont
 * ANNULÉES et une phrase claire est renvoyée au lieu d'un cercle qui tourne sans fin. Le fetch d'Expo SDK 57 refuse la forme { uri, name, type } : Blob.
 */
async function envoyerPourAnalyse(chemin: string, uri: string, nomFichier: string, type: string): Promise<{ ok: boolean; resultat: any }> {
  return avecAnnulation(DELAIS_OPERATION_MS.analyse, 'analyse', async (signal) => {
    const headers = await enteteAuth();
    const formData = new FormData();
    await ajouterFichier(formData, 'file', { uri, nom: nomFichier, type }, signal);
    const reponse = await fetch(`${SITE_URL}${chemin}`, { method: 'POST', headers, body: formData, signal });
    const resultat = await reponse.json().catch(() => ({}));
    return { ok: reponse.ok, resultat };
  });
}

export async function scannerPieceIdentite(
  uri: string,
  nomFichier: string,
  type: string
): Promise<ResultatScanIdentite> {
  try {
    const { ok, resultat } = await envoyerPourAnalyse('/api/profil/scan-identity-document', uri, nomFichier, type);
    if (!ok) return { isIdentityDocument: false, error: resultat?.error || "Erreur lors de l'analyse du document." };
    return resultat;
  } catch (e) {
    return { isIdentityDocument: false, error: classerErreurDocument(e, 'analyse').message };
  }
}

export async function analyserDocument(
  uri: string,
  nomFichier: string,
  type: string
): Promise<{ ok: true; donnees: DonneesExtraites } | { ok: false; erreur: string }> {
  try {
    const { ok, resultat } = await envoyerPourAnalyse('/api/parse-document', uri, nomFichier, type);
    if (!ok || resultat?.success === false) {
      return {
        ok: false,
        erreur: resultat?.error || "L'analyse du document a échoué. Réessayez ou saisissez vos informations manuellement.",
      };
    }
    const fields = (resultat.fields || resultat.data || {}) as Record<string, unknown>;
    return { ok: true, donnees: { ...mapperChampsExtraits(fields), degrade: Boolean(resultat.degraded) } };
  } catch (e) {
    return { ok: false, erreur: classerErreurDocument(e, 'analyse').message };
  }
}
