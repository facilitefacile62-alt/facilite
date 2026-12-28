import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser, checkRateLimit } from "@/lib/apiAuth";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { annulerCommandeDeUtilisateur, lireEtatCommande } from "@/lib/paiement/parcours";

export const runtime = "nodejs";

const identifiant = z.string().uuid();

/**
 * État d'une commande de LA PERSONNE connectée (une commande qui n'est pas la sienne répond « introuvable »). Avec ?verifier=1 la page demande
 * au serveur de contrôler le paiement auprès du fournisseur (au plus toutes les 15 s) : « payée » ne vient jamais du navigateur.
 */
export async function GET(req, { params }) {
  try {
    const { user, error: authError } = await requireUser(req);
    if (authError) return authError;

    const { allowed, error: rateError } = await checkRateLimit(user.id);
    if (!allowed) return rateError;

    const { id } = await params;
    if (!identifiant.safeParse(id).success) return NextResponse.json({ error: "Commande introuvable." }, { status: 404 });

    const verifier = new URL(req.url).searchParams.get("verifier") === "1";
    const { http, corps } = await lireEtatCommande({ admin: getSupabaseAdmin(), userId: user.id, commandeId: id, verifier });
    return NextResponse.json(corps, { status: http });
  } catch (error) {
    console.error("[FStore Commande Statut API Error]", error);
    return NextResponse.json({ error: "Une erreur interne est survenue." }, { status: 500 });
  }
}

/** Annule une commande encore ouverte de la personne (code expiré remplacé par un nouveau, ou abandon). */
export async function DELETE(req, { params }) {
  try {
    const { user, error: authError } = await requireUser(req);
    if (authError) return authError;

    const { allowed, error: rateError } = await checkRateLimit(user.id);
    if (!allowed) return rateError;

    const { id } = await params;
    if (!identifiant.safeParse(id).success) return NextResponse.json({ error: "Commande introuvable." }, { status: 404 });

    const { http, corps } = await annulerCommandeDeUtilisateur({ admin: getSupabaseAdmin(), userId: user.id, commandeId: id });
    return NextResponse.json(corps, { status: http });
  } catch (error) {
    console.error("[FStore Commande Annulation API Error]", error);
    return NextResponse.json({ error: "Une erreur interne est survenue." }, { status: 500 });
  }
}
