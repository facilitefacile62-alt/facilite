import { NextResponse } from "next/server";
import { requireUser, checkRateLimit } from "@/lib/apiAuth";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { isCallerAdmin } from "@/lib/rbac";
import { FORMULES_DEMANDABLES } from "@/lib/formulesRecruteur";

export const runtime = "nodejs";

// Administration des formules recruteur — espace admin /admin/formules-recruteurs.
// Les tables recruiter_plans et recruiter_plan_requests n'accordent AUCUN droit à anon/authenticated (20261207100000_formules_recruteurs.sql) :
// cette route (service_role, après contrôle admin) est le seul chemin d'écriture, via les fonctions SQL traiter_demande_formule_recruteur et
// changer_formule_recruteur (réservées à service_role). L'activation est MANUELLE : aucun paiement en ligne n'existe encore.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function autoriserAdmin(req) {
  const { user, identifier, error: authError } = await requireUser(req, { logDenials: true });
  if (authError) return { error: authError };

  const { allowed, error: rateLimitError } = await checkRateLimit(identifier);
  if (!allowed) return { error: rateLimitError };

  const admin = getSupabaseAdmin();
  if (!(await isCallerAdmin(admin, user.id))) {
    return { error: NextResponse.json({ error: "Action réservée aux administrateurs." }, { status: 403 }) };
  }
  return { admin, user };
}

/** Nom, e-mail et badge « Recruteur vérifié » des recruteurs concernés, par identifiant. */
async function chargerProfils(admin, ids) {
  if (ids.length === 0) return new Map();
  const { data } = await admin.from("profiles").select("id, full_name, email, badges").in("id", ids);
  return new Map((data || []).map((p) => [p.id, p]));
}

function decrire(ligne, profils) {
  const p = profils.get(ligne.user_id);
  return {
    ...ligne,
    nom: p?.full_name || "",
    email: p?.email || "",
    verifie: Array.isArray(p?.badges) && p.badges.includes("verified_recruiter"),
  };
}

export async function GET(req) {
  const { admin, error } = await autoriserAdmin(req);
  if (error) return error;

  const [demandes, formules] = await Promise.all([
    admin
      .from("recruiter_plan_requests")
      .select("id, user_id, plan, status, note, created_at, handled_at")
      .order("created_at", { ascending: false })
      .limit(100),
    admin.from("recruiter_plans").select("user_id, plan, active, activated_at, updated_at").order("updated_at", { ascending: false }).limit(200),
  ]);
  if (demandes.error || formules.error) {
    console.error("[admin/formules-recruteurs GET]", demandes.error?.message || formules.error?.message);
    return NextResponse.json({ error: "Impossible de charger les formules." }, { status: 500 });
  }

  const ids = [...new Set([...(demandes.data || []).map((d) => d.user_id), ...(formules.data || []).map((f) => f.user_id)])];
  const profils = await chargerProfils(admin, ids);

  return NextResponse.json({
    demandes: (demandes.data || []).map((d) => decrire(d, profils)),
    formules: (formules.data || []).map((f) => decrire(f, profils)),
  });
}

export async function POST(req) {
  const { admin, user, error } = await autoriserAdmin(req);
  if (error) return error;

  const corps = await req.json().catch(() => null);
  const action = corps?.action;

  if (action === "traiter") {
    const requestId = String(corps?.requestId || "");
    if (!UUID.test(requestId) || typeof corps?.accepter !== "boolean") {
      return NextResponse.json({ error: "Demande invalide." }, { status: 400 });
    }
    const note = typeof corps?.note === "string" ? corps.note.slice(0, 300) : null;
    const { data, error: rpcError } = await admin.rpc("traiter_demande_formule_recruteur", {
      p_request_id: requestId,
      p_accepter: corps.accepter,
      p_admin_id: user.id,
      p_note: note,
    });
    if (rpcError) {
      console.error("[admin/formules-recruteurs traiter]", rpcError.message);
      return NextResponse.json({ error: "Impossible de traiter la demande." }, { status: 500 });
    }
    if (!data) return NextResponse.json({ error: "Demande introuvable ou déjà traitée." }, { status: 409 });
    return NextResponse.json({ ok: true });
  }

  if (action === "changer") {
    // Le recruteur est désigné par son identifiant (ligne de la liste) ou par son e-mail (activation sans demande préalable).
    let userId = String(corps?.userId || "");
    if (!UUID.test(userId)) {
      const email = String(corps?.email || "").trim().toLowerCase();
      if (!email || email.length > 254) return NextResponse.json({ error: "Indiquez l'e-mail du recruteur." }, { status: 400 });
      // ilike (casse indifférente) : « % » et « _ » de l'adresse sont échappés pour ne jamais servir de jokers et viser un autre compte.
      const { data: profil } = await admin.from("profiles").select("id").ilike("email", email.replace(/[\\%_]/g, "\\$&")).maybeSingle();
      if (!profil) return NextResponse.json({ error: "Aucun compte ne correspond à cet e-mail." }, { status: 404 });
      userId = profil.id;
    }
    const plan = String(corps?.plan || "");
    if (!FORMULES_DEMANDABLES.includes(plan) || typeof corps?.actif !== "boolean") {
      return NextResponse.json({ error: "Formule invalide." }, { status: 400 });
    }
    const { data, error: rpcError } = await admin.rpc("changer_formule_recruteur", {
      p_user_id: userId,
      p_plan: plan,
      p_actif: corps.actif,
      p_admin_id: user.id,
    });
    if (rpcError) {
      console.error("[admin/formules-recruteurs changer]", rpcError.message);
      return NextResponse.json({ error: "Impossible de modifier la formule." }, { status: 500 });
    }
    if (!data) return NextResponse.json({ error: "Compte introuvable." }, { status: 404 });
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Action inconnue." }, { status: 400 });
}
