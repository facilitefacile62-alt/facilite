import { NextResponse } from "next/server";
import { orangeMoneyActif } from "@/lib/orangeMoneyActif";
import { formeLien } from "@/lib/ouvertureAppPaiement";
import { createClient } from "@supabase/supabase-js";
import { requireUser, checkRateLimit } from "@/lib/apiAuth";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "@/lib/env";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { appliquerConfirmationInscription, MONTANT_FORMATION_CV_XOF } from "@/lib/formationCvPaiement";
import { genererJetonCallback, genererQrCodePaiement, NOM_QR_FORMATION_CV, QR_VALIDITE_SECONDES, messageUtilisateurOrange } from "@/lib/orangeMoney";
import { suivreCommandeEnAttente } from "@/lib/suiviPaiementOrange";
import { captureCriticalPaymentError } from "@/lib/sentryAlert";
import { peutPayerOrange, MESSAGE_ORANGE_FERME } from "@/lib/orangeOuverture";

// Paiement de la formation "Rédaction de CV" (15 000 FCFA, accès permanent)
// — réutilise l'intégration Orange Money "Paiement Marchand" déjà codée
// (src/lib/orangeMoney.js), même patron que jetons-checkout/route.js. PAS le
// flux générique "transactions/subscriptions" (abandonné le 2026-08-28, voir
// checkout/route.js et la migration 20260925150000) : ce dernier a été
// retiré précisément parce qu'un abonnement/contenu numérique acheté et
// consommé dans l'app Android impose Google Play Billing. Cette page est
// WEB SEULEMENT (jamais ajoutée à mobile/src/lib/webEcrans.ts), même
// mitigation que /premium.
//
// Une seule ligne d'inscription par utilisateur (user_id UNIQUE,
// contrairement aux jetons rechargeables) : elle EST la transaction, pas
// besoin d'une table séparée. Réutilisée telle quelle en cas de nouvelle
// tentative (QR expiré, paiement annulé) plutôt que d'en recréer une.
const MONTANT_XOF = MONTANT_FORMATION_CV_XOF;

export const runtime = "nodejs";

function clientAvecJeton(token) {
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
}

export async function POST(req) {
  try {
    const { user, error: authError } = await requireUser(req);
    if (authError) return authError;

    const { allowed, error: rateError } = await checkRateLimit(user.id);
    if (!allowed) return rateError;

    if (!orangeMoneyActif()) {
      return NextResponse.json(
        { error: "Le paiement Orange Money n'est pas encore configuré." },
        { status: 503 }
      );
    }

    // Essai réel en cours : réservé aux comptes de la liste. Refusé avant toute écriture et avant tout appel à Orange.
    if (!peutPayerOrange(user.id)) {
      return NextResponse.json({ error: MESSAGE_ORANGE_FERME }, { status: 403 });
    }

    const authHeader = req.headers.get("authorization") || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
    const supabase = clientAvecJeton(token);

    const { data: existante, error: lectureError } = await supabase
      .from("formation_redaction_cv_inscriptions")
      .select("id, paye")
      .eq("user_id", user.id)
      .maybeSingle();

    if (lectureError) {
      console.error("[Formation CV Checkout] Échec lecture inscription :", lectureError.message);
      return NextResponse.json({ error: "Impossible de vérifier votre inscription." }, { status: 500 });
    }

    if (existante?.paye) {
      return NextResponse.json({ error: "Vous êtes déjà inscrit à cette formation.", dejaInscrit: true }, { status: 409 });
    }

    let inscriptionId = existante?.id;
    if (!inscriptionId) {
      // Rôle serveur (utilisateur déjà authentifié ci-dessus) : le client n'a plus aucun droit d'écriture sur cette table.
      const { data: nouvelle, error: insertError } = await getSupabaseAdmin()
        .from("formation_redaction_cv_inscriptions")
        .insert({ user_id: user.id, paye: false, montant_xof: MONTANT_XOF })
        .select("id")
        .single();

      if (insertError || !nouvelle) {
        console.error("[Formation CV Checkout] Échec création inscription :", insertError?.message);
        captureCriticalPaymentError("[Formation CV Checkout] Échec création inscription", { message: insertError?.message });
        return NextResponse.json({ error: "Impossible de créer votre inscription." }, { status: 500 });
      }
      inscriptionId = nouvelle.id;
    }

    const appUrl = process.env.NEXT_PUBLIC_APP_URL || req.headers.get("origin") || "";

    // Jeton secret propre à CETTE tentative de paiement, placé dans l'URL de callback ; seule son empreinte est stockée
    // (renouvelée à chaque nouveau QR). Écrite avec le rôle serveur : le client ne doit jamais pouvoir la choisir.
    const { jeton: jetonCallback, empreinte: empreinteCallback } = genererJetonCallback();
    const { error: jetonError } = await getSupabaseAdmin()
      .from("formation_redaction_cv_inscriptions")
      .update({ callback_token_hash: empreinteCallback })
      .eq("id", inscriptionId)
      .eq("user_id", user.id);
    if (jetonError) {
      console.error("[Formation CV Checkout] Échec enregistrement du jeton de callback :", jetonError.message);
      captureCriticalPaymentError("[Formation CV Checkout] Échec enregistrement du jeton de callback", { inscriptionId, message: jetonError.message });
      return NextResponse.json({ error: "Impossible de préparer le paiement." }, { status: 500 });
    }

    let qrCode;
    try {
      qrCode = await genererQrCodePaiement({
        reference: inscriptionId,
        montantXof: MONTANT_XOF,
        // Champ `name` lu par Orange seulement : court et sans accent (voir nomQrOrange).
        nom: NOM_QR_FORMATION_CV,
        validiteSecondes: QR_VALIDITE_SECONDES,
        // Retour sur le site avec l'identifiant de l'inscription : la page lit l'état, elle ne valide JAMAIS le paiement sur la seule foi de ce retour.
        callbackSuccessUrl: `${appUrl}/formation-redaction-cv?statut=succes&commande=${inscriptionId}`,
        callbackCancelUrl: `${appUrl}/formation-redaction-cv?statut=annule&commande=${inscriptionId}`,
        callbackUrl: `${appUrl}/api/pay/formation-cv-webhook?t=${jetonCallback}`,
      });
    } catch (orangeError) {
      console.error("[Formation CV Checkout] Échec génération QR code :", orangeError.message);
      captureCriticalPaymentError("[Formation CV Checkout] Échec génération QR code", { inscriptionId, message: orangeError.message });
      // Détail technique dans les journaux ci-dessus ; l'utilisateur ne voit qu'une phrase claire.
      return NextResponse.json({ error: messageUtilisateurOrange(orangeError) }, { status: orangeError.httpStatus === 429 ? 429 : 502 });
    }

    // Forme des liens d'application renvoyés par Orange (schéma, hôte, longueur — jamais le chemin ni les paramètres) : lien web https ou lien d'application ?
    console.info("[Formation CV Checkout] Liens d'application Orange : MAXIT =", formeLien(qrCode.deepLinkMaxit), "· OM =", formeLien(qrCode.deepLinkOm), "· générique =", formeLien(qrCode.deepLink));

    await getSupabaseAdmin()
      .from("formation_redaction_cv_inscriptions")
      .update({ provider_reference: qrCode.qrId })
      .eq("id", inscriptionId)
      .eq("user_id", user.id);

    return NextResponse.json({
      inscriptionId,
      montantXof: MONTANT_XOF,
      qrId: qrCode.qrId,
      qrCodeBase64: qrCode.qrCodeBase64,
      deepLinkMaxit: qrCode.deepLinkMaxit,
      deepLinkOm: qrCode.deepLinkOm,
      validForSeconds: QR_VALIDITE_SECONDES,
    });
  } catch (error) {
    console.error("[Formation CV Checkout API Error]", error);
    captureCriticalPaymentError("[Formation CV Checkout API Error] Exception non gérée", { message: error?.message });
    return NextResponse.json({ error: "Une erreur interne est survenue lors du paiement." }, { status: 500 });
  }
}

/**
 * Statut de l'inscription, interrogé par la page qui attend le paiement —
 * même règle que jetons-checkout : validée seulement si Orange confirme le
 * paiement (voir src/lib/suiviPaiementOrange.js).
 */
export async function GET(req) {
  try {
    const { user, error: authError } = await requireUser(req);
    if (authError) return authError;

    const { allowed, error: rateError } = await checkRateLimit(user.id);
    if (!allowed) return rateError;

    const authHeader = req.headers.get("authorization") || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
    const supabase = clientAvecJeton(token);

    const { data: inscription, error: lectureError } = await supabase
      .from("formation_redaction_cv_inscriptions")
      .select("id, paye, provider_reference, certifie")
      .eq("user_id", user.id)
      .maybeSingle();

    if (lectureError || !inscription) {
      return NextResponse.json({ status: "pending" });
    }

    if (inscription.paye) {
      return NextResponse.json({ status: "success", certifie: inscription.certifie });
    }

    if (!inscription.provider_reference) {
      return NextResponse.json({ status: "pending" });
    }

    const suivi = await suivreCommandeEnAttente({
      admin: getSupabaseAdmin(),
      commande: { ...inscription, user_id: user.id },
      montantXof: MONTANT_FORMATION_CV_XOF,
      journal: { table: "formation_redaction_cv_webhook_events", colonne: "inscription_id" },
      appliquer: appliquerConfirmationInscription,
    });
    if (suivi.credite) return NextResponse.json({ status: "success", certifie: inscription.certifie });
    return NextResponse.json({ status: "pending", orangeStatus: suivi.orangeStatus, paiementAnnonce: suivi.paiementAnnonce });
  } catch (error) {
    console.error("[Formation CV Status API Error]", error);
    return NextResponse.json({ error: "Une erreur interne est survenue." }, { status: 500 });
  }
}
