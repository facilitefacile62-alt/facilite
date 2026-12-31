const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");
const ts = require("typescript");

/**
 * Cas réel du 31/12/2026 : Orange annonce « succès », puis sa vérification répond « échec » ; la commande était classée échouée et plus
 * jamais reprise (deux paiements sans jetons). Ce qui est rejoué ici, avec une base simulée et les vraies routes : la commande reste en
 * attente, la page dit de ne pas repayer, et le crédit se fait UNE seule fois dès qu'Orange confirme.
 */
const chargerOrange = () => import("../../src/lib/orangeMoney.js");
const chargerWebhook = () => import("../../src/lib/webhookOrange.js");
const chargerCredit = () => import("../../src/lib/jetonsPaiement.js");
const chargerSuivi = () => import("../../src/lib/suiviPaiementOrange.js");
const lire = (p) => fs.readFileSync(path.join(__dirname, "../..", p), "utf8");

const REF = "2a883270-0000-4000-8000-000000000001";
const TX = "MP261231.1135.C65823";
const MOI = "11111111-1111-4111-8111-111111111111";
const HEURE = 3_600_000;

const uneCommande = (champs = {}) => ({
  id: REF,
  type: "achat",
  store_id: "boutique-1",
  montant: 10,
  montant_xof: 10,
  status: "pending",
  provider_reference: "qr-1",
  created_at: new Date(Date.now() - 60_000).toISOString(),
  ...champs,
});

/** Réponse d'Orange après recherche + statut ; `statut` est ce que dit l'API de statut (la recherche, elle, dit SUCCESS). */
const orange = (statut, champs = {}) => async () => ({
  status: statut,
  reference: REF,
  amount: { value: 10, unit: "XOF" },
  transactionId: TX,
  source: "recherche+statut",
  detail: { recherche: "SUCCESS", statut },
  ...champs,
});

/** Base en mémoire : filtres réels, clé d'événement unique, solde. */
function fauxeBase(tables) {
  const etat = { tables: { jetons_webhook_events: [], formation_redaction_cv_webhook_events: [], ...tables }, solde: 0, credits: 0 };
  const from = (table) => {
    const filtres = [];
    let action = "select";
    let charge = null;
    const executer = () => {
      const lignes = etat.tables[table] ?? (etat.tables[table] = []);
      const garde = (l) => filtres.every((f) => f(l));
      if (action === "insert") {
        if (lignes.some((l) => l.idempotency_key === charge.idempotency_key)) return { error: { code: "23505", message: "doublon" } };
        lignes.push({ ...charge });
        return { data: null, error: null };
      }
      if (action === "delete") {
        etat.tables[table] = lignes.filter((l) => !garde(l));
        return { data: null, error: null };
      }
      const cibles = lignes.filter(garde);
      if (action === "update") cibles.forEach((l) => Object.assign(l, charge));
      return { data: cibles.map((l) => ({ ...l })), count: cibles.length, error: null };
    };
    const premiere = async () => {
      const r = executer();
      return { data: r.data?.[0] ?? null, error: r.error };
    };
    const q = {
      select: () => q,
      insert: (v) => ((action = "insert"), (charge = v), q),
      update: (v) => ((action = "update"), (charge = v), q),
      delete: () => ((action = "delete"), q),
      eq: (c, v) => (filtres.push((l) => l[c] === v), q),
      in: (c, v) => (filtres.push((l) => v.includes(l[c])), q),
      lt: (c, v) => (filtres.push((l) => l[c] < v), q),
      gt: (c, v) => (filtres.push((l) => l[c] > v), q),
      not: () => q,
      ilike: (c, v) => (filtres.push((l) => String(l[c] ?? "").toLowerCase() === v.toLowerCase()), q),
      order: () => q,
      limit: () => q,
      single: premiere,
      maybeSingle: premiere,
      then: (ok, ko) => Promise.resolve(executer()).then(ok, ko),
    };
    return q;
  };
  const admin = {
    from,
    rpc: async (nom, args) => {
      if (nom === "crediter_jetons_boutique") {
        etat.solde += args.p_montant;
        etat.credits += 1;
      }
      return { error: null };
    },
  };
  const commande = () => etat.tables.jetons_transactions[0];
  return { admin, etat, commande };
}

/** La notification d'Orange, traitée comme par la route des jetons. */
async function preparerNotification(base) {
  const { genererJetonCallback } = await chargerOrange();
  const { traiterNotificationOrange } = await chargerWebhook();
  const { appliquerConfirmationAchat } = await chargerCredit();
  const { jeton, empreinte } = genererJetonCallback();
  const adaptateur = {
    nom: "Test",
    tableJournal: "jetons_webhook_events",
    trouverCommande: async () => ({ commande: { ...base.commande() }, erreur: null }),
    empreinteJeton: () => empreinte,
    montantXof: (c) => c.montant_xof,
    appliquer: (admin, c, confirmation, tx) => appliquerConfirmationAchat(admin, c, confirmation, tx),
    transactionCrediteur: async () => (base.commande().status === "success" ? base.commande().provider_reference : null),
    champsJournal: (c) => ({ jetons_transaction_id: c.id }),
  };
  const alertes = [];
  const delais = [];
  const envoyer = (statut, rechercher) =>
    traiterNotificationOrange(
      new Request(`https://exemple.test/api/pay/jetons-webhook?t=${jeton}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type: "MERCHANT_PAYMENT", reference: REF, transactionId: TX, status: statut, amount: { value: 10, unit: "XOF" } }),
      }),
      adaptateur,
      { admin: base.admin, rechercher, alerter: (...a) => alertes.push(a), attendre: async (ms) => delais.push(ms) }
    );
  return { envoyer, alertes, delais };
}

/** La page qui attend interroge le serveur. */
async function interroger(base, rechercher) {
  const { suivreCommandeEnAttente } = await chargerSuivi();
  const { appliquerConfirmationAchat } = await chargerCredit();
  return suivreCommandeEnAttente(
    { admin: base.admin, commande: { ...base.commande() }, montantXof: 10, journal: { table: "jetons_webhook_events", colonne: "jetons_transaction_id" }, appliquer: appliquerConfirmationAchat },
    { rechercher }
  );
}

test.describe("succès annoncé par Orange, vérification qui répond « échec »", () => {
  test("cas du 31/12 : jamais « échouée », la page dit de ne pas repayer, puis un seul crédit quand Orange confirme", async () => {
    const base = fauxeBase({ jetons_transactions: [uneCommande()] });
    const { envoyer, alertes, delais } = await preparerNotification(base);

    expect((await envoyer("SUCCESS", orange("FAILED"))).status).toBe(503); // Orange renverra la notification
    expect(delais).toEqual([1500, 3000]); // et on a redemandé avant de répondre
    expect(base.commande().status).toBe("pending");
    expect(base.etat.credits).toBe(0);
    expect(alertes).toHaveLength(1);
    expect(alertes[0][1]).toMatchObject({ reference: REF, transactionId: TX, annonce: "SUCCESS", verification: { recherche: "SUCCESS", statut: "FAILED" } });
    const trace = base.etat.tables.jetons_webhook_events;
    expect(trace).toHaveLength(1);
    expect(trace[0].status).toBe("SUCCESS");
    expect(trace[0].idempotency_key).toContain("#a-rejouer-");

    expect(await interroger(base, orange("FAILED"))).toMatchObject({ credite: false, paiementAnnonce: true });
    expect(base.commande().status).toBe("pending");

    expect((await envoyer("SUCCESS", orange("SUCCESS"))).status).toBe(202); // la relance n'est pas prise pour un doublon
    expect(base.commande()).toMatchObject({ status: "success", provider_reference: TX });
    expect(base.etat.solde).toBe(10);
    expect(base.etat.credits).toBe(1);
  });

  test("Orange confirme dès l'essai suivant de la même notification : crédité tout de suite", async () => {
    const base = fauxeBase({ jetons_transactions: [uneCommande()] });
    const { envoyer, alertes, delais } = await preparerNotification(base);
    const reponses = [orange("FAILED"), orange("SUCCESS")];
    expect((await envoyer("SUCCESS", () => reponses.shift()())).status).toBe(202);
    expect(delais).toEqual([1500]);
    expect(base.etat.credits).toBe(1);
    expect(alertes).toHaveLength(0);
  });

  test("sans nouvelle notification : la page crédite elle-même dès qu'Orange confirme, et la relance tardive n'ajoute rien", async () => {
    const base = fauxeBase({ jetons_transactions: [uneCommande()] });
    const { envoyer, alertes } = await preparerNotification(base);
    await envoyer("SUCCESS", orange("FAILED"));
    alertes.length = 0;

    expect(await interroger(base, orange("SUCCESS"))).toMatchObject({ credite: true });
    expect(base.commande().status).toBe("success");
    expect((await envoyer("SUCCESS", orange("SUCCESS"))).status).toBe(202);
    expect(base.etat.credits).toBe(1);
    expect(alertes).toHaveLength(0); // même transaction : pas un « paiement en double »
  });

  test("Orange indisponible pendant une notification de succès : la trace du paiement est gardée", async () => {
    const base = fauxeBase({ jetons_transactions: [uneCommande()] });
    const { envoyer } = await preparerNotification(base);
    const enPanne = async () => {
      throw new Error("Orange HS");
    };
    expect((await envoyer("SUCCESS", enPanne)).status).toBe(502);
    expect(await interroger(base, enPanne)).toMatchObject({ credite: false, paiementAnnonce: true });
  });

  test("un échec qu'Orange annonce lui-même classe bien la commande « échouée »", async () => {
    const base = fauxeBase({ jetons_transactions: [uneCommande()] });
    const { envoyer, alertes, delais } = await preparerNotification(base);
    expect((await envoyer("FAILED", orange("FAILED"))).status).toBe(202);
    expect(base.commande().status).toBe("failed");
    expect(delais).toEqual([]);
    expect(alertes).toHaveLength(0);
    expect(base.etat.credits).toBe(0);
  });

  test("une notification qui n'annonce rien de final ne classe pas la commande « échouée »", async () => {
    const base = fauxeBase({ jetons_transactions: [uneCommande()] });
    const { envoyer } = await preparerNotification(base);
    expect((await envoyer("PENDING", orange("FAILED"))).status).toBe(202);
    expect(base.commande().status).toBe("pending");
    expect(base.etat.tables.jetons_webhook_events).toHaveLength(0);
  });

  test("la page : sans paiement, rien ne change ; montant différent, aucun crédit", async () => {
    const base = fauxeBase({ jetons_transactions: [uneCommande()] });
    const rien = async () => ({ status: "NOT_FOUND", reference: REF, amount: null, transactionId: null });
    expect(await interroger(base, rien)).toEqual({ credite: false, orangeStatus: "NOT_FOUND", paiementAnnonce: false });
    expect(await interroger(base, orange("FAILED"))).toMatchObject({ credite: false, paiementAnnonce: false });
    expect(await interroger(base, orange("SUCCESS", { amount: { value: 5, unit: "XOF" } }))).toMatchObject({ credite: false, paiementAnnonce: true });
    expect(base.commande().status).toBe("pending");
    expect(base.etat.credits).toBe(0);
  });
});

/** Exécute une vraie route (TypeScript → CommonJS) avec des modules simulés. */
function route(fichier, modules) {
  const js = ts.transpileModule(lire(fichier), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const exports = {};
  new Function("require", "exports", "module", js)((nom) => modules[nom] ?? require(nom), exports, { exports });
  return exports;
}
const NEXT = { NextResponse: { json: (body, init) => ({ status: init?.status ?? 200, body }) } };
const REQUETE = (url, corps) => ({ url, json: async () => corps, headers: { get: () => "Bearer jeton" } });

async function modulesCommuns(base) {
  return {
    "next/server": NEXT,
    "@/lib/supabaseAdmin": { getSupabaseAdmin: () => base.admin },
    "@/lib/sentryAlert": { captureCriticalPaymentError: () => {} },
    "@/lib/jetonsPaiement": await chargerCredit(),
    "@/lib/formationCvPaiement": await import("../../src/lib/formationCvPaiement.js"),
    "@/lib/apiAuth": { requireUser: async () => ({ user: { id: MOI } }), checkRateLimit: async () => ({ allowed: true }) },
  };
}

test.describe("rattrapage et « Revérifier » : un échec n'est définitif qu'après 24 h", () => {
  async function rattraper(base, rechercher) {
    const { evaluerConfirmationOrange } = await chargerOrange();
    const { GET } = route("src/app/api/cron/rattrapage-achats-jetons/route.js", {
      ...(await modulesCommuns(base)),
      "@/lib/orangeMoney": { rechercherTransactionOrange: rechercher, evaluerConfirmationOrange },
      "@/lib/cronAuth": { bearerValide: () => true },
    });
    const avant = process.env.CRON_SECRET;
    process.env.CRON_SECRET = "secret-de-test";
    try {
      return (await GET(REQUETE("https://exemple.test/api/cron"))).body;
    } finally {
      if (avant === undefined) delete process.env.CRON_SECRET;
      else process.env.CRON_SECRET = avant;
    }
  }
  const ageDe = (heures) => uneCommande({ created_at: new Date(Date.now() - heures * HEURE).toISOString() });

  test("moins de 24 h : reste en attente ; plus de 24 h : échouée ; succès : créditée", async () => {
    const jeune = fauxeBase({ jetons_transactions: [ageDe(1)] });
    expect(await rattraper(jeune, orange("FAILED"))).toMatchObject({ en_attente: 1, echecs: 0, creditees: 0 });
    expect(jeune.commande().status).toBe("pending");

    const vieille = fauxeBase({ jetons_transactions: [ageDe(25)] });
    expect(await rattraper(vieille, orange("FAILED"))).toMatchObject({ echecs: 1 });
    expect(vieille.commande().status).toBe("failed");

    const oubliee = fauxeBase({ jetons_transactions: [ageDe(25)] });
    expect(await rattraper(oubliee, async () => ({ status: "NOT_FOUND" }))).toMatchObject({ expirees: 1 });
    expect(oubliee.commande().status).toBe("failed");

    const payee = fauxeBase({ jetons_transactions: [ageDe(1)] });
    expect(await rattraper(payee, orange("SUCCESS"))).toMatchObject({ creditees: 1 });
    expect(payee.etat.solde).toBe(10);
  });

  test("« Revérifier » (admin) sur une commande récente : un échec ne change rien", async () => {
    const reverifier = async (base) => {
      const { evaluerConfirmationOrange } = await chargerOrange();
      const { POST } = route("src/app/api/admin/commandes-orange/reverifier/route.js", {
        ...(await modulesCommuns(base)),
        "@/lib/rbac": { isCallerAdmin: async () => true },
        "@/lib/orangeMoney": { rechercherTransactionOrange: orange("FAILED"), evaluerConfirmationOrange, messageUtilisateurOrange: () => "erreur" },
      });
      return (await POST(REQUETE("https://exemple.test/api/admin", { type: "jetons", id: REF }))).body;
    };
    const jeune = fauxeBase({ jetons_transactions: [ageDe(1)] });
    expect(await reverifier(jeune)).toMatchObject({ resultat: "attente" });
    expect(jeune.commande().status).toBe("pending");
    const vieille = fauxeBase({ jetons_transactions: [ageDe(25)] });
    expect(await reverifier(vieille)).toMatchObject({ resultat: "echec_enregistre" });
    expect(vieille.commande().status).toBe("failed");
  });
});

test.describe("les vraies routes interrogées par les pages", () => {
  const suiviAvec = async (rechercher, references) => {
    const reel = await chargerSuivi();
    return {
      suivreCommandeEnAttente: (args) =>
        reel.suivreCommandeEnAttente(args, {
          rechercher: async (q) => {
            references.push(q.reference);
            return rechercher(q);
          },
        }),
    };
  };
  async function modulesPage(base, rechercher, references) {
    return {
      ...(await modulesCommuns(base)),
      "@supabase/supabase-js": { createClient: () => base.admin },
      "@/lib/env": { SUPABASE_URL: "http://base.test", SUPABASE_ANON_KEY: "cle-test" },
      "@/lib/orangeMoneyActif": { orangeMoneyActif: () => true },
      "@/lib/ouvertureAppPaiement": { formeLien: () => "-" },
      "@/lib/orangeOuverture": { peutPayerOrange: () => true, MESSAGE_ORANGE_FERME: "" },
      "@/lib/prixTestOrange": await import("../../src/lib/prixTestOrange.js"),
      "@/lib/requeteApplication": await import("../../src/lib/requeteApplication.js"),
      "@/lib/orangeMoney": {},
      "@/lib/suiviPaiementOrange": await suiviAvec(rechercher, references),
    };
  }

  test("jetons : la page reçoit « success » et le solde est crédité ; « pending » avec paiement annoncé sinon", async () => {
    const tables = () => ({ jetons_transactions: [uneCommande()], marketplace_stores: [{ id: "boutique-1", owner_id: MOI }] });
    const appeler = async (base, rechercher) => {
      const { GET } = route("src/app/api/pay/jetons-checkout/route.js", await modulesPage(base, rechercher, []));
      return (await GET(REQUETE(`https://exemple.test/api/pay/jetons-checkout?transactionId=${REF}`))).body;
    };
    const payee = fauxeBase(tables());
    expect(await appeler(payee, orange("SUCCESS"))).toEqual({ status: "success", transactionId: REF, jetons: 10, orangeStatus: "SUCCESS", paiementAnnonce: true });
    expect(payee.etat.solde).toBe(10);

    const enCours = fauxeBase({ ...tables(), jetons_webhook_events: [{ idempotency_key: "k", jetons_transaction_id: REF, status: "SUCCESS" }] });
    expect(await appeler(enCours, orange("FAILED"))).toEqual({ status: "pending", transactionId: REF, orangeStatus: "FAILED", paiementAnnonce: true });
    expect(enCours.commande().status).toBe("pending");
  });

  test("formation CV : la recherche porte bien la référence de l'inscription, validée une fois confirmée", async () => {
    const base = fauxeBase({ formation_redaction_cv_inscriptions: [{ id: REF, user_id: MOI, paye: false, provider_reference: "qr-2", certifie: false }] });
    const references = [];
    const confirme = orange("SUCCESS", { amount: { value: 15000, unit: "XOF" } });
    const { GET } = route("src/app/api/pay/formation-cv-checkout/route.js", await modulesPage(base, confirme, references));
    expect((await GET(REQUETE("https://exemple.test/api/pay/formation-cv-checkout"))).body).toMatchObject({ status: "success", certifie: false, prixXof: 15000 });
    expect(references).toEqual([REF]);
    expect(base.etat.tables.formation_redaction_cv_inscriptions[0].paye).toBe(true);
  });
});

test.describe("tout en même temps", () => {
  test("notification, page, rattrapage et « Revérifier » au même instant : un seul crédit", async () => {
    const base = fauxeBase({ jetons_transactions: [uneCommande({ created_at: new Date(Date.now() - HEURE).toISOString() })] });
    // Aucun des quatre ne reçoit la réponse d'Orange avant que tous l'aient demandée : chacun a donc lu la commande encore « en attente ».
    let demandes = 0;
    let ouvrir;
    const porte = new Promise((ok) => (ouvrir = ok));
    const ensemble = async () => {
      demandes += 1;
      if (demandes === 4) ouvrir();
      await porte;
      return orange("SUCCESS")();
    };
    const { evaluerConfirmationOrange } = await chargerOrange();
    const communs = await modulesCommuns(base);
    const cron = route("src/app/api/cron/rattrapage-achats-jetons/route.js", {
      ...communs,
      "@/lib/orangeMoney": { rechercherTransactionOrange: ensemble, evaluerConfirmationOrange },
      "@/lib/cronAuth": { bearerValide: () => true },
    });
    const reverifier = route("src/app/api/admin/commandes-orange/reverifier/route.js", {
      ...communs,
      "@/lib/rbac": { isCallerAdmin: async () => true },
      "@/lib/orangeMoney": { rechercherTransactionOrange: ensemble, evaluerConfirmationOrange, messageUtilisateurOrange: () => "erreur" },
    });
    const { envoyer, alertes } = await preparerNotification(base);

    const avant = process.env.CRON_SECRET;
    process.env.CRON_SECRET = "secret-de-test";
    try {
      const [notification, page] = await Promise.all([
        envoyer("SUCCESS", ensemble),
        interroger(base, ensemble),
        cron.GET(REQUETE("https://exemple.test/api/cron")),
        reverifier.POST(REQUETE("https://exemple.test/api/admin", { type: "jetons", id: REF })),
      ]);
      expect(notification.status).toBe(202);
      expect(page.credite).toBe(true);
    } finally {
      if (avant === undefined) delete process.env.CRON_SECRET;
      else process.env.CRON_SECRET = avant;
    }
    expect(demandes).toBe(4);
    expect(base.etat.credits).toBe(1);
    expect(base.etat.solde).toBe(10);
    expect(base.commande()).toMatchObject({ status: "success", provider_reference: TX });
    expect(alertes).toHaveLength(0); // le même paiement vu quatre fois n'est pas un « paiement en double »
  });
});

test.describe("les deux pages", () => {
  for (const fichier of ["src/app/premium/PremiumClient.jsx", "src/app/formation-redaction-cv/FormationRedactionCvClient.jsx"]) {
    test(`${fichier} : un paiement annoncé remplace le QR par « confirmation en cours »`, () => {
      const s = lire(fichier);
      expect(s).toContain("statusData.paiementAnnonce");
      expect(s).toContain("setConfirmationEnCours(true)");
      expect(s).toContain("confirmationEnCours={confirmationEnCours}");
    });
  }

  test("retour après paiement : « ne payez pas une deuxième fois », puis « Paiement validé » ; aucun bouton de paiement sur ces écrans", () => {
    const ecrans = lire("src/components/EcransPaiement.jsx");
    expect(ecrans).toContain("Paiement en cours de confirmation");
    expect(ecrans).toContain("Ne payez pas une deuxième fois.");
    expect(ecrans).toContain("Paiement validé ✓");
    expect(ecrans).not.toMatch(/onClick|fetch\(|<button|qrCodeBase64|data:image/); // ni bouton ni QR dans ces écrans
    for (const f of ["src/app/premium/PremiumClient.jsx", "src/app/formation-redaction-cv/FormationRedactionCvClient.jsx"]) {
      expect(lire(f)).toContain("<PaiementAConfirmer");
      expect(lire(f)).toContain("<PaiementValide");
    }
  });
});
