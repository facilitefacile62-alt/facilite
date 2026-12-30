import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser, checkRateLimit } from "@/lib/apiAuth";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { lancerCommande } from "@/lib/paiement/parcours";
import { lireReglagesFrais } from "@/lib/paiement/reglagesFrais";
import { captureCriticalPaymentError } from "@/lib/sentryAlert";

export const runtime = "nodejs";

// Le navigateur envoie SEULEMENT le service choisi, le moyen de paiement et des précisions facultatives. `.strict()` refuse tout autre champ :
// un montant, une devise ou un statut envoyés par le navigateur font échouer la demande (400), ils ne sont jamais lus.
const corpsSchema = z
  .object({
    serviceId: z.string().min(2).max(60),
    fournisseurId: z.string().min(2).max(40),
    details: z.record(z.string(), z.unknown()).optional(),
    reseau: z.enum(["wave_sn", "orange_sn"]).optional(),
    telephone: z.string().max(20).optional(),
  })
  .strict();

/**
 * Crée une commande de service FStore et le code de paiement (QR + liens Max it / Orange Money). Site web uniquement, derrière
 * l'interrupteur PAIEMENT_FSTORE_ACTIF (éteint par défaut : réponse 503 tant qu'il n'est pas ouvert). Aucune redirection n'est
 * renvoyée : la page affiche le code et attend la confirmation du serveur, jamais celle du navigateur.
 */
export async function POST(req) {
  try {
    const { user, error: authError } = await requireUser(req);
    if (authError) return authError;

    const { allowed, error: rateError } = await checkRateLimit(user.id);
    if (!allowed) return rateError;

    const corps = await req.json().catch(() => ({}));
    const analyse = corpsSchema.safeParse(corps);
    if (!analyse.success) return NextResponse.json({ error: "Données invalides." }, { status: 400 });

    // Rôle serveur : la table est fermée aux applications ; la personne est déjà authentifiée ci-dessus et la commande est créée pour user.id.
    const admin = getSupabaseAdmin();
    // Frais de chaque moyen de paiement : réglés en base par un administrateur (valeurs de départ du code si la table est absente).
    const reglagesFrais = await lireReglagesFrais(admin);
    // Nom et e-mail du compte : la personne n'a rien à taper.
    const { data: profil } = await admin.from("profiles").select("full_name").eq("id", user.id).maybeSingle();
    const client = { email: user.email, nom: profil?.full_name || user.user_metadata?.full_name };
    const { http, corps: reponse } = await lancerCommande({ admin, userId: user.id, entree: analyse.data, reglagesFrais, client });
    return NextResponse.json(reponse, { status: http });
  } catch (error) {
    console.error("[FStore Commandes API Error]", error);
    captureCriticalPaymentError("[FStore Commandes API Error] Exception non gérée", { message: error?.message });
    return NextResponse.json({ error: "Une erreur interne est survenue lors du paiement." }, { status: 500 });
  }
}
