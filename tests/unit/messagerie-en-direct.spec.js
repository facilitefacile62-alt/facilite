const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");
const { suivreEnDirect, envoiEnAttente, trierParDate } = require("../../src/lib/enDirect.js");

const attendre = (ms) => new Promise((r) => setTimeout(r, ms));

function banc({ delais } = {}) {
  const ecoutes = {};
  const cible = () => ({ addEventListener: (n, f) => (ecoutes[n] = f), removeEventListener: (n) => delete ecoutes[n] });
  const etat = { t: 0, lectures: 0, canaux: [], retires: [], ecoutes };
  etat.page = { ...cible(), visibilityState: "visible", hasFocus: () => true };
  etat.arreter = suivreEnDirect({
    creer: () => {
      const canal = { subscribe: (f) => (canal.dire = f) };
      etat.canaux.push(canal);
      return canal;
    },
    retirer: (c) => etat.retires.push(c),
    relire: async () => void (etat.lectures += 1),
    delais: delais || (() => ({ branche: 100_000, coupe: 20 })),
    fenetre: cible(),
    page: etat.page,
    horloge: () => (etat.t += 10_000),
  });
  return etat;
}

test("coupure puis reprise : relecture de secours, nouveau canal, rattrapage", async () => {
  test.setTimeout(20_000);
  const b = banc();
  b.canaux[0].dire("SUBSCRIBED");
  await attendre(80);
  expect(b.lectures).toBe(0); // branché : le secours reste lent
  b.canaux[0].dire("CHANNEL_ERROR");
  await attendre(80);
  expect(b.lectures).toBeGreaterThan(0); // coupé : le secours accélère
  await attendre(2_100);
  expect(b.canaux).toHaveLength(2); // reconnecté tout seul
  expect(b.retires).toEqual([b.canaux[0]]);
  const avant = b.lectures;
  b.canaux[0].dire("CLOSED"); // l'ancien canal ne compte plus
  b.canaux[1].dire("SUBSCRIBED");
  await attendre(10);
  expect(b.lectures).toBe(avant + 1);
  await attendre(80);
  expect(b.lectures).toBe(avant + 1);
  b.arreter();
  expect(b.retires).toHaveLength(2);
  expect(Object.keys(b.ecoutes)).toEqual([]);
});

test("onglet caché : plus de relecture ; au retour : tout de suite", async () => {
  const b = banc();
  b.page.visibilityState = "hidden";
  b.ecoutes.visibilitychange();
  await attendre(80);
  expect(b.lectures).toBe(0);
  b.page.visibilityState = "visible";
  b.ecoutes.visibilitychange();
  expect(b.lectures).toBe(1);
  b.arreter();
});

test("fenêtre visible sans le premier plan : trois fois moins de requêtes", async () => {
  const b = banc({ delais: () => ({ branche: 100, coupe: 100 }) });
  b.page.hasFocus = () => false;
  b.ecoutes.blur();
  const avant = b.lectures;
  await attendre(200);
  expect(b.lectures).toBe(avant);
  b.arreter();
});

test("ni doublon d'un envoi en cours, ni désordre", () => {
  const liste = [{ id: "temp-1", text: "dd" }];
  expect(envoiEnAttente(liste, { sender_id: "moi", content: "dd" }, "moi")).toBe(true);
  expect(envoiEnAttente(liste, { sender_id: "autre", content: "dd" }, "moi")).toBe(false);
  expect(trierParDate([{ id: 2, createdAt: "2026-12-30T20:13:00Z" }, { id: 3 }, { id: 1, createdAt: "2026-12-30T20:06:00Z" }]).map((m) => m.id)).toEqual([1, 2, 3]);
});

test("messagerie, badges et cloche utilisent le même mécanisme et l'arrêtent", () => {
  const lire = (p) => fs.readFileSync(path.join(__dirname, "../../src", p), "utf8");
  for (const [p, arret] of [["app/messagerie/MessagerieClient.js", "arreterDirect?.();"], ["lib/useUnreadMessages.js", "arreter();"], ["components/Header.jsx", "arreterCloche?.();"]]) {
    expect(lire(p)).toContain("suivreEnDirect({");
    expect(lire(p)).toContain(arret);
  }
});
