import { NextResponse } from "next/server";
import { checkRateLimit, requireUser } from "@/lib/apiAuth";
import { configurationApple, enregistrerJetonApple, variablesAppleManquantes } from "@/lib/apple/jetons";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";

export const runtime = "nodejs";

/** L'application iPhone envoie ici le code remis par Apple à la connexion : il permettra de révoquer Apple le jour où le compte sera supprimé. */
export async function POST(req) {
  const { user, error } = await requireUser(req, { logDenials: true });
  if (error) return error;
  const { allowed, error: rateError } = await checkRateLimit(user.id);
  if (!allowed) return rateError;

  const corps = await req.json().catch(() => null);
  const code = typeof corps?.code === "string" ? corps.code : "";
  if (!code || code.length > 2000) return NextResponse.json({ ok: false }, { status: 400 });
  const config = configurationApple(process.env);
  if (!config) {
    // Noms seulement, jamais les valeurs. La connexion de la personne n'est pas touchée : l'application n'attend pas cette réponse.
    const manquantes = variablesAppleManquantes(process.env);
    console.warn(`[Jeton Apple] Non enregistré : ${manquantes.length ? "variables absentes " + manquantes.join(", ") : "clé Apple illisible"}.`);
    return NextResponse.json({ ok: false }, { status: 503 });
  }

  try {
    // Écrit uniquement la ligne du compte connecté (user.id).
    const garde = await enregistrerJetonApple({ admin: getSupabaseAdmin(), config, user, code });
    return NextResponse.json({ ok: garde }, { status: garde ? 200 : 403 });
  } catch (erreur) {
    console.error("[Jeton Apple] Non enregistré :", erreur.message);
    return NextResponse.json({ ok: false }, { status: 502 });
  }
}
