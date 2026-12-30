import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser, checkRateLimit } from "@/lib/apiAuth";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { notifierMessage } from "@/lib/push/message";

export const runtime = "nodejs";

const corps = z.object({ id: z.string().uuid() }).strict();

// Appelée par le site et l'application juste après l'envoi d'un message : le serveur vérifie que le message est bien de la personne qui appelle,
// puis prévient son destinataire. Le navigateur ne choisit ni le destinataire ni le texte.
export async function POST(req) {
  const { user, error: authError } = await requireUser(req);
  if (authError) return authError;
  const { allowed, error: rateError } = await checkRateLimit(`notif:${user.id}`);
  if (!allowed) return rateError;
  const analyse = corps.safeParse(await req.json().catch(() => null));
  if (!analyse.success) return NextResponse.json({ error: "Données invalides." }, { status: 400 });
  await notifierMessage(getSupabaseAdmin(), user.id, analyse.data.id);
  // Réponse identique que la notification parte ou non : rien à apprendre sur le destinataire.
  return NextResponse.json({ recu: true });
}
