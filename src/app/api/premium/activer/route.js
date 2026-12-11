import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireUser, checkRateLimit } from "@/lib/apiAuth";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "@/lib/env";
import { requeteVientDeLApp, MESSAGE_INDISPONIBLE_APP } from "@/lib/marqueurApp";

// Activation de « Premium Locaux » (1 an) en dépensant les jetons d'une boutique.
//
// POURQUOI UNE ROUTE ET PLUS UN APPEL DIRECT À LA BASE. Avant le 11/12/2026, la page /premium appelait la fonction SQL `activer_premium_marketplace`
// directement depuis le navigateur (supabase.rpc) : le serveur du site ne voyait pas la requête, donc ne pouvait pas savoir qu'elle venait de la WebView de
// l'application. Dépenser des jetons dans l'application est un achat de bien numérique dans l'application (interdit à Apple comme à Google, décision du
// 11/12/2026) : la dépense passe désormais par cette route, qui refuse net toute requête portant la marque de l'application (src/lib/marqueurApp.js).
//
// Rien d'autre ne change : la dépense, le journal et la création de la période restent UNE transaction atomique faite par la fonction SQL, appelée ici avec
// le jeton de la personne connectée (auth.uid() = la personne ; la fonction vérifie elle-même que la boutique est la sienne et que le solde suffit).
//
// Limite connue, à ne pas cacher : la fonction SQL reste appelable avec un jeton valide par quelqu'un qui forgerait l'appel à la main. Fermer cette porte
// demande une migration (retirer l'exécution à `authenticated` et passer par une variante serveur) — proposée à part, non appliquée sans accord.
export const runtime = "nodejs";

const corpsSchema = z.object({ storeId: z.string().uuid() });

export async function POST(req) {
  try {
    if (requeteVientDeLApp(req)) {
      return NextResponse.json({ error: MESSAGE_INDISPONIBLE_APP }, { status: 403 });
    }

    const { user, error: authError } = await requireUser(req);
    if (authError) return authError;

    const { allowed, error: rateError } = await checkRateLimit(user.id);
    if (!allowed) return rateError;

    const body = await req.json().catch(() => ({}));
    const parseResult = corpsSchema.safeParse(body);
    if (!parseResult.success) {
      return NextResponse.json({ error: "Données invalides." }, { status: 400 });
    }

    const authHeader = req.headers.get("authorization") || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
    const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: `Bearer ${token}` } },
    });

    const { data, error } = await supabase.rpc("activer_premium_marketplace", { p_store_id: parseResult.data.storeId });
    if (error) {
      // Les messages de la fonction (boutique d'autrui, déjà actif, solde insuffisant…) sont écrits pour être lus tels quels.
      return NextResponse.json({ error: error.message || "Impossible d'activer Premium Locaux." }, { status: 400 });
    }

    return NextResponse.json({ success: true, periode: data });
  } catch (error) {
    console.error("[Premium activer API Error]", error);
    return NextResponse.json({ error: "Une erreur interne est survenue." }, { status: 500 });
  }
}
