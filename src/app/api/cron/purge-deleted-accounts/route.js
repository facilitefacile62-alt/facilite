import { NextResponse } from "next/server";
import { Resend } from "resend";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { configurationApple, revoquerJetonApple, variablesAppleManquantes } from "@/lib/apple/jetons";
import { modeEffacement } from "@/lib/suppressionCompte/fichiers";
import { SUJET_COMPTE_SUPPRIME, gabaritCompteSupprime, purgerComptesDus } from "@/lib/suppressionCompte/purge";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Purge quotidienne (Vercel Cron, voir vercel.json) des comptes dont la
 * suppression a été demandée il y a 30 jours ou plus (profiles.deleted_at)
 * et jamais annulée depuis. L'annulation ne se fait plus que par le bouton
 * « Annuler la suppression » : se reconnecter n'annule plus rien.
 *
 * Ordre : les fichiers de la personne, puis son compte, puis un e-mail
 * (src/lib/suppressionCompte/). L'effacement des fichiers est piloté par la
 * variable EFFACEMENT_FICHIERS_COMPTE (pas un secret) : « actif » pour tous
 * les comptes, « test » pour les comptes de test, sinon simulation (rien
 * n'est effacé, le nombre de fichiers est seulement noté au journal).
 *
 * auth.admin.deleteUser() suffit pour la plupart des tables : resumes,
 * candidatures, messages, conversations, assistant_messages,
 * badge_requests, interviews, cv_consultations, recruiter_profiles,
 * ai_usage_daily, support_threads, agent_assignments, subscriptions,
 * profiles, user_roles sont tous ON DELETE CASCADE depuis auth.users(id)
 * (vérifié par introspection, migration 20260809020000). orders/transactions
 * sont ON DELETE SET NULL (même migration) — conservés pour la comptabilité,
 * détachés de l'identité de la personne.
 *
 * job_offers fait exception (migration 20260809030000, revient sur le
 * CASCADE initial) : les candidatures reçues sur ces offres appartiennent à
 * de vrais candidats, les supprimer casserait leur historique. Dépubliées
 * explicitement (archived_at + is_active=false, la même convention que
 * archive_own_job_offer()) AVANT deleteUser() — le FK ON DELETE SET NULL
 * n'est qu'un filet de sécurité.
 */
export async function GET(req) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    console.error("[Cron Purge Comptes] CRON_SECRET manquant côté serveur.");
    return NextResponse.json({ error: "Cron non configuré." }, { status: 503 });
  }

  const authHeader = req.headers.get("authorization") || "";
  if (authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Non autorisé." }, { status: 401 });
  }

  let admin;
  try {
    admin = getSupabaseAdmin();
  } catch (configError) {
    console.error("[Cron Purge Comptes] Configuration manquante :", configError.message);
    return NextResponse.json({ error: configError.message }, { status: 502 });
  }

  const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null;
  const expediteur = process.env.RESEND_FROM_CANDIDATE || "Facilite <noreply@ffacilite.com>";
  const envoyerEmail = resend
    ? async (destinataire) => {
        const { error } = await resend.emails.send({ from: expediteur, to: destinataire, subject: SUJET_COMPTE_SUPPRIME, html: gabaritCompteSupprime() });
        if (error) throw new Error(error.message);
      }
    : null;

  try {
    const apple = configurationApple(process.env);
    const revoquerApple = apple ? (userId) => revoquerJetonApple({ admin, config: apple, userId }) : null;
    const bilan = await purgerComptesDus({
      admin,
      mode: modeEffacement(process.env.EFFACEMENT_FICHIERS_COMPTE),
      envoyerEmail,
      revoquerApple,
      variablesAppleManquantes: variablesAppleManquantes(process.env),
    });
    return NextResponse.json(bilan);
  } catch (erreur) {
    console.error("[Cron Purge Comptes] Purge interrompue :", erreur.message);
    return NextResponse.json({ error: "Purge interrompue." }, { status: 500 });
  }
}
