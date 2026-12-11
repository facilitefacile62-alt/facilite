// Envoi fiable de l'e-mail au recruteur — décision du 11/12/2026 (bug « emailDelivered:false » : le candidat voyait « succès » alors que Resend avait refusé).
//
// Règle : si l'e-mail au recruteur n'est pas parti, le candidat ne voit JAMAIS « succès ». La candidature reste enregistrée (« Mes candidatures »), l'envoi est
// retenté automatiquement (tâche planifiée /api/cron/relance-envois-candidature), le candidat voit « Candidature enregistrée, envoi au recruteur en cours », et
// l'administrateur est prévenu si l'envoi échoue définitivement.
//
// États de candidatures.envoi_recruteur :
//   non_suivi       candidature antérieure à ce suivi, ou créée sans e-mail (finalisation d'une candidature en attente d'e-mail confirmé) ;
//   en_attente      enregistrée, premier envoi en cours (une ligne qui y reste plus de 20 minutes = fonction interrompue : reprise comme « a_reessayer ») ;
//   envoye          Resend a accepté l'e-mail ;
//   a_reessayer     échec passager (quota, limite de débit, panne) : la tâche planifiée recommence ;
//   echec_definitif échec définitif (adresse refusée, pièces introuvables) ou MAX_TENTATIVES atteint : le candidat et l'administrateur sont prévenus.

export const MAX_TENTATIVES = 4;
export const ATTENTE_PREMIER_ENVOI_MS = 20 * 60 * 1000;
const PAUSE_REPRISE_IMMEDIATE_MS = 1200;

// Noms d'erreurs de Resend qui ne se règlent pas en réessayant : on le dit tout de suite au lieu d'attendre MAX_TENTATIVES.
const ERREURS_DEFINITIVES = new Set([
  "validation_error",
  "invalid_to_address",
  "invalid_from_address",
  "invalid_attachment",
  "invalid_parameter",
  "missing_required_field",
]);

// Quota atteint : réessayer sur-le-champ ne sert à rien (le quota du jour se renouvelle à minuit UTC), on laisse la tâche planifiée du lendemain matin.
const ERREURS_QUOTA = new Set(["daily_quota_exceeded", "monthly_quota_exceeded"]);

/** { definitive, quota, code } — `code` est une étiquette courte, sans texte brut du fournisseur (elle est lisible par le candidat). */
export function classerErreurEnvoi(erreur) {
  if (!erreur) return { definitive: false, quota: false, code: "inconnue" };
  const nom = String(erreur.name || "").toLowerCase();
  const statut = Number(erreur.statusCode ?? erreur.status);
  if (ERREURS_QUOTA.has(nom)) return { definitive: false, quota: true, code: "quota" };
  if (statut === 429 || nom === "rate_limit_exceeded") return { definitive: false, quota: false, code: "limite_de_debit" };
  if (ERREURS_DEFINITIVES.has(nom) || statut === 400 || statut === 422) return { definitive: true, quota: false, code: "adresse_ou_piece_refusee" };
  if (nom === "missing_api_key" || nom === "invalid_api_key" || statut === 401 || statut === 403) return { definitive: false, quota: false, code: "configuration_envoi" };
  return { definitive: false, quota: false, code: "service_indisponible" };
}

/** Délai avant la tentative suivante (la tâche planifiée la reprend à son prochain passage une fois l'heure atteinte). */
export function delaiAvantReprise(tentativesFaites) {
  const heures = [1, 6, 24][Math.min(Math.max(tentativesFaites, 1), 3) - 1];
  return heures * 3600 * 1000;
}

/** Que devient la candidature après un échec ? */
export function etatApresEchec({ tentativesFaites, erreur }) {
  const c = classerErreurEnvoi(erreur);
  if (c.definitive || tentativesFaites >= MAX_TENTATIVES) return { statut: "echec_definitif", code: c.code, prochaine: null };
  return { statut: "a_reessayer", code: c.code, prochaine: new Date(Date.now() + delaiAvantReprise(tentativesFaites)).toISOString() };
}

/**
 * Envoie l'e-mail avec Resend. Une seule reprise immédiate (échec passager seulement, jamais pour un quota atteint ni une erreur définitive) ;
 * ne lève jamais d'exception : { ok:true } ou { ok:false, erreur }.
 */
export async function envoyerEmailAvecReprise(resend, charge, { pause = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  let derniere = null;
  for (let essai = 0; essai < 2; essai += 1) {
    try {
      const { error } = await resend.emails.send(charge);
      if (!error) return { ok: true };
      derniere = error;
    } catch (exception) {
      derniere = { name: "exception_reseau", message: exception?.message || "Erreur réseau" };
    }
    const c = classerErreurEnvoi(derniere);
    if (c.definitive || c.quota) break;
    if (essai === 0) await pause(PAUSE_REPRISE_IMMEDIATE_MS);
  }
  return { ok: false, erreur: derniere };
}

/** Ce que la route renvoie au candidat : 'envoye' | 'en_cours' | 'echec'. */
export function envoiPourCandidat(statutCandidature) {
  if (statutCandidature === "envoye") return "envoye";
  if (statutCandidature === "echec_definitif") return "echec";
  return "en_cours";
}

/** Chemin de pièce jointe autorisé : strictement dans le dossier du candidat (jamais un chemin pris dans une donnée modifiable ailleurs). */
export function cheminPieceAutorise(chemin, userId) {
  return typeof chemin === "string" && typeof userId === "string" && userId.length > 0 && chemin.startsWith(`${userId}/`) && !chemin.includes("..");
}
