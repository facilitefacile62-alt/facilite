const { test, expect } = require("@playwright/test");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { creerBase } = require("./_aides/fauxSupabaseMemoire.js");

/**
 * SasPay avec un SasPay SIMULÉ (réponses au format de https://docs.saspay.me, lu le 29/12/2026) : le VRAI client (saspayApi.js) est exercé,
 * seul le réseau est remplacé. Aucun échange réel : ces tests ne remplacent pas l'essai en sandbox.
 */
const charger = {
  saspay: () => import("../../src/lib/paiement/saspay.js"),
  saspayApi: () => import("../../src/lib/paiement/saspayApi.js"),
  evaluation: () => import("../../src/lib/paiement/evaluation.js"),
  parcours: () => import("../../src/lib/paiement/parcours.js"),
  fournisseurs: () => import("../../src/lib/paiement/fournisseurs.js"),
  reglages: () => import("../../src/lib/paiement/reglagesFrais.js"),
  orange: () => import("../../src/lib/orangeMoney.js"),
};
const lire = (p) => fs.readFileSync(path.join(__dirname, "../..", p), "utf8");

const REF = "c0000000-0000-4000-8000-000000000001";
const U1 = "11111111-1111-4111-8111-111111111111";
const TOTAL = 3167; // 3 000 F de catalogue + 5,25 % de frais ajoutés
const CLE_FACTICE = "sk_test_factice_" + "z".repeat(12);
const SECRET_SIGNATURE = "secret-de-signature-simule";
const SESSION = "5e550000-0000-4000-8000-000000000001";
const TX = "7a000000-0000-4000-8000-000000000001";
const ENV_ACTIF = { PAIEMENT_FSTORE_ACTIF: "true", SASPAY_ENABLED: "true", SASPAY_BASE_URL: "https://sandbox-api.saspay.me", SASPAY_SANDBOX_SECRET_KEY: CLE_FACTICE, SASPAY_WEBHOOK_SIGNING_SECRET: SECRET_SIGNATURE };

/** Réseau SasPay simulé. `etat` pilote ce que « l'API » répond quand on redemande le statut. */
function reseauSimule() {
  const journal = { appels: [] };
  const etat = { session: "PAID", transactionId: TX, statut: "SUCCESS", debite: `${TOTAL}.00`, devise: "XOF", panne: false };
  const fetchImpl = async (url, options) => {
    journal.appels.push({ url, methode: options.method, entetes: options.headers, corps: options.body ? JSON.parse(options.body) : null });
    if (etat.panne) throw new Error("SasPay indisponible");
    const repondre = (data, status = 200) => new Response(JSON.stringify({ success: true, data }), { status });
    if (options.method === "POST") return repondre({ id: SESSION, checkout_url: "https://sandbox-checkout.saspay.me/checkout/abc", expires_at: null }, 201);
    if (url.includes("/checkout-sessions/")) return repondre({ id: SESSION, status: etat.session, transaction_id: etat.transactionId });
    return repondre({ id: etat.transactionId, status: etat.statut, requested_amount: `${TOTAL}.00`, debited_amount: etat.debite, currency: etat.devise });
  };
  return { etat, journal, fetchImpl };
}

async function fournisseurSimule(env = ENV_ACTIF) {
  const { creerFournisseurSaspay } = await charger.saspay();
  const { creerApiSaspay } = await charger.saspayApi();
  const reseau = reseauSimule();
  return { reseau, fournisseur: creerFournisseurSaspay({ api: creerApiSaspay({ fetchImpl: reseau.fetchImpl }), env }) };
}

async function contexte({ statutCommande = "en_attente" } = {}) {
  const { fournisseur, reseau } = await fournisseurSimule();
  const base = creerBase({
    tables: {
      commandes_paiement: [{ id: REF, user_id: U1, service_id: "cv-canadien", service_libelle: "CV canadien", montant_xof: 3000, frais_xof: 167, total_xof: TOTAL, devise: "XOF", fournisseur: "saspay", statut: statutCommande, livraison_statut: null, callback_token_hash: null, reference_fournisseur: SESSION, transaction_fournisseur_id: null, expire_le: null, created_at: "2026-12-29T00:00:00Z" }],
    },
    unicites: { commandes_paiement_evenements: [["idempotency_key"]], commandes_paiement: [["fournisseur", "transaction_fournisseur_id"]] },
  });
  const alertes = [];
  const dependances = { admin: base.admin, alerter: (...a) => alertes.push(a) };
  const requete = (corps, { secret = SECRET_SIGNATURE, age = 0, brutEnvoye = null } = {}) => {
    const brut = typeof corps === "string" ? corps : JSON.stringify(corps);
    const horodatage = String(Math.floor(Date.now() / 1000) - age);
    const signature = crypto.createHmac("sha256", secret).update(`${horodatage}.${brut}`).digest("hex");
    return new Request("https://exemple.test/api/pay/saspay-webhook", { method: "POST", headers: { "x-webhook-signature": signature, "x-webhook-timestamp": horodatage }, body: brutEnvoye ?? brut });
  };
  const commande = () => base.donnees.commandes_paiement[0];
  const payeeFois = () => base.journal.misesAJour.filter((m) => m.charge.statut === "payee" && m.nb > 0).length;
  const notifier = (corps, options) => fournisseur.traiterNotification(requete(corps, options), dependances);
  return { fournisseur, reseau, base, dependances, alertes, notifier, commande, payeeFois };
}
const ev = ({ event = "transaction.success", ...data } = {}) => ({ event, data: { id: TX, charged: `${TOTAL}.00`, currency: "XOF", ...data } });

test.describe("SasPay : évaluation d'une réponse du fournisseur (module pur)", () => {
  test("succès seulement si référence, montant et devise correspondent exactement ; un champ absent n'est jamais présumé conforme", async () => {
    const { evaluerReponseFournisseur } = await charger.evaluation();
    const commande = { id: REF, total_xof: TOTAL };
    const bon = { statut: "succes", reference: REF, montantXof: TOTAL, devise: "XOF", transactionId: "T1" };
    expect(evaluerReponseFournisseur(bon, commande)).toEqual({ etat: "succes", raison: "ok", transactionId: "T1" });
    expect(evaluerReponseFournisseur({ ...bon, devise: "xof" }, commande).etat).toBe("succes");
    const incoherents = [
      { ...bon, reference: "autre" }, { ...bon, reference: undefined }, { ...bon, reference: "" },
      { ...bon, montantXof: TOTAL - 1 }, { ...bon, montantXof: undefined }, { ...bon, montantXof: String(TOTAL) }, { ...bon, montantXof: TOTAL + 0.5 },
      { ...bon, devise: "USD" }, { ...bon, devise: undefined }, { ...bon, devise: null },
    ];
    for (const lu of incoherents) expect(evaluerReponseFournisseur(lu, commande).etat, JSON.stringify(lu)).toBe("incoherent");
    expect(evaluerReponseFournisseur({ statut: "echec" }, commande).etat).toBe("echec");
    expect(evaluerReponseFournisseur({ statut: "abandon" }, commande).etat).toBe("annule");
    for (const autre of ["attente", "PENDING", undefined, "", 3]) expect(evaluerReponseFournisseur({ statut: autre }, commande).etat, String(autre)).toBe("attente");
    expect(evaluerReponseFournisseur(null, commande).etat).toBe("attente");
  });
});

test.describe("SasPay : notification (webhook) signée", () => {
  test("paiement réussi : statut redemandé à l'API, commande payée à livrer, 200 ; l'événement rejoué ne paie pas deux fois", async () => {
    const c = await contexte();
    expect((await c.notifier(ev())).status).toBe(200);
    expect(c.commande()).toMatchObject({ statut: "payee", livraison_statut: "a_livrer", transaction_fournisseur_id: TX });
    expect(c.reseau.journal.appels.some((a) => a.url.endsWith(`/api/v1/payments/${TX}/verify/`))).toBe(true);
    expect((await c.notifier(ev())).status).toBe(200);
    expect(c.payeeFois()).toBe(1);
  });

  test("signature fausse, corps modifié ou horodatage de plus de 5 minutes : 401, aucun appel à SasPay, rien n'est payé", async () => {
    const c = await contexte();
    for (const options of [{ secret: "autre" }, { brutEnvoye: JSON.stringify(ev(), null, 2) }, { age: 301 }, { age: -301 }]) {
      expect((await c.notifier(ev(), options)).status, JSON.stringify(options)).toBe(401);
    }
    expect((await c.fournisseur.traiterNotification(new Request("https://exemple.test/x", { method: "POST", body: JSON.stringify(ev()) }), c.dependances)).status).toBe(401);
    expect(c.reseau.journal.appels).toHaveLength(0);
    expect(c.payeeFois()).toBe(0);
  });

  test("annoncé réussi mais non confirmé par l'API : 503 pour réessayer, puis payé une fois confirmé", async () => {
    const c = await contexte();
    c.reseau.etat.statut = "PENDING";
    expect((await c.notifier(ev())).status).toBe(503);
    expect(c.payeeFois()).toBe(0);
    c.reseau.etat.statut = "SUCCESS";
    expect((await c.notifier(ev())).status).toBe(200);
    expect(c.payeeFois()).toBe(1);
  });

  test("montant débité ou devise différents : rien n'est payé, alerte", async () => {
    for (const [cle, valeur] of [["debite", "100.00"], ["debite", "3167.50"], ["devise", "USD"]]) {
      const c = await contexte();
      c.reseau.etat[cle] = valeur;
      expect((await c.notifier(ev())).status).toBe(200);
      expect(c.payeeFois(), valeur).toBe(0);
      expect(c.alertes.length).toBeGreaterThan(0);
    }
  });

  test("échec et annulation confirmés par l'API", async () => {
    for (const [statut, event, attendu] of [["FAILED", "transaction.failed", "echouee"], ["CANCELLED", "transaction.cancelled", "annulee"]]) {
      const c = await contexte();
      c.reseau.etat.statut = statut;
      expect((await c.notifier(ev({ event }))).status).toBe(200);
      expect(c.commande().statut).toBe(attendu);
    }
  });

  test("événement non suivi : 200 sans rien faire ; transaction inconnue ou API en panne : 503", async () => {
    const c = await contexte();
    expect((await c.notifier({ event: "webhook.test", data: {} })).status).toBe(200);
    expect((await c.notifier(ev({ id: "99999999-0000-4000-8000-000000000009" }))).status).toBe(503);
    c.reseau.etat.panne = true;
    expect((await c.notifier(ev())).status).toBe(503);
    expect((await c.notifier("pas du json")).status).toBe(400);
    expect(c.payeeFois()).toBe(0);
  });
});

test.describe("SasPay : garde-fou de l'adresse", () => {
  const sandbox = { mode: "sandbox", active: true, baseUrl: "https://sandbox-api.saspay.me", cleSecrete: CLE_FACTICE };
  test("clé test + adresse de production : refusé AVANT tout appel réseau", async () => {
    const { creerApiSaspay, ErreurSasPayConfiguration } = await charger.saspayApi();
    const reseau = reseauSimule();
    const api = creerApiSaspay({ fetchImpl: reseau.fetchImpl });
    const config = { ...sandbox, baseUrl: "https://api.saspay.me" };
    await expect(api.creerPaiement({ reference: REF, montantXof: 100, devise: "XOF" }, config)).rejects.toBeInstanceOf(ErreurSasPayConfiguration);
    await expect(api.lireStatut({ reference: REF, referenceFournisseur: SESSION }, config)).rejects.toBeInstanceOf(ErreurSasPayConfiguration);
    expect(reseau.journal.appels).toHaveLength(0);
  });

  test("tout autre hôte, clé réelle en sandbox, production sans interrupteur ou avec clé test : refusés", async () => {
    const { controlerAdresse } = await charger.saspayApi();
    expect(controlerAdresse(sandbox)).toBe("https://sandbox-api.saspay.me/api/v1");
    expect(controlerAdresse({ ...sandbox, baseUrl: "https://sandbox-api.saspay.me/api/v1/" })).toBe("https://sandbox-api.saspay.me/api/v1");
    const refus = [
      { baseUrl: "http://sandbox-api.saspay.me" }, { baseUrl: "https://sandbox-api.saspay.me.pirate.test" }, { baseUrl: "https://sandbox-api.saspay.me:8443" },
      { baseUrl: "https://a@sandbox-api.saspay.me" }, { baseUrl: null }, { cleSecrete: "sk_live_factice" }, { cleSecrete: null },
      { mode: "production", active: false, baseUrl: "https://api.saspay.me", cleSecrete: "sk_live_factice" },
      { mode: "production", baseUrl: "https://api.saspay.me" },
    ];
    for (const r of refus) expect(() => controlerAdresse({ ...sandbox, ...r }), JSON.stringify(r)).toThrow();
    expect(controlerAdresse({ mode: "production", active: true, baseUrl: "https://api.saspay.me", cleSecrete: "sk_live_factice" })).toBe("https://api.saspay.me/api/v1");
  });
});

test.describe("SasPay : retour sur la page de succès sans paiement réel", () => {
  test("revenir sur l'adresse de succès ne crédite rien : la page lit l'état en base, et même une vérification serveur reste « en attente » si SasPay ne confirme pas", async () => {
    const { lireEtatCommande, oublierVerifications } = await charger.parcours();
    oublierVerifications();
    const c = await contexte();
    c.reseau.etat.session = "PENDING";
    c.reseau.etat.transactionId = null;
    const registre = { saspay: c.fournisseur };
    const retour = await lireEtatCommande({ admin: c.base.admin, userId: U1, commandeId: REF, registre });
    expect(retour.corps).toMatchObject({ statut: "en_attente", livraison: null });
    const verif = await lireEtatCommande({ admin: c.base.admin, userId: U1, commandeId: REF, verifier: true, registre, maintenant: 5_000_000 });
    expect(verif.corps.statut).toBe("en_attente");
    expect(c.payeeFois()).toBe(0);
    expect(c.commande().livraison_statut).toBeNull();
  });
});

test.describe("SasPay : création du paiement et frais", () => {
  test("le prix vient du catalogue : session créée avec le total (frais ajoutés), la commande en référence, aucun secret renvoyé", async () => {
    const { lancerCommande } = await charger.parcours();
    const { fournisseur, reseau } = await fournisseurSimule();
    const base = creerBase({ tables: { commandes_paiement: [] } });
    const r = await lancerCommande({ admin: base.admin, userId: U1, entree: { serviceId: "cv-canadien", fournisseurId: "saspay" }, env: ENV_ACTIF, registre: { saspay: fournisseur }, client: { email: "client@exemple.test", nom: "Client Essai" }, alerter: () => {} });
    expect(r.http).toBe(200);
    expect(r.corps).toMatchObject({ totalXof: 3167, urlPaiement: "https://sandbox-checkout.saspay.me/checkout/abc", fournisseur: { id: "saspay" } });
    const [ligne] = base.donnees.commandes_paiement;
    expect(ligne).toMatchObject({ montant_xof: 3000, frais_xof: 167, total_xof: 3167, devise: "XOF", fournisseur: "saspay", statut: "en_attente", reference_fournisseur: SESSION });
    expect(3167 * (1 - 0.0525)).toBeGreaterThanOrEqual(3000);
    const [appel] = reseau.journal.appels;
    expect(appel.url).toBe("https://sandbox-api.saspay.me/api/v1/checkout-sessions/");
    expect(appel.entetes.authorization).toBe(`Bearer ${CLE_FACTICE}`);
    expect(appel.corps).toMatchObject({ amount: "3167.00", currency: "XOF", country: "SN", customer_email: "client@exemple.test", customer_name: "Client Essai", fee_charge_mode: "DEDUCTED", metadata: { commande_id: ligne.id }, return_url: `https://ffacilite.com/fstore?commande=${ligne.id}` });
    expect(JSON.stringify(r.corps)).not.toContain(CLE_FACTICE);
  });

  test("réglage « frais inclus dans le prix » : le client paie le prix du catalogue, sans frais", async () => {
    const { lancerCommande } = await charger.parcours();
    const { fournisseur, reseau } = await fournisseurSimule();
    const base = creerBase({ tables: { commandes_paiement: [] } });
    const r = await lancerCommande({ admin: base.admin, userId: U1, entree: { serviceId: "cv-canadien", fournisseurId: "saspay" }, env: ENV_ACTIF, registre: { saspay: fournisseur }, reglagesFrais: { saspay: { mode: "inclus", pourcentage: 5.25 } }, alerter: () => {} });
    expect(r.corps.totalXof).toBe(3000);
    expect(reseau.journal.appels[0].corps.amount).toBe("3000.00");
  });

  test("SasPay s'ouvre seulement avec ses interrupteurs, la bonne adresse, la clé et le secret de signature ; éteint par défaut", async () => {
    const { FOURNISSEURS } = await charger.fournisseurs();
    expect(FOURNISSEURS.saspay.actif({})).toBe(false);
    expect(FOURNISSEURS.saspay.actif(ENV_ACTIF)).toBe(true);
    for (const manque of ["SASPAY_ENABLED", "SASPAY_SANDBOX_SECRET_KEY", "SASPAY_BASE_URL", "SASPAY_WEBHOOK_SIGNING_SECRET"]) expect(FOURNISSEURS.saspay.actif({ ...ENV_ACTIF, [manque]: undefined }), manque).toBe(false);
    expect(FOURNISSEURS.saspay.actif({ ...ENV_ACTIF, SASPAY_ENABLED: "TRUE" })).toBe(false);
    expect(FOURNISSEURS.saspay.actif({ ...ENV_ACTIF, SASPAY_BASE_URL: "https://api.saspay.me" })).toBe(false);
  });

  test("ni la clé SasPay ni le secret de signature ne sortent dans les journaux d'exécution pendant tout le parcours", async () => {
    const sorties = [];
    const orig = { log: console.log, info: console.info, warn: console.warn, error: console.error };
    for (const k of Object.keys(orig)) console[k] = (...a) => sorties.push(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" "));
    try {
      const c = await contexte();
      await c.notifier(ev());
      await c.notifier(ev({ charged: "1.00" }));
      await c.notifier(ev(), { secret: "invente" });
      c.reseau.etat.panne = true;
      await c.notifier(ev());
    } finally {
      Object.assign(console, orig);
    }
    const tout = sorties.join("\n");
    expect(tout.length).toBeGreaterThan(0);
    expect(tout).not.toContain(CLE_FACTICE);
    expect(tout).not.toContain(SECRET_SIGNATURE);
  });

  test("hygiène du code : la clé SasPay n'est lue que depuis l'environnement, jamais écrite ; le réseau seulement dans saspayApi.js", () => {
    for (const f of ["src/lib/paiement/saspay.js", "src/lib/paiement/saspayApi.js", "src/lib/paiement/notificationFournisseur.js", "src/app/api/pay/saspay-webhook/route.js"]) {
      const source = lire(f);
      expect(source, f).not.toMatch(/(sk_(live|test)_[A-Za-z0-9]{8,}|-----BEGIN|eyJ[A-Za-z0-9_-]{20,})/);
      if (!f.endsWith("saspayApi.js")) expect(source, f).not.toMatch(/\bfetch\b/); // tous les appels passent par saspayApi.js et son garde-fou
    }
    expect(lire("src/lib/paiement/saspay.js")).toContain("process.env");
    expect(lire("tests/security/invariants.spec.js")).toContain('"src/app/api/pay/saspay-webhook/route.js"');
  });
});

test.describe("réglages des frais modifiables sans redéployer", () => {
  test("sans table ou sans ligne : valeurs de départ ; avec lignes valides : elles l'emportent ; ligne invalide ignorée", async () => {
    const { lireReglagesFrais } = await charger.reglages();
    expect(await lireReglagesFrais(creerBase({ tables: {} }).admin)).toEqual({ "orange-direct": { mode: "inclus", pourcentage: 0 }, saspay: { mode: "ajoutes", pourcentage: 5.25 } });
    const base = creerBase({ tables: { paiement_reglages_frais: [{ fournisseur: "saspay", mode: "inclus", pourcentage: "5.25" }, { fournisseur: "orange-direct", mode: "bizarre", pourcentage: 3 }] } });
    expect(await lireReglagesFrais(base.admin)).toEqual({ "orange-direct": { mode: "inclus", pourcentage: 0 }, saspay: { mode: "inclus", pourcentage: 5.25 } });
    const casse = { from: () => ({ select: () => Promise.reject(new Error("table absente")) }) };
    expect((await lireReglagesFrais(casse)).saspay).toEqual({ mode: "ajoutes", pourcentage: 5.25 });
  });

  test("l'enregistrement refuse un moyen inconnu, un mode inconnu, un pourcentage hors limites ; accepte une règle valide", async () => {
    const { enregistrerReglageFrais, lireReglagesFrais } = await charger.reglages();
    const base = creerBase({ tables: { paiement_reglages_frais: [{ fournisseur: "saspay", mode: "ajoutes", pourcentage: 5.25 }] } });
    expect((await enregistrerReglageFrais(base.admin, "wave", { mode: "inclus", pourcentage: 1 }, "a")).ok).toBe(false);
    expect((await enregistrerReglageFrais(base.admin, "saspay", { mode: "offert", pourcentage: 1 }, "a")).ok).toBe(false);
    expect((await enregistrerReglageFrais(base.admin, "saspay", { mode: "ajoutes", pourcentage: 25 }, "a")).ok).toBe(false);
    expect((await enregistrerReglageFrais(base.admin, "saspay", { mode: "ajoutes", pourcentage: 5.255 }, "a")).ok).toBe(false);
    expect((await lireReglagesFrais(base.admin)).saspay).toEqual({ mode: "ajoutes", pourcentage: 5.25 });
    expect((await enregistrerReglageFrais(base.admin, "saspay", { mode: "inclus", pourcentage: 5.25 }, "admin-1")).ok).toBe(true);
    expect((await lireReglagesFrais(base.admin)).saspay).toEqual({ mode: "inclus", pourcentage: 5.25 });
    expect(base.donnees.paiement_reglages_frais[0].updated_by).toBe("admin-1");
  });
});
