const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");
const ts = require("typescript");

/**
 * Essai réel de la formation CV à 10 F pour les seuls comptes de ORANGE_TEST_PRIX_USER_IDS (15 000 F pour tous les autres), blocage des
 * paiements venant de l'application, et confirmation du montant réellement demandé. Vraies routes ; base et Orange simulés.
 */
const lire = (p) => fs.readFileSync(path.join(__dirname, "../..", p), "utf8");
const MOI = "11111111-1111-4111-8111-111111111111";
const AUTRE = "22222222-2222-4222-8222-222222222222";
const INSCRIPTION = "44444444-4444-4444-8444-444444444444";
const TABLE = "formation_redaction_cv_inscriptions";
const JOURNAL = "formation_redaction_cv_webhook_events";

const chargerPrix = () => import("../../src/lib/prixTestOrange.js");
const chargerFormation = () => import("../../src/lib/formationCvPaiement.js");
const chargerOrange = () => import("../../src/lib/orangeMoney.js");

function route(fichier, modules) {
  const js = ts.transpileModule(lire(fichier), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const exports = {};
  new Function("require", "exports", "module", js)((nom) => modules[nom] ?? require(nom), exports, { exports });
  return exports;
}

/** Base en mémoire avec filtres réels ; garde la trace des écritures. */
function fauxeBase(tables = {}) {
  const etat = { tables: { [TABLE]: [], [JOURNAL]: [], ...tables }, ecritures: [] };
  const from = (table) => {
    const filtres = [];
    let action = "select";
    let charge = null;
    const executer = () => {
      const lignes = etat.tables[table] ?? (etat.tables[table] = []);
      if (action === "insert") {
        if (charge.idempotency_key && lignes.some((l) => l.idempotency_key === charge.idempotency_key)) return { error: { code: "23505" } };
        const ligne = { id: INSCRIPTION, ...charge };
        lignes.push(ligne);
        etat.ecritures.push({ table, action, charge });
        return { data: [{ ...ligne }], error: null };
      }
      const cibles = lignes.filter((l) => filtres.every((f) => f(l)));
      if (action === "delete") {
        etat.tables[table] = lignes.filter((l) => !cibles.includes(l));
        return { data: null, error: null };
      }
      if (action === "update") {
        cibles.forEach((l) => Object.assign(l, charge));
        etat.ecritures.push({ table, action, charge });
      }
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
      gt: (c, v) => (filtres.push((l) => l[c] > v), q),
      ilike: (c, v) => (filtres.push((l) => String(l[c] ?? "").toLowerCase() === v.toLowerCase()), q),
      single: premiere,
      maybeSingle: premiere,
      then: (ok, ko) => Promise.resolve(executer()).then(ok, ko),
    };
    return q;
  };
  return { admin: { from }, etat, inscription: () => etat.tables[TABLE][0] };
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

const NEXT = { NextResponse: { json: (body, init) => ({ status: init?.status ?? 200, body }) } };

async function checkout(base, userId, qr) {
  const { peutPayerOrange, MESSAGE_ORANGE_FERME } = await import("../../src/lib/orangeOuverture.js");
  return route("src/app/api/pay/formation-cv-checkout/route.js", {
    "next/server": NEXT,
    "@/lib/orangeMoneyActif": { orangeMoneyActif: () => true },
    "@/lib/ouvertureAppPaiement": { formeLien: () => "-" },
    "@supabase/supabase-js": { createClient: () => base.admin },
    "@/lib/apiAuth": { requireUser: async () => ({ user: { id: userId } }), checkRateLimit: async () => ({ allowed: true }) },
    "@/lib/env": { SUPABASE_URL: "http://base.test", SUPABASE_ANON_KEY: "cle-test" },
    "@/lib/supabaseAdmin": { getSupabaseAdmin: () => base.admin },
    "@/lib/sentryAlert": { captureCriticalPaymentError: () => {} },
    "@/lib/formationCvPaiement": await chargerFormation(),
    "@/lib/prixTestOrange": await chargerPrix(),
    "@/lib/requeteApplication": await import("../../src/lib/requeteApplication.js"),
    "@/lib/suiviPaiementOrange": await import("../../src/lib/suiviPaiementOrange.js"),
    "@/lib/orangeOuverture": { peutPayerOrange, MESSAGE_ORANGE_FERME },
    "@/lib/orangeMoney": {
      genererJetonCallback: () => ({ jeton: "j", empreinte: "e" }),
      genererQrCodePaiement: async (p) => (qr.push(p), { qrId: "qr" }),
      NOM_QR_FORMATION_CV: "Formation CV",
      QR_VALIDITE_SECONDES: 300,
      messageUtilisateurOrange: () => "erreur",
    },
  });
}

const demande = (entetes = {}) => ({ url: "https://exemple.test/api/pay/formation-cv-checkout", headers: { get: (n) => entetes[n.toLowerCase()] ?? null } });
const payer = async (base, userId, entetes) => {
  const qr = [];
  const { POST } = await checkout(base, userId, qr);
  return { ...(await POST(demande(entetes))), qr };
};

test.describe("prix de la formation", () => {
  test("10 F pour mon compte, 15 000 F pour un autre ; liste absente ou mal écrite : 15 000 F", async () => {
    const { prixFormationCvXof, PRIX_TEST_FORMATION_CV_XOF } = await chargerPrix();
    const { MONTANT_FORMATION_CV_XOF } = await chargerFormation();
    expect([PRIX_TEST_FORMATION_CV_XOF, MONTANT_FORMATION_CV_XOF]).toEqual([10, 15000]);
    const prix = (userId, liste) => prixFormationCvXof({ userId, tarifNormalXof: MONTANT_FORMATION_CV_XOF, env: liste === undefined ? {} : { ORANGE_TEST_PRIX_USER_IDS: liste } });
    expect(prix(MOI, MOI)).toBe(10);
    expect(prix(AUTRE, MOI)).toBe(15000);
    expect(prix(MOI, undefined)).toBe(15000);
    for (const mal of ["", "pas-un-identifiant", `"${MOI}"`, `${MOI}x`]) expect(prix(MOI, mal)).toBe(15000);
  });

  test("mon compte : la ligne en base, le QR (donc Max it) et la réponse portent 10 F", async () => {
    await avecListe(MOI, async () => {
      const base = fauxeBase();
      const r = await payer(base, MOI);
      expect([r.status, r.body.montantXof]).toEqual([200, 10]);
      expect(r.qr.map((q) => q.montantXof)).toEqual([10]);
      expect(r.qr[0].callbackSuccessUrl).toContain("/formation-redaction-cv?statut=succes&commande=" + INSCRIPTION);
      expect(base.inscription()).toMatchObject({ montant_xof: 10, provider_reference: "qr", callback_token_hash: "e" });
    });
  });

  test("liste absente : 15 000 F partout ; une ligne gardée à 15 000 F repasse à 10 F pour mon compte", async () => {
    await avecListe(undefined, async () => {
      const base = fauxeBase();
      const r = await payer(base, AUTRE);
      expect([r.status, r.body.montantXof, r.qr[0].montantXof, base.inscription().montant_xof]).toEqual([200, 15000, 15000, 15000]);
    });
    await avecListe(MOI, async () => {
      const base = fauxeBase({ [TABLE]: [{ id: INSCRIPTION, user_id: MOI, paye: false, montant_xof: 15000 }] });
      await payer(base, MOI);
      expect(base.inscription().montant_xof).toBe(10);
    });
  });

  test("un autre compte que le mien est refusé pendant l'essai, sans écriture ni QR", async () => {
    await avecListe(MOI, async () => {
      const base = fauxeBase();
      const r = await payer(base, AUTRE);
      expect(r.status).toBe(403);
      expect(r.qr).toEqual([]);
      expect(base.etat.ecritures).toEqual([]);
    });
  });

  test("la page reçoit le prix du compte : 10 F pour le mien, 15 000 F sinon", async () => {
    for (const [userId, liste, attendu] of [
      [MOI, MOI, 10],
      [AUTRE, MOI, 15000],
      [AUTRE, undefined, 15000],
    ]) {
      await avecListe(liste, async () => {
        const { GET } = await checkout(fauxeBase(), userId, []);
        expect((await GET(demande())).body).toEqual({ status: "pending", prixXof: attendu });
      });
    }
  });
});

test.describe("jamais depuis l'application (Android et iPhone)", () => {
  test("cookie de l'application ou identité « FaciliteApp » : refus neutre, sans écriture ni QR, même pour mon compte", async () => {
    await avecListe(MOI, async () => {
      for (const entetes of [
        { cookie: "sb-jeton=x; app_embed=1" },
        { cookie: "app_embed=1" },
        { "user-agent": "Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 FaciliteApp/ios" },
      ]) {
        const base = fauxeBase();
        const r = await payer(base, MOI, entetes);
        expect(r.status).toBe(403);
        expect(r.body.error).toBe("Cette fonction n'est pas disponible sur cet appareil.");
        expect(r.body.error).not.toMatch(/FCFA|Orange|site|navigateur/i);
        expect(r.qr).toEqual([]);
        expect(base.etat.ecritures).toEqual([]);
      }
    });
  });

  test("un navigateur ordinaire n'est pas pris pour l'application", async () => {
    const { estRequeteApplication } = await import("../../src/lib/requeteApplication.js");
    for (const entetes of [{}, { cookie: "sb-jeton=x; app_embed=0" }, { cookie: "autre_app_embed=1" }, { "user-agent": "Mozilla/5.0 (Linux; Android 14) Chrome/126 Mobile" }]) {
      expect(estRequeteApplication(demande(entetes))).toBe(false);
    }
  });
});

test.describe("pas de deuxième QR tant qu'un paiement annoncé attend", () => {
  const avecAnnonce = (age) =>
    fauxeBase({
      [TABLE]: [{ id: INSCRIPTION, user_id: MOI, paye: false, montant_xof: 10, callback_token_hash: "ancienne" }],
      [JOURNAL]: [{ idempotency_key: "k", inscription_id: INSCRIPTION, status: "SUCCESS", received_at: new Date(Date.now() - age).toISOString() }],
    });

  test("annonce récente : 409 « ne payez pas une deuxième fois », le jeton attendu reste en place ; après 24 h : de nouveau possible", async () => {
    await avecListe(MOI, async () => {
      const recente = avecAnnonce(60_000);
      const r = await payer(recente, MOI);
      expect([r.status, r.body.enConfirmation]).toEqual([409, true]);
      expect(r.qr).toEqual([]);
      expect(recente.inscription().callback_token_hash).toBe("ancienne");

      expect((await payer(avecAnnonce(25 * 3_600_000), MOI)).status).toBe(200);
    });
  });
});

test.describe("confirmation : le montant demandé, pas un autre", () => {
  /** La notification de la formation, avec la vraie route (on récupère son adaptateur) et le vrai traitement. */
  async function notifier(base, { montantAnnonce, montantOrange }) {
    let adaptateur;
    route("src/app/api/pay/formation-cv-webhook/route.js", {
      "@/lib/webhookOrange": { traiterNotificationOrange: async (_req, a) => (adaptateur = a) },
      "@/lib/formationCvPaiement": await chargerFormation(),
    }).POST({});
    const { traiterNotificationOrange } = await import("../../src/lib/webhookOrange.js");
    const { genererJetonCallback } = await chargerOrange();
    const { jeton, empreinte } = genererJetonCallback();
    base.inscription().callback_token_hash = empreinte;
    const rechercher = async () => ({ status: "SUCCESS", reference: INSCRIPTION, amount: { value: montantOrange, unit: "XOF" }, transactionId: "MP1" });
    return traiterNotificationOrange(
      new Request(`https://exemple.test/api/pay/formation-cv-webhook?t=${jeton}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reference: INSCRIPTION, transactionId: "MP1", status: "SUCCESS", amount: { value: montantAnnonce, unit: "XOF" } }),
      }),
      adaptateur,
      { admin: base.admin, rechercher, alerter: () => {}, attendre: async () => {} }
    );
  }
  const ligne = (user_id, montant_xof) => fauxeBase({ [TABLE]: [{ id: INSCRIPTION, user_id, paye: false, montant_xof }] });

  test("10 F payés sur mon inscription à 10 F : validée ; montants croisés : jamais validée", async () => {
    await avecListe(MOI, async () => {
      const bon = ligne(MOI, 10);
      expect((await notifier(bon, { montantAnnonce: 10, montantOrange: 10 })).status).toBe(202);
      expect(bon.inscription()).toMatchObject({ paye: true, orange_transaction_id: "MP1" });

      for (const [userId, enBase, paye] of [
        [MOI, 15000, 10], // ligne au prix normal, 10 F payés
        [AUTRE, 10, 10], // ligne à 10 F d'un compte sans prix de test : on exige 15 000 F
        [MOI, 10, 5],
      ]) {
        const base = ligne(userId, enBase);
        await notifier(base, { montantAnnonce: paye, montantOrange: paye });
        expect([userId, enBase, paye, base.inscription().paye]).toEqual([userId, enBase, paye, false]);
      }
    });
  });

  test("montant exigé : 10 seulement si la ligne porte 10 ET que le compte a le prix de test", async () => {
    const { montantAttenduFormation } = await chargerFormation();
    const env = { ORANGE_TEST_PRIX_USER_IDS: MOI };
    expect(montantAttenduFormation({ user_id: MOI, montant_xof: 10 }, env)).toBe(10);
    expect(montantAttenduFormation({ user_id: MOI, montant_xof: 15000 }, env)).toBe(15000);
    expect(montantAttenduFormation({ user_id: MOI, montant_xof: 1 }, env)).toBe(15000);
    expect(montantAttenduFormation({ user_id: AUTRE, montant_xof: 10 }, env)).toBe(15000);
    expect(montantAttenduFormation({ user_id: MOI, montant_xof: 10 }, {})).toBe(15000);
    expect(montantAttenduFormation(undefined, env)).toBe(15000);
    for (const f of ["src/app/api/admin/commandes-orange/reverifier/route.js", "src/app/api/admin/commandes-orange/route.js"]) {
      expect(lire(f)).toContain("montantAttenduFormation(");
      expect(lire(f)).not.toContain("MONTANT_FORMATION_CV_XOF");
    }
  });
});

test("le paiement de la formation n'envoie ni e-mail, ni notification, ni message à quelqu'un", () => {
  for (const f of ["src/app/api/pay/formation-cv-checkout/route.js", "src/app/api/pay/formation-cv-webhook/route.js", "src/lib/formationCvPaiement.js", "src/lib/suiviPaiementOrange.js"]) {
    expect(lire(f)).not.toMatch(/resend|nodemailer|sendEmail|envoyerEmail|envoyer_email|sendMail|notifications?\/|expo-server-sdk|from\("messages"\)|from\("notifications"\)/i);
  }
});
