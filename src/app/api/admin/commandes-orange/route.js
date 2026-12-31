import { NextResponse } from "next/server";
import { requireUser, checkRateLimit } from "@/lib/apiAuth";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { isCallerAdmin } from "@/lib/rbac";
import { montantAttenduFormation } from "@/lib/formationCvPaiement";
import { STATUT_PAIEMENT_EN_DOUBLE } from "@/lib/webhookOrange";

export const runtime = "nodejs";

const LOT_MAX = 100;

/**
 * Suivi ADMIN des commandes Orange Money : achats de jetons et inscriptions à la formation CV en attente de paiement (« pending » / non
 * payées) ou échouées. Lecture seule : aucun crédit ici (voir ./reverifier pour relancer la vérification auprès d'Orange). Les empreintes
 * de jetons de callback ne sont jamais renvoyées.
 */
export async function GET(req) {
  try {
    const { user, error: authError } = await requireUser(req);
    if (authError) return authError;

    const { allowed, error: rateError } = await checkRateLimit(user.id);
    if (!allowed) return rateError;

    const admin = getSupabaseAdmin();
    if (!(await isCallerAdmin(admin, user.id))) {
      return NextResponse.json({ error: "Réservé aux administrateurs." }, { status: 403 });
    }

    const [achats, formations] = await Promise.all([
      admin
        .from("jetons_transactions")
        .select("id, store_id, montant, montant_xof, status, provider_reference, created_at")
        .eq("type", "achat")
        .in("status", ["pending", "failed"])
        .order("created_at", { ascending: false })
        .limit(LOT_MAX),
      admin
        .from("formation_redaction_cv_inscriptions")
        .select("id, user_id, paye, montant_xof, orange_transaction_id, created_at, updated_at")
        .eq("paye", false)
        .not("callback_token_hash", "is", null)
        .order("updated_at", { ascending: false })
        .limit(LOT_MAX),
    ]);
    // Paiements EN DOUBLE (même QR payé deux fois) : événements SUCCESS confirmés par Orange pour une commande déjà créditée par une autre
    // transaction (statut DOUBLE_PAIEMENT, voir webhookOrange). À rembourser ; la commande, elle, n'a été créditée qu'une fois.
    const [doublesJetons, doublesFormation] = await Promise.all([
      admin.from("jetons_webhook_events").select("id, reference, orange_transaction_id, jetons_transaction_id, received_at").eq("status", STATUT_PAIEMENT_EN_DOUBLE).order("received_at", { ascending: false }).limit(LOT_MAX),
      admin.from("formation_redaction_cv_webhook_events").select("id, reference, orange_transaction_id, inscription_id, received_at").eq("status", STATUT_PAIEMENT_EN_DOUBLE).order("received_at", { ascending: false }).limit(LOT_MAX),
    ]);
    if (doublesJetons.error || doublesFormation.error) {
      console.error("[Admin Commandes Orange] Lecture des doubles impossible :", doublesJetons.error?.message || doublesFormation.error?.message);
      return NextResponse.json({ error: "Lecture impossible." }, { status: 500 });
    }
    const idsJetons = [...new Set(doublesJetons.data.map((e) => e.jetons_transaction_id).filter(Boolean))];
    const idsFormation = [...new Set(doublesFormation.data.map((e) => e.inscription_id).filter(Boolean))];
    const [commandesDoubles, inscriptionsDoubles] = await Promise.all([
      idsJetons.length ? admin.from("jetons_transactions").select("id, montant_xof, provider_reference").in("id", idsJetons) : { data: [], error: null },
      idsFormation.length ? admin.from("formation_redaction_cv_inscriptions").select("id, user_id, montant_xof, orange_transaction_id").in("id", idsFormation) : { data: [], error: null },
    ]);
    const parId = (liste) => Object.fromEntries((liste.data ?? []).map((l) => [l.id, l]));
    const jetonsParId = parId(commandesDoubles);
    const formationParId = parId(inscriptionsDoubles);

    if (achats.error || formations.error) {
      console.error("[Admin Commandes Orange] Lecture impossible :", achats.error?.message || formations.error?.message);
      return NextResponse.json({ error: "Lecture impossible." }, { status: 500 });
    }

    return NextResponse.json({
      doubles: [
        ...doublesJetons.data.map((e) => ({
          type: "jetons",
          evenementId: e.id,
          reference: e.reference,
          transactionEnDouble: e.orange_transaction_id,
          transactionCreditee: jetonsParId[e.jetons_transaction_id]?.provider_reference ?? null,
          montantXof: jetonsParId[e.jetons_transaction_id]?.montant_xof ?? null,
          recuLe: e.received_at,
        })),
        ...doublesFormation.data.map((e) => ({
          type: "formation",
          evenementId: e.id,
          reference: e.reference,
          transactionEnDouble: e.orange_transaction_id,
          transactionCreditee: formationParId[e.inscription_id]?.orange_transaction_id ?? null,
          montantXof: montantAttenduFormation(formationParId[e.inscription_id]),
          recuLe: e.received_at,
        })),
      ].sort((a, b) => String(b.recuLe).localeCompare(String(a.recuLe))),
      jetons: achats.data.map((c) => ({
        id: c.id,
        etat: c.status,
        montantXof: c.montant_xof ?? null,
        jetons: c.montant,
        transactionOrange: c.provider_reference ?? null,
        creeLe: c.created_at,
        magasin: c.store_id,
      })),
      formations: formations.data.map((c) => ({
        id: c.id,
        etat: "pending",
        montantXof: montantAttenduFormation(c),
        transactionOrange: c.orange_transaction_id ?? null,
        creeLe: c.updated_at || c.created_at,
        utilisateur: c.user_id,
      })),
    });
  } catch (err) {
    console.error("[Admin Commandes Orange Error]", err);
    return NextResponse.json({ error: "Une erreur interne est survenue." }, { status: 500 });
  }
}
