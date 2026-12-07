import { NextResponse } from "next/server";
import { requireUser, checkRateLimit } from "@/lib/apiAuth";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { FORMULES_DEMANDABLES, FORMULES_RECRUTEUR } from "@/lib/formulesRecruteur";
import { envoyerEmailDemandeFormule } from "@/lib/demandeFormuleEmail";

export const runtime = "nodejs";

// Formule d'un recruteur : sa formule active, sa demande en attente, et l'envoi d'une demande (« Choisir cette formule » sur /devenir-recruteur).
// Les tables recruiter_plans et recruiter_plan_requests n'accordent AUCUN droit à anon/authenticated (20261207100000_formules_recruteurs.sql) :
// cette route (service_role, après requireUser, toujours filtrée sur user.id) est le seul chemin. L'activation, elle, est faite à la main par un
// administrateur (/api/admin/formules-recruteurs) : aucune formule ne peut s'attribuer ici.

export async function GET(req) {
  const { user, error: authError } = await requireUser(req, { logDenials: true });
  if (authError) return authError;

  const { allowed, error: rateError } = await checkRateLimit(user.id);
  if (!allowed) return rateError;

  const admin = getSupabaseAdmin();
  const [formule, demande] = await Promise.all([
    admin.from("recruiter_plans").select("plan, active").eq("user_id", user.id).maybeSingle(),
    admin
      .from("recruiter_plan_requests")
      .select("id, plan, status, created_at")
      .eq("user_id", user.id)
      .eq("status", "pending")
      .maybeSingle(),
  ]);

  if (formule.error || demande.error) {
    console.error("[recruteur/formule GET]", formule.error?.message || demande.error?.message);
    return NextResponse.json({ error: "Impossible de charger votre formule." }, { status: 500 });
  }

  return NextResponse.json({
    formule: formule.data?.active ? formule.data.plan : "gratuit",
    demande: demande.data || null,
  });
}

export async function POST(req) {
  const { user, error: authError } = await requireUser(req, { logDenials: true });
  if (authError) return authError;

  const { allowed, error: rateError } = await checkRateLimit(user.id);
  if (!allowed) return rateError;

  const corps = await req.json().catch(() => null);
  const plan = typeof corps?.plan === "string" ? corps.plan : "";
  if (!FORMULES_DEMANDABLES.includes(plan)) {
    return NextResponse.json({ error: "Formule inconnue." }, { status: 400 });
  }

  const admin = getSupabaseAdmin();

  // Déjà sur cette formule : rien à demander.
  const { data: actuelle } = await admin.from("recruiter_plans").select("plan, active").eq("user_id", user.id).maybeSingle();
  if (actuelle?.active && actuelle.plan === plan) {
    return NextResponse.json({ error: "Cette formule est déjà active sur votre compte." }, { status: 409 });
  }

  const { data: resultat, error: rpcError } = await admin.rpc("creer_demande_formule_recruteur", { p_user_id: user.id, p_plan: plan });
  if (rpcError || !resultat) {
    console.error("[recruteur/formule POST]", rpcError?.message);
    return NextResponse.json({ error: "Impossible d'envoyer votre demande. Réessayez dans un instant." }, { status: 500 });
  }

  // E-mail à l'administrateur seulement quand il y a du nouveau (première demande, ou changement de formule). Jamais bloquant.
  if (resultat.nouvelle || resultat.modifiee) {
    const { data: profil } = await admin.from("profiles").select("full_name").eq("id", user.id).maybeSingle();
    const formule = FORMULES_RECRUTEUR.find((f) => f.id === plan);
    await envoyerEmailDemandeFormule({
      nom: profil?.full_name || user.user_metadata?.full_name || "",
      email: user.email || "",
      formule: formule?.nom || plan,
      prixFcfa: formule?.prixFcfa ?? 0,
      modifiee: !resultat.nouvelle,
    });
  }

  return NextResponse.json({ ok: true, demande: { id: resultat.id, plan, status: "pending" } });
}
