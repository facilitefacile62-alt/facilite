import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser, checkRateLimit } from "@/lib/apiAuth";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { isCallerAdmin } from "@/lib/rbac";
import { listerCommandesAdmin, marquerLivree, marquerRemboursee } from "@/lib/paiement/adminCommandes";

export const runtime = "nodejs";

const actionSchema = z
  .object({
    id: z.string().uuid(),
    action: z.enum(["livree", "remboursee"]),
    note: z.string().max(500).optional(),
  })
  .strict();

async function verifierAdmin(req) {
  const { user, error: authError } = await requireUser(req);
  if (authError) return { erreur: authError };
  const { allowed, error: rateError } = await checkRateLimit(user.id);
  if (!allowed) return { erreur: rateError };
  const admin = getSupabaseAdmin();
  if (!(await isCallerAdmin(admin, user.id))) return { erreur: NextResponse.json({ error: "Réservé aux administrateurs." }, { status: 403 }) };
  return { user, admin };
}

/** Commandes FStore : payées « à livrer » d'abord, puis les récentes. Lecture seule ; aucune empreinte de jeton n'est lue. */
export async function GET(req) {
  try {
    const { erreur, admin } = await verifierAdmin(req);
    if (erreur) return erreur;
    const { erreur: erreurLecture, aLivrer, recentes } = await listerCommandesAdmin(admin);
    if (erreurLecture) return NextResponse.json({ error: "Lecture impossible." }, { status: 500 });
    return NextResponse.json({ aLivrer, recentes });
  } catch (error) {
    console.error("[Admin Commandes FStore API Error]", error);
    return NextResponse.json({ error: "Une erreur interne est survenue." }, { status: 500 });
  }
}

/**
 * « livree » : le service a été remis à la personne (commande payée, encore à livrer). « remboursee » : le remboursement a été fait À LA MAIN
 * chez Orange et on le note ici (aucun argent n'est renvoyé par ce code). Les deux n'agissent que sur une commande payée.
 */
export async function PATCH(req) {
  try {
    const { erreur, user, admin } = await verifierAdmin(req);
    if (erreur) return erreur;
    const analyse = actionSchema.safeParse(await req.json().catch(() => ({})));
    if (!analyse.success) return NextResponse.json({ error: "Données invalides." }, { status: 400 });
    const { id, action, note } = analyse.data;
    const { ok, erreur: erreurMaj } = action === "livree" ? await marquerLivree(admin, id, user.id, note) : await marquerRemboursee(admin, id, user.id, note);
    if (erreurMaj) {
      console.error("[Admin Commandes FStore] Mise à jour impossible :", erreurMaj.message);
      return NextResponse.json({ error: "Mise à jour impossible." }, { status: 500 });
    }
    if (!ok) return NextResponse.json({ error: "Cette commande n'est pas dans l'état attendu (payée, encore à livrer)." }, { status: 409 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[Admin Commandes FStore API Error]", error);
    return NextResponse.json({ error: "Une erreur interne est survenue." }, { status: 500 });
  }
}
