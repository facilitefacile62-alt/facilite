import crypto from "crypto";

// Client de l'API SasPay (https://docs.saspay.me, spécification /api-reference/openapi.json, lue le 29/12/2026). SERVEUR seulement.
//
// C'est l'ADRESSE DE BASE qui décide test ou argent réel (pas le préfixe de la clé) : tout appel passe par controlerAdresse(), qui refuse
// tout autre hôte que sandbox-api.saspay.me tant que SASPAY_MODE n'est pas « production » ET SASPAY_ENABLED « true ». Aucune clé, aucun
// secret et aucun corps de réponse n'est écrit dans les journaux ni dans un message d'erreur.

export const HOTES_SASPAY = Object.freeze({
  sandbox: Object.freeze({ api: "sandbox-api.saspay.me", paiement: "sandbox-checkout.saspay.me" }),
  production: Object.freeze({ api: "api.saspay.me", paiement: "pay.saspay.me" }),
});
export const TOLERANCE_HORODATAGE_S = 5 * 60;
const DELAI_MS = 15_000;

export class ErreurSasPayConfiguration extends Error {
  constructor(motif) {
    super(`Configuration SasPay refusée : ${motif}.`);
    this.name = "ErreurSasPayConfiguration";
  }
}

/** Retourne l'adresse de l'API à utiliser, ou lève ErreurSasPayConfiguration. Ne fait aucun appel réseau. */
export function controlerAdresse(config) {
  const production = config?.mode === "production" && config?.active === true;
  const hotes = production ? HOTES_SASPAY.production : HOTES_SASPAY.sandbox;
  let url;
  try {
    url = new URL(String(config?.baseUrl || ""));
  } catch {
    throw new ErreurSasPayConfiguration("adresse de base absente ou illisible");
  }
  const chemin = url.pathname.replace(/\/+$/, "");
  if (url.protocol !== "https:" || url.hostname !== hotes.api || url.port || url.username || url.password || url.search || (chemin !== "" && chemin !== "/api/v1")) {
    throw new ErreurSasPayConfiguration(`seule l'adresse https://${hotes.api} est permise en mode ${production ? "production" : "sandbox"}`);
  }
  const cle = String(config?.cleSecrete || "");
  if (!cle) throw new ErreurSasPayConfiguration("clé secrète absente");
  if (!production && cle.startsWith("sk_live_")) throw new ErreurSasPayConfiguration("une clé réelle (sk_live_) n'est pas permise en sandbox");
  if (production && !cle.startsWith("sk_live_")) throw new ErreurSasPayConfiguration("la production exige une clé sk_live_");
  return `https://${hotes.api}/api/v1`;
}

async function appeler(config, methode, chemin, corps, fetchImpl) {
  const base = controlerAdresse(config); // AVANT tout envoi de la clé
  const reponse = await (fetchImpl ?? fetch)(`${base}${chemin}`, {
    method: methode,
    headers: { authorization: `Bearer ${config.cleSecrete}`, "content-type": "application/json", accept: "application/json" },
    ...(corps ? { body: JSON.stringify(corps) } : {}),
    redirect: "error", // la clé ne suit jamais une redirection
    signal: AbortSignal.timeout(DELAI_MS),
  });
  const json = await reponse.json().catch(() => null);
  if (!reponse.ok || !json || json.success === false) {
    const erreur = new Error(`SasPay ${methode} ${chemin.split("/")[1]} : HTTP ${reponse.status}${json?.error?.code ? ` (${String(json.error.code).slice(0, 60)})` : ""}`);
    erreur.httpStatus = reponse.status;
    throw erreur;
  }
  // Réponses enveloppées { success, data } ; la spécification montre aussi des exemples sans enveloppe.
  return json.data && typeof json.data === "object" ? json.data : json;
}

/** « 3167.00 » → 3167. Un montant absent, illisible ou avec des centimes n'est jamais présumé conforme. */
export function montantEntier(valeur) {
  if (typeof valeur !== "string" && typeof valeur !== "number") return undefined;
  if (!/^\d+(\.0+)?$/.test(String(valeur))) return undefined;
  return Number(valeur);
}

const STATUTS = Object.freeze({ SUCCESS: "succes", FAILED: "echec", CANCELLED: "abandon" });
const EVENEMENTS = Object.freeze({ "transaction.success": "succes", "transaction.failed": "echec", "transaction.cancelled": "abandon" });
const IDENTIFIANT = /^[A-Za-z0-9-]{8,64}$/;

export function creerApiSaspay({ fetchImpl } = {}) {
  /** État d'une session de paiement : { statut, transactionId }. */
  async function lireSession(sessionId, config) {
    if (!IDENTIFIANT.test(String(sessionId))) throw new Error("Identifiant de session SasPay invalide.");
    const s = await appeler(config, "GET", `/checkout-sessions/${sessionId}/status/`, null, fetchImpl);
    return { statut: String(s.status || ""), transactionId: s.transaction_id ? String(s.transaction_id) : null };
  }

  return {
    documentee: true,
    lireSession,

    /**
     * Crée une session de paiement hébergée. Pas d'Idempotency-Key sur ce point d'accès : une commande = un appel. La personne choisit
     * son réseau (Wave wave_sn, Orange Money orange_sn) sur la page de SasPay. « DEDUCTED » : le client paie exactement le total affiché.
     */
    async creerPaiement({ reference, montantXof, devise, libelle, urlRetour, client }, config) {
      const session = await appeler(config, "POST", "/checkout-sessions/", {
        amount: `${montantXof}.00`,
        currency: devise,
        country: "SN",
        description: String(libelle || "Service FFacilite").slice(0, 200),
        customer_email: client?.email || "clients@ffacilite.com",
        customer_name: String(client?.nom || "Client FFacilite").slice(0, 100),
        return_url: urlRetour,
        metadata: { commande_id: reference },
        fee_charge_mode: "DEDUCTED",
      }, fetchImpl);
      const hotePaiement = (config.mode === "production" && config.active ? HOTES_SASPAY.production : HOTES_SASPAY.sandbox).paiement;
      let url;
      try {
        url = new URL(session.checkout_url);
      } catch {
        url = null;
      }
      if (!session.id || url?.protocol !== "https:" || url.hostname !== hotePaiement) throw new Error("Réponse SasPay inattendue : adresse de paiement refusée.");
      return { paiementId: String(session.id), urlPaiement: url.href, expireLe: session.expires_at ?? null };
    },

    /** Statut réel : session → transaction → /payments/{id}/verify/. Le montant retenu est celui DÉBITÉ au client. */
    async lireStatut({ reference, referenceFournisseur }, config) {
      if (!referenceFournisseur) return { statut: "attente", reference };
      const session = await lireSession(referenceFournisseur, config);
      if (!session.transactionId) return { statut: ["CANCELLED", "EXPIRED"].includes(session.statut) ? "abandon" : "attente", reference };
      if (!IDENTIFIANT.test(session.transactionId)) throw new Error("Identifiant de transaction SasPay invalide.");
      const t = await appeler(config, "GET", `/payments/${session.transactionId}/verify/`, null, fetchImpl);
      return { statut: STATUTS[t.status] ?? "attente", reference, montantXof: montantEntier(t.debited_amount), devise: t.currency, transactionId: session.transactionId };
    },

    lireNotification(evenement) {
      const statut = EVENEMENTS[evenement?.event];
      const id = evenement?.data?.id;
      if (!statut || typeof id !== "string" || !IDENTIFIANT.test(id)) return null;
      return { statut, transactionId: id, montantXof: montantEntier(evenement.data.charged), devise: evenement.data.currency };
    },

    /** HMAC-SHA256 (hexadécimal) de « {horodatage}.{corps brut} », comparé en temps constant ; horodatage de moins de 5 minutes. */
    verifierSignature(corpsBrut, entetes, config, maintenant = Date.now()) {
      const secret = config?.secretSignature;
      const signature = String(entetes.get("x-webhook-signature") || "");
      const horodatage = String(entetes.get("x-webhook-timestamp") || "");
      if (!secret || !/^[0-9a-f]{64}$/i.test(signature) || !/^\d{9,11}$/.test(horodatage)) return false;
      if (Math.abs(maintenant / 1000 - Number(horodatage)) > TOLERANCE_HORODATAGE_S) return false;
      const attendue = crypto.createHmac("sha256", secret).update(`${horodatage}.${corpsBrut}`).digest();
      return crypto.timingSafeEqual(attendue, Buffer.from(signature, "hex"));
    },
  };
}

export const saspayApi = creerApiSaspay();
