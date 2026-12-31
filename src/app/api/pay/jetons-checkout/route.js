import { NextResponse } from "next/server";
import { orangeMoneyActif } from "@/lib/orangeMoneyActif";
import { formeLien } from "@/lib/ouvertureAppPaiement";
import { createClient } from "@supabase/supabase-js";
import { requireUser, checkRateLimit } from "@/lib/apiAuth";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "@/lib/env";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { genererJetonCallback, genererQrCodePaiement, nomQrJetons, QR_VALIDITE_SECONDES, messageUtilisateurOrange } from "@/lib/orangeMoney";
import { appliquerConfirmationAchat } from "@/lib/jetonsPaiement";
import { suivreCommandeEnAttente } from "@/lib/suiviPaiementOrange";
import { captureCriticalPaymentError } from "@/lib/sentryAlert";
import { peutPayerOrange, MESSAGE_ORANGE_FERME } from "@/lib/orangeOuverture";
import { aLePrixTest, prixJetonFcfa } from "@/lib/prixTestOrange";
import { z } from "zod";

// Achat de jetons Marketplace — remplace l'ancien abonnement générique
// "2 000 FCFA/mois" (voir jetons_marketplace, migration
// 20260912020000) : une boutique achète un nombre de jetons de son choix,
// convertis en FCFA au taux configuré dans jetons_config (jamais codé en
// dur, voir ce commentaire de tête de migration). Réutilise telle quelle
// l'intégration Orange Money "Paiement Marchand" déjà codée
// (src/lib/orangeMoney.js) — seule la table écrite change
// (jetons_transactions au lieu de transactions/subscriptions).
const QUANTITE_MIN = 1;
const QUANTITE_MAX = 100000; // garde-fou large, pas une vraie limite métier
// Durée pendant laquelle une page rouverte sans retour d'Orange (rechargée, autre appareil, reconnexion) retrouve le paiement du compte.
const FENETRE_RECENTE_MS = 15 * 60_000;

const corpsSchema = z.object({
  storeId: z.string().uuid(),
  quantiteJetons: z.number().int().min(QUANTITE_MIN).max(QUANTITE_MAX),
});

export const runtime = "nodejs";

/**
 * Initie un achat de jetons : crée une transaction "pending" dans
 * jetons_transactions puis génère le QR code/deeplinks Orange Money
 * associés. Comme pour l'ancien flux, aucune URL de redirection n'est
 * renvoyée — le frontend affiche le QR code et les deeplinks directement,
 * la confirmation arrivant plus tard par webhook signé.
 */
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

    const body = await req.json().catch(() => ({}));
    const parseResult = corpsSchema.safeParse(body);
    if (!parseResult.success) {
      return NextResponse.json(
        { error: "Données invalides.", details: parseResult.error.format() },
        { status: 400 }
      );
    }
    const { storeId, quantiteJetons } = parseResult.data;

    const authHeader = req.headers.get("authorization") || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
    const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: `Bearer ${token}` } },
    });

    // Propriété vérifiée explicitement plutôt que de s'appuyer uniquement
    // sur la policy RLS de marketplace_stores (qui autorise aussi la
    // lecture des boutiques actives d'autrui) : un vendeur ne doit jamais
    // pouvoir créditer les jetons d'une boutique qui n'est pas la sienne.
    const { data: store, error: storeError } = await supabase
      .from("marketplace_stores")
      .select("id, owner_id")
      .eq("id", storeId)
      .single();

    if (storeError || !store || store.owner_id !== user.id) {
      return NextResponse.json({ error: "Boutique introuvable." }, { status: 404 });
    }

    // Garde-fou : un QR vient d'être créé pour cette boutique il y a moins de 20 secondes (double touche, deux onglets) : on n'en crée pas un
    // second en parallèle — deux QR ouverts en même temps pour le même achat pourraient être payés tous les deux. Les commandes sans QR
    // (échec de création chez Orange) ne comptent pas : on peut réessayer tout de suite.
    const { count: qrRecents } = await getSupabaseAdmin()
      .from("jetons_transactions")
      .select("id", { count: "exact", head: true })
      .eq("store_id", storeId)
      .eq("type", "achat")
      .eq("status", "pending")
      .not("provider_reference", "is", null)
      .gt("created_at", new Date(Date.now() - 20_000).toISOString());
    if ((qrRecents ?? 0) > 0) {
      return NextResponse.json({ error: "Un paiement vient d'être préparé. Patientez quelques secondes avant d'en demander un autre." }, { status: 429 });
    }

    const { data: config, error: configError } = await supabase
      .from("jetons_config")
      .select("cout_jeton_fcfa")
      .eq("id", 1)
      .single();

    if (configError || !config) {
      console.error("[Jetons Checkout] Configuration du taux introuvable :", configError?.message);
      captureCriticalPaymentError("[Jetons Checkout] Configuration du taux introuvable", { message: configError?.message });
      return NextResponse.json({ error: "Le tarif des jetons n'est pas configuré." }, { status: 503 });
    }

    // Prix de test (1 FCFA par jeton) SEULEMENT pour les comptes listés dans ORANGE_TEST_PRIX_USER_IDS, comparés à l'utilisateur authentifié
    // côté serveur ; rien ne vient du navigateur. Le montant enregistré dans la commande est celui-ci : le webhook vérifie le même montant.
    const montantXof = quantiteJetons * prixJetonFcfa({ userId: user.id, tarifConfigureFcfa: config.cout_jeton_fcfa });
    if (aLePrixTest(user.id)) console.info("[Jetons Checkout] Prix de test appliqué à un compte autorisé.");
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || req.headers.get("origin") || "";

    // Jeton secret propre à cette commande, placé dans l'URL de callback ; seule son empreinte est stockée. La ligne est
    // écrite avec le rôle serveur (propriété de la boutique déjà vérifiée plus haut) : montant_xof et l'empreinte ne
    // doivent jamais pouvoir être choisis par le client.
    const { jeton: jetonCallback, empreinte: empreinteCallback } = genererJetonCallback();
    const { data: transaction, error: transactionError } = await getSupabaseAdmin()
      .from("jetons_transactions")
      .insert({
        montant_xof: montantXof,
        callback_token_hash: empreinteCallback,
        store_id: storeId,
        montant: quantiteJetons,
        type: "achat",
        status: "pending",
      })
      .select()
      .single();

    if (transactionError || !transaction) {
      console.error("[Jetons Checkout] Échec création transaction :", transactionError?.message);
      captureCriticalPaymentError("[Jetons Checkout] Échec création transaction", { message: transactionError?.message });
      return NextResponse.json({ error: "Impossible de créer la transaction." }, { status: 500 });
    }

    let qrCode;
    try {
      qrCode = await genererQrCodePaiement({
        reference: transaction.id,
        montantXof,
        // Champ `name` lu par Orange seulement : court et sans accent (voir nomQrOrange) ; le libellé montré au client ne change pas.
        nom: nomQrJetons(quantiteJetons),
        validiteSecondes: QR_VALIDITE_SECONDES,
        // Retour du client sur le site avec l'identifiant de commande : la page lit l'état de la commande, elle ne crédite JAMAIS sur la
        // seule foi de ce retour (seule la confirmation auprès d'Orange, côté serveur, crédite).
        callbackSuccessUrl: `${appUrl}/premium?statut=succes&commande=${transaction.id}`,
        callbackCancelUrl: `${appUrl}/premium?statut=annule&commande=${transaction.id}`,
        callbackUrl: `${appUrl}/api/pay/jetons-webhook?t=${jetonCallback}`,
      });
    } catch (orangeError) {
      console.error("[Jetons Checkout] Échec génération QR code :", orangeError.message);
      captureCriticalPaymentError("[Jetons Checkout] Échec génération QR code", { transactionId: transaction.id, message: orangeError.message });
      // La transaction "pending" reste en base : elle n'a jamais eu de
      // provider_reference (qrId), distinguable plus tard d'un paiement
      // réellement initié mais jamais confirmé.
      // Détail technique dans les journaux ci-dessus ; l'utilisateur ne voit qu'une phrase claire.
      return NextResponse.json({ error: messageUtilisateurOrange(orangeError) }, { status: orangeError.httpStatus === 429 ? 429 : 502 });
    }

    // Forme des liens d'application renvoyés par Orange (schéma, hôte, longueur — jamais le chemin ni les paramètres) : lien web https ou lien d'application ?
    console.info("[Jetons Checkout] Liens d'application Orange : MAXIT =", formeLien(qrCode.deepLinkMaxit), "· OM =", formeLien(qrCode.deepLinkOm), "· générique =", formeLien(qrCode.deepLink));

    // Rôle serveur : le client n'a plus aucun droit d'écriture sur jetons_transactions.
    await getSupabaseAdmin().from("jetons_transactions").update({ provider_reference: qrCode.qrId }).eq("id", transaction.id);

    return NextResponse.json({
      transactionId: transaction.id,
      quantiteJetons,
      montantXof,
      qrId: qrCode.qrId,
      qrCodeBase64: qrCode.qrCodeBase64,
      deepLinkMaxit: qrCode.deepLinkMaxit,
      deepLinkOm: qrCode.deepLinkOm,
      validForSeconds: QR_VALIDITE_SECONDES,
    });
  } catch (error) {
    console.error("[Jetons Checkout API Error]", error);
    captureCriticalPaymentError("[Jetons Checkout API Error] Exception non gérée", { message: error?.message });
    return NextResponse.json({ error: "Une erreur interne est survenue lors du paiement." }, { status: 500 });
  }
}

/**
 * Statut d'une commande, interrogé par la page qui attend le paiement. Si la
 * commande est encore en attente, Orange est interrogé ; la commande n'est
 * créditée que s'il confirme le paiement (mêmes contrôles que la notification
 * et le rattrapage, jamais deux fois) et n'est jamais marquée échouée d'ici
 * (voir src/lib/suiviPaiementOrange.js).
 *
 * `?transactionId=` : cette commande. `?recent=1` : la dernière commande avec
 * QR des 15 dernières minutes du compte, ou { status: "aucune" }.
 */
export async function GET(req) {
  try {
    const { user, error: authError } = await requireUser(req);
    if (authError) return authError;

    const { allowed, error: rateError } = await checkRateLimit(user.id);
    if (!allowed) return rateError;

    const parametres = new URL(req.url).searchParams;
    const recent = parametres.get("recent") === "1";
    const transactionId = parametres.get("transactionId");
    if (!recent && !transactionId) {
      return NextResponse.json({ error: "transactionId requis." }, { status: 400 });
    }

    const authHeader = req.headers.get("authorization") || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
    const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: `Bearer ${token}` } },
    });

    let transaction;
    if (recent) {
      // Uniquement les boutiques de ce compte (la lecture RLS des boutiques actives des autres ne suffit pas).
      const { data: boutiques } = await supabase.from("marketplace_stores").select("id").eq("owner_id", user.id);
      const ids = (boutiques ?? []).map((b) => b.id);
      if (!ids.length) return NextResponse.json({ status: "aucune" });
      const { data: derniere } = await getSupabaseAdmin()
        .from("jetons_transactions")
        .select("id, status, provider_reference, store_id, montant")
        .in("store_id", ids)
        .eq("type", "achat")
        .not("provider_reference", "is", null)
        .gt("created_at", new Date(Date.now() - FENETRE_RECENTE_MS).toISOString())
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!derniere) return NextResponse.json({ status: "aucune" });
      transaction = derniere;
    } else {
      const { data, error: transactionError } = await supabase
        .from("jetons_transactions")
        .select("id, status, provider_reference, store_id, montant")
        .eq("id", transactionId)
        .single();

      if (transactionError || !data) {
        return NextResponse.json({ error: "Transaction introuvable." }, { status: 404 });
      }

      // RLS ("Un vendeur lit l'historique de sa boutique") a déjà filtré la
      // ligne ci-dessus par propriété — mais avec la clé anon+JWT, une ligne
      // invisible renvoie simplement "not found" (comportement déjà vérifié
      // par transactionError ci-dessus), donc arriver ici garantit déjà la
      // propriété. Vérification explicite tout de même, moins fragile qu'une
      // dépendance implicite à la policy pour un contrôle d'accès critique.
      const { data: store } = await supabase
        .from("marketplace_stores")
        .select("owner_id")
        .eq("id", data.store_id)
        .single();
      if (!store || store.owner_id !== user.id) {
        return NextResponse.json({ error: "Transaction introuvable." }, { status: 404 });
      }
      transaction = data;
    }

    const admin = getSupabaseAdmin();
    // Réponse « réussi » : la quantité achetée et le solde à jour, pour l'écran « Paiement validé ».
    const valide = async (suite = {}) => {
      const { data: solde } = await admin.from("jetons_boutique").select("solde_jetons").eq("store_id", transaction.store_id).maybeSingle();
      return NextResponse.json({ status: "success", transactionId: transaction.id, jetons: transaction.montant, solde: solde?.solde_jetons, ...suite });
    };

    // Déjà tranché localement (webhook déjà reçu) : pas besoin d'appeler
    // Orange à nouveau.
    if (transaction.status === "success") return valide();
    if (transaction.status !== "pending") {
      return NextResponse.json({ status: transaction.status, transactionId: transaction.id });
    }

    if (!transaction.provider_reference) {
      return NextResponse.json({ status: "pending", transactionId: transaction.id });
    }

    // Commande complète (montant figé) lue avec le rôle serveur : la propriété vient d'être vérifiée. provider_reference contient le
    // qrId, pas le transactionId Orange : la recherche se fait par NOTRE référence.
    const { data: commande } = await admin.from("jetons_transactions").select("*").eq("id", transaction.id).eq("type", "achat").maybeSingle();
    if (!commande) return NextResponse.json({ status: transaction.status });

    const suivi = await suivreCommandeEnAttente({
      admin,
      commande,
      montantXof: commande.montant_xof,
      journal: { table: "jetons_webhook_events", colonne: "jetons_transaction_id" },
      appliquer: appliquerConfirmationAchat,
    });
    if (suivi.credite) return valide({ orangeStatus: suivi.orangeStatus, paiementAnnonce: suivi.paiementAnnonce });
    return NextResponse.json({ status: "pending", transactionId: transaction.id, orangeStatus: suivi.orangeStatus, paiementAnnonce: suivi.paiementAnnonce });
  } catch (error) {
    console.error("[Jetons Status API Error]", error);
    return NextResponse.json({ error: "Une erreur interne est survenue." }, { status: 500 });
  }
}
