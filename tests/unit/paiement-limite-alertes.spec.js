const { test, expect } = require("@playwright/test");

/**
 * Les e-mails d'alerte ne doivent jamais épuiser le quota d'envoi (candidatures) : un par problème et par heure, dix par jour au plus. Et la route
 * d'Orange refuse d'entrée les appels manifestement faux. Rien n'est envoyé : le compteur partagé et l'envoi sont simulés.
 */
const HEURE = 3_600_000;
const T0 = Date.parse("2027-03-01T08:00:00Z");
const charger = () => import("../../src/lib/limiteEmailsAlerte.js");

/** Compteur partagé simulé, avec les durées de vie, à l'heure donnée par `horloge`. */
function fauxRedis(horloge) {
  const cles = new Map();
  const vivante = (cle) => {
    const e = cles.get(cle);
    return e && e.fin > horloge.maintenant ? e : null;
  };
  return {
    set: async (cle, valeur, { nx, ex }) => {
      if (nx && vivante(cle)) return null;
      cles.set(cle, { valeur, fin: horloge.maintenant + ex * 1000 });
      return "OK";
    },
    incr: async (cle) => {
      const e = vivante(cle) ?? { valeur: 0, fin: Infinity };
      e.valeur += 1;
      cles.set(cle, e);
      return e.valeur;
    },
    expire: async (cle, secondes) => {
      const e = vivante(cle);
      if (e) e.fin = horloge.maintenant + secondes * 1000;
      return 1;
    },
  };
}

async function demander(redis, horloge, titre) {
  const { autoriserEmailAlerte } = await charger();
  return autoriserEmailAlerte(titre, { redis, maintenant: horloge.maintenant });
}

test("un seul e-mail par problème et par heure", async () => {
  const horloge = { maintenant: T0 };
  const redis = fauxRedis(horloge);
  expect((await demander(redis, horloge, "[Webhook Jetons] Notification sans reference")).envoyer).toBe(true);
  horloge.maintenant += 59 * 60_000;
  expect((await demander(redis, horloge, "[Webhook Jetons] Notification sans reference")).envoyer).toBe(false);
  expect((await demander(redis, horloge, "[Webhook Formation CV] Notification sans reference")).envoyer).toBe(true);
  horloge.maintenant += 2 * 60_000;
  expect((await demander(redis, horloge, "[Webhook Jetons] Notification sans reference")).envoyer).toBe(true);
});

test("des identifiants ou des nombres différents ne font pas un nouveau problème", async () => {
  const horloge = { maintenant: T0 };
  const redis = fauxRedis(horloge);
  expect((await demander(redis, horloge, "Erreur : commande 2a883270-0000-4000-8000-000000000001 refusée (502)")).envoyer).toBe(true);
  expect((await demander(redis, horloge, "Erreur : commande be668351-0000-4000-8000-000000000002 refusée (503)")).envoyer).toBe(false);
});

test("dix e-mails par jour au plus, le dixième le dit, et le compte repart le lendemain", async () => {
  const horloge = { maintenant: T0 };
  const redis = fauxRedis(horloge);
  const reponses = [];
  for (let i = 0; i < 14; i += 1) reponses.push(await demander(redis, horloge, `Problème ${String.fromCharCode(65 + i)}`));
  expect(reponses.filter((r) => r.envoyer)).toHaveLength(10);
  expect(reponses.map((r) => Boolean(r.dernier)).indexOf(true)).toBe(9);
  horloge.maintenant += 24 * HEURE;
  expect((await demander(redis, horloge, "Problème A")).envoyer).toBe(true);
});

test("compteur partagé en panne ou bloqué : la limite tient quand même, en mémoire", async () => {
  const { autoriserEmailAlerte } = await charger();
  const casse = { set: async () => { throw new Error("Redis HS"); } };
  const bloque = { set: () => new Promise(() => {}) };
  const maintenant = T0 + 10 * 24 * HEURE; // un jour à part : le compteur en mémoire vit avec le processus de test
  expect((await autoriserEmailAlerte("Panne du compteur", { redis: casse, maintenant })).envoyer).toBe(true);
  expect((await autoriserEmailAlerte("Panne du compteur", { redis: casse, maintenant })).envoyer).toBe(false);
  const debut = Date.now();
  expect((await autoriserEmailAlerte("Panne du compteur", { redis: bloque, maintenant, delaiMs: 100 })).envoyer).toBe(false);
  expect(Date.now() - debut).toBeLessThan(2000);
  const suite = [];
  for (let i = 0; i < 15; i += 1) suite.push(await autoriserEmailAlerte(`Autre panne ${String.fromCharCode(65 + i)}`, { redis: null, maintenant }));
  expect(suite.filter((r) => r.envoyer)).toHaveLength(9);
});

test("l'e-mail d'alerte n'est pas expédié quand la limite le refuse", async () => {
  const { sendCriticalAlertEmail } = await import("../../src/lib/sentryAlert.js");
  const avant = process.env.RESEND_API_KEY;
  process.env.RESEND_API_KEY = "re_cle_de_test_jamais_utilisee";
  const demandes = [];
  try {
    await sendCriticalAlertEmail({ message: "[Essai] refusé", tags: { critical: "true" } }, { autoriser: async (titre) => (demandes.push(titre), { envoyer: false, motif: "essai" }) });
  } finally {
    if (avant === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = avant;
  }
  expect(demandes).toEqual(["[Essai] refusé"]);
});

/** Route d'Orange : base qui refuse tout accès, pour prouver qu'un faux appel n'y touche pas. */
async function appeler(adresse, corps = {}) {
  const { traiterNotificationOrange } = await import("../../src/lib/webhookOrange.js");
  const alertes = [];
  let acces = 0;
  const admin = { from: () => ((acces += 1), { insert: async () => ({ error: null }) }) };
  const reponse = await traiterNotificationOrange(
    new Request(`https://exemple.test/api/pay/jetons-webhook${adresse}`, { method: "POST", body: JSON.stringify(corps) }),
    { nom: "Test", trouverCommande: async () => ({ commande: null, erreur: null }) },
    { admin, alerter: (...a) => alertes.push(a) }
  );
  return { statut: reponse.status, alertes, acces };
}

test("appel sans jeton ni secret, ou avec un jeton mal formé : refusé d'entrée, sans alerte", async () => {
  for (const adresse of ["", "?t=", "?t=abc", "?s=mauvais", `?t=${"x".repeat(44)}`]) {
    const r = await appeler(adresse);
    expect([adresse, r.statut, r.alertes.length, r.acces]).toEqual([adresse, 404, 0, 0]);
  }
});

test("un appel qui porte un jeton bien formé ou notre secret, sans référence, reste signalé comme avant", async () => {
  const avant = process.env.ORANGE_MONEY_CALLBACK_SECRET;
  process.env.ORANGE_MONEY_CALLBACK_SECRET = "secret-de-test";
  try {
    for (const adresse of [`?t=${"x".repeat(43)}`, "?s=secret-de-test"]) {
      const r = await appeler(adresse);
      expect([r.statut, r.alertes.length]).toEqual([202, 1]);
    }
  } finally {
    if (avant === undefined) delete process.env.ORANGE_MONEY_CALLBACK_SECRET;
    else process.env.ORANGE_MONEY_CALLBACK_SECRET = avant;
  }
});
