import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "./supabaseAdmin";

// Partagé par les 6 routes IA qui n'ont pas de coût déjà plafonné par un
// système de crédits (contrairement à /api/cv/improve-text) — voir l'audit
// sécurité, référentiel 101-150, point 146.
export const AI_DAILY_QUOTA = 40;

/**
 * Incrémente atomiquement le compteur d'appels IA du jour pour cet
 * utilisateur (RPC increment_ai_usage, service_role uniquement) et renvoie
 * si l'appel est autorisé.
 *
 * Fail-open sur une erreur d'infrastructure (RPC/réseau) plutôt que de
 * bloquer toutes les fonctionnalités IA de la plateforme sur un incident
 * transitoire — même philosophie que checkRateLimit (apiAuth.js), qui
 * dégrade plutôt que de tout couper. L'erreur reste loguée bruyamment pour
 * rester visible.
 */
export async function checkAiQuota(userId) {
  try {
    const admin = getSupabaseAdmin();
    const { data: allowed, error } = await admin.rpc("increment_ai_usage", {
      p_user_id: userId,
      p_max_daily: AI_DAILY_QUOTA,
    });

    if (error) {
      console.error("[AI Quota] Échec de la vérification du quota, requête autorisée par défaut :", error.message);
      return true;
    }

    return allowed === true;
  } catch (err) {
    console.error("[AI Quota] Exception lors de la vérification du quota :", err?.message);
    return true;
  }
}

// ---------------------------------------------------------------------------
// Outils IA « payants » : 3 utilisations par jour et par compte (décision du 11/12/2026).
//
// Concerne : l'écriture magique de CV et de lettres (/api/magique), le remplissage automatique du créateur de CV (/api/nlp), le scan et l'amélioration
// d'articles de la boutique (/api/marketplace/scan-product, /optimize-product). NE concerne PAS l'import ni le scan de CV (parse-document, process-resume,
// documents/classify), qui restent gratuits avec le compteur ordinaire ci-dessus (40 par jour), ni l'assistant vocal (aide, base de connaissances fermée),
// ni l'aperçu « candidats à fort potentiel » (similarité vectorielle, aucun appel IA).
//
// Compteur SÉPARÉ (table ai_outils_usage_daily, RPC increment_ai_outil_usage) : trois essais d'outils payants ne consomment pas les 40 appels d'import de CV.
// Le plafond est ici (pas dans la base) : le changer = changer cette constante, sans migration.
// ---------------------------------------------------------------------------
export const OUTILS_IA_QUOTA_JOUR = 3;

// Message lu par la personne, dans l'application comme sur le site : volontairement neutre — aucune mention de jetons, de prix ni d'un autre endroit où
// continuer (règle anti-steering des magasins d'applications).
export const MESSAGE_QUOTA_OUTILS_IA = `Vous avez atteint la limite de ${OUTILS_IA_QUOTA_JOUR} utilisations par jour des outils IA. Réessayez demain.`;

/**
 * Compte une utilisation d'outil IA payant pour ce compte, aujourd'hui, et renvoie si elle est autorisée (les 3 premières le sont, la 4e non).
 * Même philosophie que checkAiQuota : si le compteur est indisponible (réseau, base), on LAISSE PASSER plutôt que de bloquer tous les outils sur un incident
 * passager — l'erreur reste loguée bruyamment. `admin` n'est injectable que pour les tests.
 */
export async function checkAiOutilQuota(userId, admin = null) {
  try {
    const client = admin || getSupabaseAdmin();
    const { data: allowed, error } = await client.rpc("increment_ai_outil_usage", {
      p_user_id: userId,
      p_max_daily: OUTILS_IA_QUOTA_JOUR,
    });

    if (error) {
      console.error("[AI Outils Quota] Échec de la vérification du quota, requête autorisée par défaut :", error.message);
      return true;
    }

    return allowed === true;
  } catch (err) {
    console.error("[AI Outils Quota] Exception lors de la vérification du quota :", err?.message);
    return true;
  }
}

/**
 * À appeler dans une route d'outil IA payant, APRÈS l'authentification : renvoie la réponse 429 à retourner telle quelle si la limite du jour est atteinte,
 * sinon null (et l'utilisation est comptée). `error` et `message` portent le même texte : les écrans lisent l'un ou l'autre selon la route.
 */
export async function refuserSiQuotaOutilsIaAtteint(userId, admin = null) {
  if (await checkAiOutilQuota(userId, admin)) return null;
  return NextResponse.json(
    { success: false, error: MESSAGE_QUOTA_OUTILS_IA, message: MESSAGE_QUOTA_OUTILS_IA, code: "quota_outils_ia" },
    { status: 429 }
  );
}
