const { test, expect } = require("@playwright/test");

/**
 * Avis de vente à l'administrateur : e-mail, cloche et téléphone à chaque paiement crédité, une seule fois, sans donnée du client.
 * Base simulée et envois simulés : rien ne part, rien n'est écrit en vrai.
 */
const ADMIN = "99999999-9999-4999-8999-999999999999";
const CLIENT = "11111111-1111-4111-8111-111111111111";
const REF = "2a883270-0000-4000-8000-000000000001";

const avis = () => import("../../src/lib/avisAdmin.js");

function base(tables = {}) {
  const etat = { tables: { user_roles: [{ user_id: ADMIN, role: "admin" }], notifications: [], push_tokens: [], ...tables } };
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
      return { data: cibles.map((l) => ({ ...l })), count: cibles.length, error: null };
    };
    const q = {
      select: () => q,
      insert: (v) => ((action = "insert"), (charge = v), q),
      update: (v) => ((action = "update"), (charge = v), q),
      eq: (c, v) => (filtres.push((l) => l[c] === v), q),
      in: (c, v) => (filtres.push((l) => v.includes(l[c])), q),
      lt: (c, v) => (filtres.push((l) => l[c] < v), q),
      gt: (c, v) => (filtres.push((l) => l[c] > v), q),
      not: (c) => (filtres.push((l) => l[c] != null), q),
      order: () => q,
      limit: () => q,
      maybeSingle: async () => {
        const r = executer();
        return { data: r.data?.[0] ?? null, error: r.error };
      },
      then: (ok, ko) => Promise.resolve(executer()).then(ok, ko),
    };
    return q;
  };
  return { etat, admin: { from, rpc: async () => ({ error: null }) } };
}

const VENTE = { type: "jetons", montantXof: 10, jetons: 10, reference: REF, origine: "webhook" };
const envois = () => {
  const emails = [];
  const pushes = [];
  return { emails, pushes, deps: { actif: true, envoyerEmail: async (e) => emails.push(e), envoyerPush: async (_a, id, type, o) => pushes.push({ id, type, ...o }) } };
};

test("hors de Vercel (tests, poste de développement) : rien ne part et rien n'est écrit", async () => {
  const { signalerVente } = await avis();
  const b = base();
  const e = envois();
  await signalerVente(b.admin, VENTE, { ...e.deps, actif: false });
  expect(e.emails).toHaveLength(0);
  expect(e.pushes).toHaveLength(0);
  expect(b.etat.tables.notifications).toHaveLength(0);
});

test("une vente : un e-mail, une cloche et un avis sur le téléphone par administrateur, sans donnée du client", async () => {
  const { signalerVente } = await avis();
  const b = base({ profiles: [{ id: CLIENT, full_name: "Client Inventé", phone: "770000000" }] });
  const e = envois();
  await signalerVente(b.admin, { ...VENTE, montantXof: 15000, type: "formation" }, e.deps);
  expect(e.emails).toHaveLength(1);
  expect(e.emails[0].sujet).toBe("Vente Facilité : 15 000 F (formation CV)");
  expect(e.emails[0].html).toContain(REF);
  expect(e.emails[0].html).toContain("la notification d'Orange");
  expect(b.etat.tables.notifications).toHaveLength(1);
  expect(b.etat.tables.notifications[0]).toMatchObject({ user_id: ADMIN, type: "system", link: "/admin/commandes-orange", content: "Vente : 15 000 F, formation CV (réf. 2a883270)" });
  expect(e.pushes).toEqual([{ id: ADMIN, type: "vente", titre: "Vente", corps: "Vente : 15 000 F, formation CV (réf. 2a883270)", lien: "/admin/commandes-orange" }]);
  const tout = JSON.stringify([e, b.etat.tables.notifications]);
  for (const interdit of ["Client Inventé", "770000000", CLIENT]) expect(tout).not.toContain(interdit);
});

test("le même avis non lu n'est pas répété ; une autre vente a le sien", async () => {
  const { signalerVente } = await avis();
  const b = base();
  const e = envois();
  await signalerVente(b.admin, VENTE, e.deps);
  await signalerVente(b.admin, VENTE, e.deps);
  await signalerVente(b.admin, { ...VENTE, reference: "be668351-0000-4000-8000-000000000002" }, e.deps);
  expect(b.etat.tables.notifications).toHaveLength(2);
  expect(e.pushes).toHaveLength(2);
});

test("un e-mail en panne ne lève pas et n'empêche pas la cloche", async () => {
  const { signalerVente } = await avis();
  const b = base();
  const e = envois();
  await signalerVente(b.admin, VENTE, { ...e.deps, envoyerEmail: async () => { throw new Error("Resend HS"); } });
  expect(b.etat.tables.notifications).toHaveLength(1);
});

test("un envoi bloqué ne retient pas le paiement", async () => {
  const { signalerVente } = await avis();
  const debut = Date.now();
  await signalerVente(base().admin, VENTE, { actif: true, envoyerEmail: () => new Promise(() => {}), envoyerPush: async () => {}, delaiMs: 200 });
  expect(Date.now() - debut).toBeLessThan(2000);
});

/** Le temps que les envois partis après la réponse se terminent. */
const laisserPartir = () => new Promise((ok) => setTimeout(ok, 300));

/** Comme sur Vercel, mais sans clé d'e-mail : seule la cloche (base simulée) est écrite. */
async function surVercel(travail) {
  const avant = { VERCEL: process.env.VERCEL, RESEND_API_KEY: process.env.RESEND_API_KEY };
  process.env.VERCEL = "1";
  delete process.env.RESEND_API_KEY;
  try {
    const resultat = await travail();
    await laisserPartir();
    return resultat;
  } finally {
    for (const [nom, valeur] of Object.entries(avant)) {
      if (valeur === undefined) delete process.env[nom];
      else process.env[nom] = valeur;
    }
  }
}

test("jetons : un seul avis, au moment du crédit, même si Orange confirme deux fois", async () => {
  const { appliquerConfirmationAchat } = await import("../../src/lib/jetonsPaiement.js");
  const commande = { id: REF, type: "achat", store_id: "boutique-1", montant: 10, montant_xof: 10, status: "pending" };
  const b = base({ jetons_transactions: [{ ...commande }] });
  await surVercel(async () => {
    expect((await appliquerConfirmationAchat(b.admin, commande, { etat: "succes" }, "TX-1", { origine: "rattrapage" })).resultat).toBe("credite");
    expect((await appliquerConfirmationAchat(b.admin, commande, { etat: "succes" }, "TX-1", { origine: "page" })).resultat).toBe("deja_traite");
  });
  expect(b.etat.tables.notifications.map((n) => n.content)).toEqual(["Vente : 10 F, achat de 10 jetons (réf. 2a883270)"]);
});

test("formation : un seul avis, au moment où l'inscription est payée ; aucun si le paiement a échoué", async () => {
  const { appliquerConfirmationInscription } = await import("../../src/lib/formationCvPaiement.js");
  const inscription = { id: REF, user_id: CLIENT, paye: false, montant_xof: 15000 };
  const b = base({ formation_redaction_cv_inscriptions: [{ ...inscription }] });
  await surVercel(async () => {
    await appliquerConfirmationInscription(b.admin, inscription, { etat: "echec" });
    await laisserPartir();
    expect(b.etat.tables.notifications).toHaveLength(0);
    await appliquerConfirmationInscription(b.admin, inscription, { etat: "succes" }, "TX-2");
    await appliquerConfirmationInscription(b.admin, inscription, { etat: "succes" }, "TX-2");
  });
  expect(b.etat.tables.notifications.map((n) => n.content)).toEqual(["Vente : 15 000 F, formation CV (réf. 2a883270)"]);
});

/** Base dont la lecture des administrateurs ne répond jamais, ou casse : le reste (commande, solde) fonctionne. */
const avisEnEchec = (b, lecture) => {
  const credits = [];
  const admin = {
    rpc: async (...a) => (credits.push(a), { error: null }),
    from: (table) => (table === "user_roles" ? { select: () => ({ eq: lecture }) } : b.admin.from(table)),
  };
  return { admin, credits };
};
const jamais = () => new Promise(() => {});
const casse = async () => {
  throw new Error("avis en panne");
};
const COMMANDE = { id: REF, type: "achat", store_id: "boutique-1", montant: 10, montant_xof: 10, status: "pending" };
const INSCRIPTION = { id: REF, user_id: CLIENT, paye: false, montant_xof: 15000 };

test("envoi bloqué : le crédit est écrit et la réponse n'attend pas l'avis (jetons et formation)", async () => {
  const { appliquerConfirmationAchat } = await import("../../src/lib/jetonsPaiement.js");
  const { appliquerConfirmationInscription } = await import("../../src/lib/formationCvPaiement.js");
  await avis();
  const b = base({ jetons_transactions: [{ ...COMMANDE }], formation_redaction_cv_inscriptions: [{ ...INSCRIPTION }] });
  const { admin, credits } = avisEnEchec(b, jamais);
  await surVercel(async () => {
    const debut = Date.now();
    expect((await appliquerConfirmationAchat(admin, COMMANDE, { etat: "succes" }, "TX-1", { origine: "webhook" })).resultat).toBe("credite");
    expect((await appliquerConfirmationInscription(admin, INSCRIPTION, { etat: "succes" }, "TX-2", { origine: "page" })).resultat).toBe("credite");
    // Attendre l'envoi prendrait au moins 5 secondes par paiement.
    expect(Date.now() - debut).toBeLessThan(2000);
  });
  expect(credits).toHaveLength(1);
  expect(b.etat.tables.jetons_transactions[0].status).toBe("success");
  expect(b.etat.tables.formation_redaction_cv_inscriptions[0].paye).toBe(true);
});

test("envoi en panne : le crédit passe quand même et l'erreur est seulement notée", async () => {
  const { appliquerConfirmationAchat } = await import("../../src/lib/jetonsPaiement.js");
  const b = base({ jetons_transactions: [{ ...COMMANDE }] });
  const { admin, credits } = avisEnEchec(b, casse);
  const notes = [];
  const consoleDOrigine = console.error;
  console.error = (...a) => notes.push(a.join(" "));
  try {
    await surVercel(async () => {
      expect((await appliquerConfirmationAchat(admin, COMMANDE, { etat: "succes" }, "TX-1", { origine: "webhook" })).resultat).toBe("credite");
      await expect.poll(() => notes.some((n) => n.includes("avis en panne"))).toBe(true);
    });
  } finally {
    console.error = consoleDOrigine;
  }
  expect(credits).toHaveLength(1);
  expect(b.etat.tables.jetons_transactions[0].status).toBe("success");
});
