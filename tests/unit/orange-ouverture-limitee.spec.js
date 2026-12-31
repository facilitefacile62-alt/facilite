const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");
const ts = require("typescript");

/**
 * Essai réel du paiement Orange : tant que ORANGE_TEST_PRIX_USER_IDS existe, seuls ses comptes peuvent créer un paiement.
 * Les DEUX vraies routes sont exécutées ; base, connexion et Orange sont simulés (aucun appel réseau).
 */
const MOI = "11111111-1111-4111-8111-111111111111";
const AUTRE = "22222222-2222-4222-8222-222222222222";
const BOUTIQUE = "33333333-3333-4333-8333-333333333333";
const REFUS = "Le paiement Orange Money n'est pas encore ouvert.";
const ROUTES = ["jetons-checkout", "formation-cv-checkout"];

function transpiler(fichier, modules) {
  const source = fs.readFileSync(path.join(__dirname, "../..", fichier), "utf8");
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const exports = {};
  new Function("require", "exports", "module", js)((nom) => modules[nom] ?? require(nom), exports, { exports });
  return exports;
}
const reglePaiement = () => transpiler("src/lib/orangeOuverture.js", { "./prixTestOrange.js": transpiler("src/lib/prixTestOrange.js", {}) });

async function payer(route, userId) {
  const trace = { ecritures: [], qr: [] };
  const lignes = { marketplace_stores: { id: BOUTIQUE, owner_id: userId }, jetons_config: { cout_jeton_fcfa: 100 }, jetons_transactions: { id: "commande" }, formation_redaction_cv_inscriptions: { id: "inscription" } };
  const base = {
    from(table) {
      const q = {
        select: () => q, eq: () => q, not: () => q, gt: () => q,
        insert: (v) => (trace.ecritures.push(table), q),
        update: (v) => (trace.ecritures.push(table), q),
        single: async () => ({ data: lignes[table], error: null }),
        maybeSingle: async () => ({ data: null, error: null }),
        then: (ok, ko) => Promise.resolve({ data: null, error: null, count: 0 }).then(ok, ko),
      };
      return q;
    },
  };
  const { POST } = transpiler(`src/app/api/pay/${route}/route.js`, {
    "next/server": { NextResponse: { json: (body, init) => ({ status: init?.status ?? 200, body }) } },
    "@/lib/orangeMoneyActif": { orangeMoneyActif: () => true },
    "@/lib/ouvertureAppPaiement": { formeLien: () => "-" },
    "@supabase/supabase-js": { createClient: () => base },
    "@/lib/apiAuth": { requireUser: async () => ({ user: { id: userId } }), checkRateLimit: async () => ({ allowed: true }) },
    "@/lib/env": { SUPABASE_URL: "http://base.test", SUPABASE_ANON_KEY: "cle-test" },
    "@/lib/supabaseAdmin": { getSupabaseAdmin: () => base },
    "@/lib/sentryAlert": { captureCriticalPaymentError: () => {} },
    "@/lib/formationCvPaiement": transpiler("src/lib/formationCvPaiement.js", { "./prixTestOrange.js": transpiler("src/lib/prixTestOrange.js", {}) }),
    "@/lib/requeteApplication": transpiler("src/lib/requeteApplication.js", {}),
    "@/lib/jetonsPaiement": { appliquerConfirmationAchat: async () => ({}) },
    "@/lib/suiviPaiementOrange": { suivreCommandeEnAttente: async () => ({}) },
    "@/lib/prixTestOrange": transpiler("src/lib/prixTestOrange.js", {}),
    "@/lib/orangeOuverture": reglePaiement(),
    "@/lib/orangeMoney": {
      genererJetonCallback: () => ({ jeton: "j", empreinte: "e" }),
      genererQrCodePaiement: async (p) => (trace.qr.push(p), { qrId: "qr" }),
      nomQrJetons: () => "Jetons", NOM_QR_FORMATION_CV: "Formation", QR_VALIDITE_SECONDES: 300,
      rechercherTransactionOrange: async () => ({}), messageUtilisateurOrange: () => "erreur",
    },
  });
  const reponse = await POST({ json: async () => ({ storeId: BOUTIQUE, quantiteJetons: 10 }), headers: { get: () => null } });
  return { ...reponse, ...trace };
}

async function avecListe(valeur, action) {
  const avant = process.env.ORANGE_TEST_PRIX_USER_IDS;
  if (valeur === undefined) delete process.env.ORANGE_TEST_PRIX_USER_IDS;
  else process.env.ORANGE_TEST_PRIX_USER_IDS = valeur;
  try {
    return await action();
  } finally {
    if (avant === undefined) delete process.env.ORANGE_TEST_PRIX_USER_IDS;
    else process.env.ORANGE_TEST_PRIX_USER_IDS = avant;
  }
}

test("un compte HORS de la liste est refusé, sans écriture ni appel à Orange", async () => {
  await avecListe(MOI, async () => {
    for (const route of ROUTES) {
      const r = await payer(route, AUTRE);
      expect([r.status, r.body.error]).toEqual([403, REFUS]);
      expect(r.ecritures).toEqual([]);
      expect(r.qr).toEqual([]);
    }
  });
});

test("le compte DE la liste passe et obtient son QR (jetons et formation au prix de test)", async () => {
  await avecListe(`${MOI}, ${BOUTIQUE}`, async () => {
    for (const route of ROUTES) {
      const r = await payer(route, MOI);
      expect([r.status, r.body.qrId]).toEqual([200, "qr"]);
      expect(r.qr).toHaveLength(1);
      expect(r.qr[0].montantXof).toBe(10); // 10 jetons à 1 F ; formation à 10 F
    }
  });
});

test("liste vide ou mal écrite : personne ne paie, même le compte qu'elle contient", async () => {
  for (const liste of ["", "   ", "pas-un-identifiant", `"${MOI}"`, `${MOI}, erreur`, `${MOI}x`]) {
    await avecListe(liste, async () => {
      for (const route of ROUTES) {
        const r = await payer(route, MOI);
        expect([liste, r.status, r.body.error]).toEqual([liste, 403, REFUS]);
        expect(r.qr).toEqual([]);
      }
    });
  }
});

test("variable supprimée : tout compte connecté peut payer, au prix normal", async () => {
  await avecListe(undefined, async () => {
    const r = await payer("jetons-checkout", AUTRE);
    expect(r.status).toBe(200);
    expect(r.qr[0].montantXof).toBe(1000);
    const formation = await payer("formation-cv-checkout", AUTRE);
    expect(formation.status).toBe(200);
    expect(formation.qr[0].montantXof).toBe(15000);
  });
});
