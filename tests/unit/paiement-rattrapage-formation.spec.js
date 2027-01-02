const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");
const ts = require("typescript");

/**
 * Rattrapage de la formation CV : un paiement qu'Orange n'a pas signalé est retrouvé et validé une seule fois, avec les mêmes conditions que le
 * webhook. Base et Orange simulés.
 */
const ID = "3cdaa6af-0000-4000-8000-000000000001";
const CLIENT = "11111111-1111-4111-8111-111111111111";
const ADMIN = "99999999-9999-4999-8999-999999999999";
const HEURE = 3_600_000;

const ilYA = (ms) => new Date(Date.now() - ms).toISOString();
const inscription = (champs = {}) => ({ id: ID, user_id: CLIENT, paye: false, montant_xof: 15000, provider_reference: "qr-1", updated_at: ilYA(HEURE), ...champs });
const orange = (champs = {}) => async ({ reference }) => ({ status: "SUCCESS", reference, amount: { value: 15000, unit: "XOF" }, transactionId: "MP-1", ...champs });

function base(inscriptions) {
  const etat = { tables: { formation_redaction_cv_inscriptions: inscriptions, jetons_transactions: [], user_roles: [{ user_id: ADMIN, role: "admin" }], notifications: [], push_tokens: [] } };
  const from = (table) => {
    const filtres = [];
    let action = "select";
    let charge = null;
    const executer = () => {
      const lignes = etat.tables[table] ?? (etat.tables[table] = []);
      if (action === "insert") {
        lignes.push({ created_at: new Date().toISOString(), is_read: false, ...charge });
        return { data: null, error: null };
      }
      const cibles = lignes.filter((l) => filtres.every((f) => f(l)));
      if (action === "update") cibles.forEach((l) => Object.assign(l, charge));
      return { data: cibles.map((l) => ({ ...l })), error: null };
    };
    const q = {
      select: () => q,
      insert: (v) => ((action = "insert"), (charge = v), q),
      update: (v) => ((action = "update"), (charge = v), q),
      eq: (c, v) => (filtres.push((l) => l[c] === v), q),
      lt: (c, v) => (filtres.push((l) => l[c] < v), q),
      gt: (c, v) => (filtres.push((l) => l[c] > v), q),
      not: (c) => (filtres.push((l) => l[c] != null), q),
      order: () => q,
      limit: () => q,
      then: (ok, ko) => Promise.resolve(executer()).then(ok, ko),
    };
    return q;
  };
  return { etat, admin: { from }, ligne: () => etat.tables.formation_redaction_cv_inscriptions[0] };
}

const charger = () => import("../../src/lib/formationCvPaiement.js");
const passer = async (b, rechercher, options = {}) => {
  const { rattraperInscriptions } = await charger();
  const alertes = [];
  const bilan = await rattraperInscriptions(b.admin, { avant: ilYA(20 * 60_000), rechercher, alerter: (...a) => alertes.push(a), ...options });
  return { bilan, alertes };
};

test("paiement jamais signalé par Orange : validé une seule fois", async () => {
  const b = base([inscription()]);
  expect((await passer(b, orange())).bilan).toEqual({ examinees: 1, validees: 1, en_attente: 0, incoherentes: 0, erreurs: 0 });
  expect(b.ligne()).toMatchObject({ paye: true, orange_transaction_id: "MP-1" });
  expect((await passer(b, orange())).bilan).toMatchObject({ examinees: 0, validees: 0 });
});

test("QR trop récent, trop ancien, jamais créé, ou déjà payé : non examiné", async () => {
  for (const champs of [{ updated_at: ilYA(60_000) }, { updated_at: ilYA(50 * HEURE) }, { provider_reference: null }, { paye: true }]) {
    let appels = 0;
    const b = base([inscription(champs)]);
    const { bilan } = await passer(b, async () => ((appels += 1), {}));
    expect(bilan.examinees).toBe(0);
    expect(appels).toBe(0);
  }
});

test("rien chez Orange, paiement échoué ou Orange en panne : rien n'est validé", async () => {
  for (const [rechercher, attendu] of [
    [async () => ({ status: "NOT_FOUND" }), { en_attente: 1 }],
    [orange({ status: "FAILED" }), { en_attente: 1 }],
    [async () => { throw new Error("Orange HS"); }, { erreurs: 1 }],
  ]) {
    const b = base([inscription()]);
    expect((await passer(b, rechercher)).bilan).toMatchObject({ validees: 0, ...attendu });
    expect(b.ligne().paye).toBe(false);
  }
});

test("montant différent : jamais validé, alerte", async () => {
  const b = base([inscription()]);
  const { bilan, alertes } = await passer(b, orange({ amount: { value: 10, unit: "XOF" } }));
  expect(bilan).toMatchObject({ validees: 0, incoherentes: 1 });
  expect(b.ligne().paye).toBe(false);
  expect(alertes).toHaveLength(1);
});

test("temps écoulé : le reste attend le passage suivant", async () => {
  const b = base([inscription()]);
  expect((await passer(b, orange(), { echeance: Date.now() - 1 })).bilan).toMatchObject({ examinees: 0 });
});

test("la route du rattrapage traite la formation et le dit dans son bilan", async () => {
  const b = base([inscription()]);
  const formation = await charger();
  const jetons = await import("../../src/lib/jetonsPaiement.js");
  const { evaluerConfirmationOrange } = await import("../../src/lib/orangeMoney.js");
  const modules = {
    "next/server": { NextResponse: { json: (body, init) => ({ status: init?.status ?? 200, body }) } },
    "@/lib/supabaseAdmin": { getSupabaseAdmin: () => b.admin },
    "@/lib/sentryAlert": { captureCriticalPaymentError: () => {} },
    "@/lib/jetonsPaiement": jetons,
    "@/lib/formationCvPaiement": formation,
    "@/lib/orangeMoney": { rechercherTransactionOrange: orange(), evaluerConfirmationOrange },
    "@/lib/cronAuth": { bearerValide: () => true },
  };
  const source = fs.readFileSync(path.join(__dirname, "../..", "src/app/api/cron/rattrapage-achats-jetons/route.js"), "utf8");
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const exports = {};
  new Function("require", "exports", "module", js)((nom) => modules[nom] ?? require(nom), exports, { exports });

  const avant = process.env.CRON_SECRET;
  process.env.CRON_SECRET = "secret-de-test";
  try {
    const reponse = await exports.GET({ headers: { get: () => "Bearer x" } });
    expect(reponse.body).toMatchObject({ examinees: 0, formation: { examinees: 1, validees: 1 } });
    expect(b.ligne().paye).toBe(true);
  } finally {
    if (avant === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = avant;
  }
});
