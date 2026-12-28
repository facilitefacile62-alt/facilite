const { test, expect } = require("@playwright/test");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { creerBase } = require("./_aides/fauxSupabaseMemoire.js");

/**
 * SasPay (fournisseur de paiement, lot « SasPay ») avec un SasPay SIMULÉ.
 *
 * IMPORTANT : la documentation officielle de SasPay n'a pas pu être lue. Le simulateur ci-dessous suit le contrat NORMALISÉ de notre code
 * (src/lib/paiement/saspayApi.js), pas le format réel de SasPay. Ces tests prouvent la MÉCANIQUE (idempotence, re-vérification, montant et devise,
 * jeton, signature quand le fournisseur en documente une, retour sans paiement) ; ils ne prouvent rien sur le format des échanges avec SasPay.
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
const CLE_FACTICE = "cle-factice-de-test-" + "z".repeat(12);
const SECRET_SIGNATURE = "secret-de-signature-simule";
const ENV_ACTIF = { PAIEMENT_FSTORE_ACTIF: "true", SASPAY_ENABLED: "true", SASPAY_SANDBOX_SECRET_KEY: CLE_FACTICE, SASPAY_API_BASE_URL: "https://bac-a-sable.saspay.test" };

/** SasPay simulé. `etat` pilote ce que « l'API » répond quand on redemande le statut. */
function saspaySimule({ avecSignature = false } = {}) {
  const journal = { creations: [], lectures: 0 };
  const etat = { statut: "succes", reference: REF, montantXof: TOTAL, devise: "XOF", transactionId: "SP-TX-1" };
  const api = {
    documentee: true,
    async creerPaiement(args, config) {
      journal.creations.push({ args, config });
      return { paiementId: "sp-pay-1", urlPaiement: "https://pay.saspay.test/p/sp-pay-1", expireLe: null };
    },
    async lireStatut() {
      journal.lectures += 1;
      return { ...etat };
    },
    lireNotification(ev) {
      return { reference: ev.ref, statut: ev.etat, transactionId: ev.tx ?? null, montantXof: ev.montant, devise: ev.devise, cleIdempotence: ev.evt };
    },
    verifierSignature: avecSignature
      ? (corpsBrut, entetes) => {
          const attendue = crypto.createHmac("sha256", SECRET_SIGNATURE).update(corpsBrut).digest("hex");
          const recue = entetes.get("x-signature-simulee") || "";
          return recue.length === attendue.length && crypto.timingSafeEqual(Buffer.from(recue), Buffer.from(attendue));
        }
      : null,
  };
  return { api, etat, journal };
}

async function contexte({ statutCommande = "en_attente", avecSignature = false } = {}) {
  const { creerFournisseurSaspay } = await charger.saspay();
  const { genererJetonCallback } = await charger.orange();
  const { jeton, empreinte } = genererJetonCallback();
  const sim = saspaySimule({ avecSignature });
  const fournisseur = creerFournisseurSaspay({ api: sim.api, env: ENV_ACTIF });
  const base = creerBase({
    tables: {
      commandes_paiement: [{ id: REF, user_id: U1, service_id: "cv-canadien", service_libelle: "CV canadien", montant_xof: 3000, frais_xof: 167, total_xof: TOTAL, devise: "XOF", fournisseur: "saspay", statut: statutCommande, livraison_statut: null, callback_token_hash: empreinte, reference_fournisseur: "sp-pay-1", expire_le: null }],
    },
    unicites: { commandes_paiement_evenements: [["idempotency_key"]], commandes_paiement: [["fournisseur", "transaction_fournisseur_id"]] },
  });
  const alertes = [];
  const dependances = { admin: base.admin, alerter: (...a) => alertes.push(a) };
  const requete = (corps, { t = jeton, signer = false, entetes = {} } = {}) => {
    const brut = JSON.stringify(corps);
    const h = { "content-type": "application/json", ...entetes };
    if (signer) h["x-signature-simulee"] = crypto.createHmac("sha256", SECRET_SIGNATURE).update(brut).digest("hex");
    return new Request(`https://exemple.test/api/pay/saspay-webhook${t === null ? "" : `?t=${t}`}`, { method: "POST", headers: h, body: brut });
  };
  const commande = () => base.donnees.commandes_paiement[0];
  const payeeFois = () => base.journal.misesAJour.filter((m) => m.charge.statut === "payee" && m.nb > 0).length;
  return { fournisseur, sim, base, dependances, alertes, requete, jeton, commande, payeeFois };
}
const ev = (extra = {}) => ({ ref: REF, etat: "succes", tx: "SP-TX-1", montant: TOTAL, devise: "XOF", evt: "evt-1", ...extra });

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

test.describe("SasPay : notification (webhook) avec un SasPay simulé", () => {
  test("paiement réussi : le statut est redemandé à l'API, commande payée à livrer, une seule fois", async () => {
    const c = await contexte();
    const r = await c.fournisseur.traiterNotification(c.requete(ev()), c.dependances);
    expect(r.status).toBe(202);
    expect(c.sim.journal.lectures).toBe(1);
    expect(c.commande()).toMatchObject({ statut: "payee", livraison_statut: "a_livrer", transaction_fournisseur_id: "SP-TX-1" });
    expect(c.payeeFois()).toBe(1);
    expect(c.alertes).toHaveLength(0);
  });

  test("le webhook annonce un succès mais l'API ne le confirme pas : rien n'est payé (503 pour réessayer), journal retiré", async () => {
    const c = await contexte();
    c.sim.etat.statut = "attente";
    const r = await c.fournisseur.traiterNotification(c.requete(ev()), c.dependances);
    expect(r.status).toBe(503);
    expect(c.commande().statut).toBe("en_attente");
    expect(c.payeeFois()).toBe(0);
    expect(c.base.donnees.commandes_paiement_evenements ?? []).toHaveLength(0);
    // la relance de SasPay est traitée normalement une fois le paiement confirmé
    c.sim.etat.statut = "succes";
    expect((await c.fournisseur.traiterNotification(c.requete(ev()), c.dependances)).status).toBe(202);
    expect(c.commande().statut).toBe("payee");
  });

  test("webhook « succès » mais l'API répond « échec » : commande échouée, jamais payée", async () => {
    const c = await contexte();
    c.sim.etat.statut = "echec";
    expect((await c.fournisseur.traiterNotification(c.requete(ev()), c.dependances)).status).toBe(202);
    expect(c.commande().statut).toBe("echouee");
    expect(c.payeeFois()).toBe(0);
  });

  test("paiement échoué : commande échouée", async () => {
    const c = await contexte();
    c.sim.etat.statut = "echec";
    expect((await c.fournisseur.traiterNotification(c.requete(ev({ etat: "echec", montant: undefined })), c.dependances)).status).toBe(202);
    expect(c.commande()).toMatchObject({ statut: "echouee", livraison_statut: null });
  });

  test("paiement abandonné : commande annulée, jamais payée", async () => {
    const c = await contexte();
    c.sim.etat.statut = "abandon";
    expect((await c.fournisseur.traiterNotification(c.requete(ev({ etat: "abandon", montant: undefined })), c.dependances)).status).toBe(202);
    expect(c.commande().statut).toBe("annulee");
    expect(c.payeeFois()).toBe(0);
  });

  test("webhook reçu deux fois : un seul passage à « payée », la seconde réception n'interroge même pas l'API", async () => {
    const c = await contexte();
    expect((await c.fournisseur.traiterNotification(c.requete(ev()), c.dependances)).status).toBe(202);
    expect((await c.fournisseur.traiterNotification(c.requete(ev()), c.dependances)).status).toBe(202);
    expect(c.sim.journal.lectures).toBe(1);
    expect(c.payeeFois()).toBe(1);
    expect(c.base.donnees.commandes_paiement_evenements).toHaveLength(1);
  });

  test("même commande payée par une autre transaction : aucun second passage, paiement en double signalé et journalisé", async () => {
    const c = await contexte();
    await c.fournisseur.traiterNotification(c.requete(ev()), c.dependances);
    c.sim.etat.transactionId = "SP-TX-2";
    const r = await c.fournisseur.traiterNotification(c.requete(ev({ tx: "SP-TX-2", evt: "evt-2" })), c.dependances);
    expect(r.status).toBe(202);
    expect(c.payeeFois()).toBe(1);
    expect(c.commande().transaction_fournisseur_id).toBe("SP-TX-1");
    expect(c.base.donnees.commandes_paiement_evenements.find((l) => l.idempotency_key.endsWith("evt-2"))?.status).toBe("DOUBLE_PAIEMENT");
    expect(c.alertes.some((a) => String(a[0]).includes("Paiement en double"))).toBe(true);
  });

  test("webhook avec un mauvais montant déclaré : aucune interrogation de l'API, aucune commande payée, alerte", async () => {
    const c = await contexte();
    const r = await c.fournisseur.traiterNotification(c.requete(ev({ montant: 1 })), c.dependances);
    expect(r.status).toBe(202);
    expect(c.sim.journal.lectures).toBe(0);
    expect(c.commande().statut).toBe("en_attente");
    expect(c.payeeFois()).toBe(0);
    expect(c.alertes.some((a) => String(a[0]).includes("incohérente"))).toBe(true);
  });

  test("webhook correct mais l'API répond un autre montant ou une autre devise : rien n'est payé, alerte", async () => {
    for (const faux of [{ montantXof: 3000 }, { devise: "USD" }, { devise: undefined }, { reference: "autre-reference" }]) {
      const c = await contexte();
      Object.assign(c.sim.etat, faux);
      const r = await c.fournisseur.traiterNotification(c.requete(ev()), c.dependances);
      expect(r.status, JSON.stringify(faux)).toBe(202);
      expect(c.commande().statut, JSON.stringify(faux)).toBe("en_attente");
      expect(c.payeeFois()).toBe(0);
      expect(c.alertes.length).toBeGreaterThan(0);
    }
  });

  test("webhook avec une mauvaise devise déclarée : rien n'est payé", async () => {
    const c = await contexte();
    await c.fournisseur.traiterNotification(c.requete(ev({ devise: "USD" })), c.dependances);
    expect(c.sim.journal.lectures).toBe(0);
    expect(c.payeeFois()).toBe(0);
  });

  test("webhook falsifié : jeton faux, absent, d'une autre commande, ou référence inconnue → 404, l'API n'est jamais interrogée", async () => {
    const c = await contexte();
    for (const t of ["jeton-invente", "", "A".repeat(43), null]) {
      expect((await c.fournisseur.traiterNotification(c.requete(ev(), { t }), c.dependances)).status, `jeton ${JSON.stringify(t)}`).toBe(404);
    }
    expect((await c.fournisseur.traiterNotification(c.requete(ev({ ref: "11111111-1111-4111-8111-111111111111" })), c.dependances)).status).toBe(404);
    expect((await c.fournisseur.traiterNotification(c.requete(ev({ ref: "pas-un-uuid" })), c.dependances)).status).toBe(404);
    expect(c.sim.journal.lectures).toBe(0);
    expect(c.commande().statut).toBe("en_attente");
    expect(c.base.donnees.commandes_paiement_evenements ?? []).toHaveLength(0);
  });

  test("corps illisible : 400 sans rien toucher", async () => {
    const c = await contexte();
    const r = await c.fournisseur.traiterNotification(new Request(`https://exemple.test/api/pay/saspay-webhook?t=${c.jeton}`, { method: "POST", body: "pas du json" }), c.dependances);
    expect(r.status).toBe(400);
    expect(c.sim.journal.lectures).toBe(0);
  });

  test("quand le fournisseur documente une signature (SIMULÉE ici) : mauvaise ou absente → 401 avant tout, bonne + bon jeton → traitée", async () => {
    const c = await contexte({ avecSignature: true });
    expect((await c.fournisseur.traiterNotification(c.requete(ev(), { signer: false }), c.dependances)).status).toBe(401);
    expect((await c.fournisseur.traiterNotification(c.requete(ev(), { entetes: { "x-signature-simulee": "0".repeat(64) } }), c.dependances)).status).toBe(401);
    expect(c.sim.journal.lectures).toBe(0);
    expect(c.payeeFois()).toBe(0);
    // signature valide mais jeton faux : la signature ne remplace pas le jeton de la commande
    expect((await c.fournisseur.traiterNotification(c.requete(ev(), { signer: true, t: "jeton-invente" }), c.dependances)).status).toBe(404);
    expect((await c.fournisseur.traiterNotification(c.requete(ev(), { signer: true }), c.dependances)).status).toBe(202);
    expect(c.commande().statut).toBe("payee");
  });

  test("l'API de SasPay est indisponible : 502 pour réessayer, rien n'est payé, journal retiré", async () => {
    const c = await contexte();
    c.sim.api.lireStatut = async () => {
      throw new Error("SasPay indisponible");
    };
    const r = await c.fournisseur.traiterNotification(c.requete(ev()), c.dependances);
    expect(r.status).toBe(502);
    expect(c.payeeFois()).toBe(0);
    expect(c.base.donnees.commandes_paiement_evenements ?? []).toHaveLength(0);
  });

  test("une commande payée ne repasse jamais en « échouée » ; une commande remboursée ne repasse jamais « payée »", async () => {
    const payee = await contexte({ statutCommande: "payee" });
    payee.sim.etat.statut = "echec";
    await payee.fournisseur.traiterNotification(payee.requete(ev({ etat: "echec", evt: "e9" })), payee.dependances);
    expect(payee.commande().statut).toBe("payee");
    const remboursee = await contexte({ statutCommande: "remboursee" });
    await remboursee.fournisseur.traiterNotification(remboursee.requete(ev()), remboursee.dependances);
    expect(remboursee.commande().statut).toBe("remboursee");
  });
});

test.describe("SasPay : retour sur la page de succès sans paiement réel", () => {
  test("revenir sur l'adresse de succès ne crédite rien : la page lit l'état en base, et même une vérification serveur reste « en attente » si SasPay ne confirme pas", async () => {
    const { lireEtatCommande, oublierVerifications } = await charger.parcours();
    oublierVerifications();
    const c = await contexte();
    c.sim.etat.statut = "attente";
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
  test("le prix vient du catalogue : frais ajoutés par défaut (prix reçu en entier), référence = commande, jeton dans l'adresse de rappel", async () => {
    const { lancerCommande } = await charger.parcours();
    const sim = saspaySimule();
    const { creerFournisseurSaspay } = await charger.saspay();
    const fournisseur = creerFournisseurSaspay({ api: sim.api, env: ENV_ACTIF });
    const base = creerBase({ tables: { commandes_paiement: [] } });
    const r = await lancerCommande({ admin: base.admin, userId: U1, entree: { serviceId: "cv-canadien", fournisseurId: "saspay" }, env: ENV_ACTIF, registre: { saspay: fournisseur }, alerter: () => {} });
    expect(r.http).toBe(200);
    expect(r.corps).toMatchObject({ totalXof: 3167, urlPaiement: "https://pay.saspay.test/p/sp-pay-1", fournisseur: { id: "saspay" } });
    const [ligne] = base.donnees.commandes_paiement;
    expect(ligne).toMatchObject({ montant_xof: 3000, frais_xof: 167, total_xof: 3167, devise: "XOF", fournisseur: "saspay", statut: "en_attente", reference_fournisseur: "sp-pay-1" });
    expect(3167 * (1 - 0.0525)).toBeGreaterThanOrEqual(3000); // une fois les 5,25 % prélevés, il nous reste au moins le prix entier
    const [creation] = sim.journal.creations;
    expect(creation.args).toMatchObject({ reference: ligne.id, montantXof: 3167, devise: "XOF" });
    expect(creation.args.urlNotification).toMatch(/^https:\/\/ffacilite\.com\/api\/pay\/saspay-webhook\?t=[A-Za-z0-9_-]{40,}$/);
    expect(creation.args.urlRetour).toBe(`https://ffacilite.com/fstore?commande=${ligne.id}`);
    expect(ligne.callback_token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(r.corps)).not.toContain(new URL(creation.args.urlNotification).searchParams.get("t"));
    expect(JSON.stringify(r.corps)).not.toMatch(/callback_token_hash/);
  });

  test("réglage « frais inclus dans le prix » : le client paie le prix du catalogue, sans frais", async () => {
    const { lancerCommande } = await charger.parcours();
    const { creerFournisseurSaspay } = await charger.saspay();
    const sim = saspaySimule();
    const fournisseur = creerFournisseurSaspay({ api: sim.api, env: ENV_ACTIF });
    const base = creerBase({ tables: { commandes_paiement: [] } });
    const r = await lancerCommande({ admin: base.admin, userId: U1, entree: { serviceId: "cv-canadien", fournisseurId: "saspay" }, env: ENV_ACTIF, registre: { saspay: fournisseur }, reglagesFrais: { saspay: { mode: "inclus", pourcentage: 5.25 } }, alerter: () => {} });
    expect(r.corps.totalXof).toBe(3000);
    expect(base.donnees.commandes_paiement[0]).toMatchObject({ montant_xof: 3000, frais_xof: 0, total_xof: 3000 });
    expect(sim.journal.creations[0].args.montantXof).toBe(3000);
  });

  test("SasPay reste INACTIF tant que son client n'est pas écrit, même avec toutes les variables renseignées ; aucun appel n'est tenté", async () => {
    const { fournisseursActifs, paiementFstoreActif, FOURNISSEURS } = await charger.fournisseurs();
    const { ErreurSasPayNonDocumente } = await charger.saspayApi();
    expect(FOURNISSEURS.saspay.actif(ENV_ACTIF)).toBe(false);
    expect(fournisseursActifs(ENV_ACTIF).map((f) => f.id)).not.toContain("saspay");
    expect(paiementFstoreActif(ENV_ACTIF)).toBe(false); // aucun autre moyen de paiement configuré ici
    await expect(FOURNISSEURS.saspay.creerPaiement({ id: REF, total_xof: 3167, service_libelle: "CV" }, { urlSite: "https://ffacilite.com" })).rejects.toBeInstanceOf(ErreurSasPayNonDocumente);
  });

  test("avec un client écrit, SasPay s'ouvre seulement avec ses DEUX interrupteurs, la clé et l'adresse de base", async () => {
    const { creerFournisseurSaspay } = await charger.saspay();
    const f = creerFournisseurSaspay({ api: saspaySimule().api, env: {} });
    expect(f.actif(ENV_ACTIF)).toBe(true);
    for (const manque of ["SASPAY_ENABLED", "SASPAY_SANDBOX_SECRET_KEY", "SASPAY_API_BASE_URL"]) expect(f.actif({ ...ENV_ACTIF, [manque]: undefined }), manque).toBe(false);
    expect(f.actif({ ...ENV_ACTIF, SASPAY_ENABLED: "TRUE" })).toBe(false);
  });

  test("ni la clé SasPay ni le jeton ne sortent dans les journaux d'exécution pendant tout le parcours", async () => {
    const sorties = [];
    const orig = { log: console.log, info: console.info, warn: console.warn, error: console.error };
    for (const k of Object.keys(orig)) console[k] = (...a) => sorties.push(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" "));
    let jeton;
    try {
      const c = await contexte();
      jeton = c.jeton;
      await c.fournisseur.traiterNotification(c.requete(ev()), c.dependances);
      await c.fournisseur.traiterNotification(c.requete(ev({ montant: 1, evt: "e2" })), c.dependances);
      await c.fournisseur.traiterNotification(c.requete(ev(), { t: "jeton-invente" }), c.dependances);
      c.sim.etat.statut = "attente";
      await c.fournisseur.traiterNotification(c.requete(ev({ evt: "e3" })), c.dependances);
    } finally {
      Object.assign(console, orig);
    }
    const tout = sorties.join("\n");
    expect(tout.length).toBeGreaterThan(0);
    expect(tout).not.toContain(CLE_FACTICE);
    expect(tout).not.toContain(jeton);
    expect(tout).not.toContain("jeton-invente");
  });

  test("hygiène du code : la clé SasPay n'est lue que depuis l'environnement, jamais écrite ; aucun appel réel dans le dépôt", () => {
    for (const f of ["src/lib/paiement/saspay.js", "src/lib/paiement/saspayApi.js", "src/lib/paiement/notificationFournisseur.js", "src/app/api/pay/saspay-webhook/route.js"]) {
      const source = lire(f);
      expect(source, f).not.toMatch(/(sk_live|sk_test|-----BEGIN|eyJ[A-Za-z0-9_-]{20,})/);
      expect(source.replace(/\/\/.*$/gm, ""), f).not.toMatch(/\bfetch\s*\(/); // aucune requête réseau tant que la documentation n'est pas lue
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
