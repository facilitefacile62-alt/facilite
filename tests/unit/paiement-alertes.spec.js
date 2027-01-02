const { test, expect } = require("@playwright/test");

/**
 * Alertes de paiement : cloche et téléphone en plus de l'e-mail, et les deux cas que le webhook ne signalait pas (paiement annoncé réussi qui reste
 * non validé ; commande illisible). Base, Orange et envois simulés.
 */
const ADMIN = "99999999-9999-4999-8999-999999999999";
const REF = "2a883270-0000-4000-8000-000000000001";

function base() {
  const etat = { tables: { user_roles: [{ user_id: ADMIN, role: "admin" }], notifications: [], journal: [] } };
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
      if (action === "delete") etat.tables[table] = lignes.filter((l) => !cibles.includes(l));
      return { data: cibles.map((l) => ({ ...l })), error: null };
    };
    const q = {
      select: () => q,
      insert: (v) => ((action = "insert"), (charge = v), q),
      update: (v) => ((action = "update"), (charge = v), q),
      delete: () => ((action = "delete"), q),
      eq: (c, v) => (filtres.push((l) => l[c] === v), q),
      gt: (c, v) => (filtres.push((l) => l[c] > v), q),
      limit: () => q,
      then: (ok, ko) => Promise.resolve(executer()).then(ok, ko),
    };
    return q;
  };
  return { etat, admin: { from } };
}

test("une alerte : cloche et téléphone, avec la référence de la commande et rien sur la personne", async () => {
  const { signalerAlerte } = await import("../../src/lib/avisAdmin.js");
  const b = base();
  const pushes = [];
  const envoyerPush = async (_a, id, type, o) => pushes.push({ id, type, ...o });
  const extra = { transactionId: REF, userId: "11111111-1111-4111-8111-111111111111", storeId: "boutique-1", message: "détail technique" };
  await signalerAlerte("[Jetons Paiement] Échec crédit du solde", extra, { actif: false, admin: b.admin, envoyerPush });
  expect(b.etat.tables.notifications).toHaveLength(0);
  await signalerAlerte("[Jetons Paiement] Échec crédit du solde", extra, { actif: true, admin: b.admin, envoyerPush });
  await signalerAlerte("[Jetons Paiement] Échec crédit du solde", extra, { actif: true, admin: b.admin, envoyerPush });
  const texte = "Alerte paiement : [Jetons Paiement] Échec crédit du solde (réf. 2a883270)";
  expect(b.etat.tables.notifications.map((n) => n.content)).toEqual([texte]);
  expect(pushes).toEqual([{ id: ADMIN, type: "alerte", titre: "Alerte paiement", corps: texte, lien: "/admin/commandes-orange" }]);
});

async function preparerWebhook({ erreurLecture = null } = {}) {
  const { genererJetonCallback } = await import("../../src/lib/orangeMoney.js");
  const { traiterNotificationOrange } = await import("../../src/lib/webhookOrange.js");
  const { jeton, empreinte } = genererJetonCallback();
  const b = base();
  const alertes = [];
  const adaptateur = {
    nom: "Test",
    tableJournal: "journal",
    trouverCommande: async () => ({ commande: erreurLecture ? null : { id: REF }, erreur: erreurLecture }),
    empreinteJeton: () => empreinte,
    montantXof: () => 10,
    appliquer: async () => ({ resultat: "credite" }),
    champsJournal: () => ({}),
  };
  const envoyer = (statut, rechercher) =>
    traiterNotificationOrange(
      new Request(`https://exemple.test/api/pay/jetons-webhook?t=${jeton}`, { method: "POST", body: JSON.stringify({ reference: REF, transactionId: "TX-1", status: statut }) }),
      adaptateur,
      { admin: b.admin, rechercher, alerter: (...a) => alertes.push(a), attendre: async () => {} }
    );
  return { envoyer, alertes, b };
}
const enPanne = async () => {
  throw new Error("Orange HS");
};
const introuvable = async () => ({ status: "NOT_FOUND", reference: null, amount: null, transactionId: null });

test("succès annoncé mais Orange injoignable : alerté une fois, pas à chaque renvoi", async () => {
  const { envoyer, alertes } = await preparerWebhook();
  expect((await envoyer("SUCCESS", enPanne)).status).toBe(502);
  expect((await envoyer("SUCCESS", enPanne)).status).toBe(502);
  expect(alertes).toHaveLength(1);
  expect(alertes[0][0]).toBe("[Test] Succès annoncé par Orange mais pas encore confirmé");
  expect(alertes[0][1]).toMatchObject({ reference: REF, verification: "Orange injoignable" });
});

test("succès annoncé mais transaction introuvable : alerté une fois", async () => {
  const { envoyer, alertes } = await preparerWebhook();
  expect((await envoyer("SUCCESS", introuvable)).status).toBe(503);
  expect((await envoyer("SUCCESS", introuvable)).status).toBe(503);
  expect(alertes).toHaveLength(1);
});

test("une notification qui n'annonce pas de succès n'alerte pas", async () => {
  const { envoyer, alertes } = await preparerWebhook();
  expect((await envoyer("PENDING", introuvable)).status).toBe(202);
  expect((await envoyer("PENDING", enPanne)).status).toBe(502);
  expect(alertes).toHaveLength(0);
});

test("commande illisible : Orange réessaiera et l'administrateur est prévenu", async () => {
  const { envoyer, alertes } = await preparerWebhook({ erreurLecture: { message: "base indisponible" } });
  expect((await envoyer("SUCCESS", introuvable)).status).toBe(503);
  expect(alertes).toHaveLength(1);
});
