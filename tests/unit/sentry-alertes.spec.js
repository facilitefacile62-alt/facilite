const { test, expect } = require("@playwright/test");
const { estServeurLocal, sendCriticalAlertEmail, isCriticalSentryEvent } = require("../../src/lib/sentryAlert");

// Amélioration des alertes e-mail critiques (11/12/2026) : (1) aucune alerte depuis un serveur local ;
// (2) « The destination stream closed early » classée non critique.

const evenement = (url, extra = {}) => ({
  exception: { values: [{ type: "TypeError", value: "boom" }] },
  request: { url, method: "GET" },
  ...extra,
});

test.describe("Alerte e-mail — serveur local", () => {
  test("le mode développement est un serveur local, quelle que soit l'adresse", () => {
    expect(estServeurLocal(evenement("https://ffacilite.com/offres"), { NODE_ENV: "development" })).toBe(true);
    expect(estServeurLocal({}, { NODE_ENV: "development" })).toBe(true);
  });

  test("localhost, la boucle locale et les réseaux privés sont des serveurs locaux", () => {
    for (const url of [
      "http://localhost:3000/api/postuler",
      "http://127.0.0.1:3000/",
      "http://[::1]:3000/",
      "http://0.0.0.0:3000/",
      "http://192.168.1.11:3000/offres",
      "http://10.0.0.5:3000/",
      "http://172.16.4.2:3000/",
      "http://172.31.255.1:3000/",
      "http://moi.localhost:3000/",
      "http://monpc.local:3000/",
    ]) {
      expect(estServeurLocal(evenement(url), { NODE_ENV: "production" }), url).toBe(true);
    }
  });

  test("l'en-tête Host sert quand l'adresse manque", () => {
    const ev = { exception: { values: [{ type: "Error", value: "x" }] }, request: { headers: { host: "localhost:3000" } } };
    expect(estServeurLocal(ev, { NODE_ENV: "production" })).toBe(true);
  });

  test("le site en ligne n'est jamais pris pour un serveur local", () => {
    for (const url of [
      "https://ffacilite.com/api/postuler",
      "https://www.ffacilite.com/",
      "https://facilite-abc123.vercel.app/",
      "http://172.32.0.1/",
      "http://192.169.1.1/",
      "https://localhost.ffacilite.com/",
    ]) {
      expect(estServeurLocal(evenement(url), { NODE_ENV: "production" }), url).toBe(false);
    }
  });

  test("sans adresse ni en-tête en production, l'alerte est gardée", () => {
    expect(estServeurLocal({ message: "paiement", tags: { critical: "true" } }, { NODE_ENV: "production" })).toBe(false);
    expect(estServeurLocal(null, { NODE_ENV: "production" })).toBe(false);
  });

  test("depuis un serveur local, sendCriticalAlertEmail s'arrête avant tout envoi", async () => {
    const avant = process.env.RESEND_API_KEY;
    const messages = [];
    const warnOrigine = console.warn;
    process.env.RESEND_API_KEY = "re_cle_factice_pour_le_test";
    console.warn = (...args) => messages.push(args.join(" "));
    try {
      await sendCriticalAlertEmail(evenement("http://localhost:3000/api/postuler"));
    } finally {
      console.warn = warnOrigine;
      if (avant === undefined) delete process.env.RESEND_API_KEY;
      else process.env.RESEND_API_KEY = avant;
    }
    expect(messages.some((m) => m.includes("serveur local"))).toBe(true);
    expect(messages.some((m) => m.includes("RESEND_API_KEY"))).toBe(false);
  });
});

test.describe("Alerte e-mail — « The destination stream closed early » (non critique)", () => {
  const fluxFerme = (message) => ({ exception: { values: [{ type: "Error", value: message }] } });

  test("l'erreur de flux coupé par le visiteur n'est pas critique", () => {
    expect(isCriticalSentryEvent(fluxFerme("The destination stream closed early."))).toBe(false);
    expect(isCriticalSentryEvent(fluxFerme("the destination stream closed early"))).toBe(false);
    expect(isCriticalSentryEvent(fluxFerme("Error: The destination stream closed early. (while streaming /api/x)"))).toBe(false);
  });

  test("une autre exception reste critique", () => {
    expect(isCriticalSentryEvent(fluxFerme("boom"))).toBe(true);
    expect(isCriticalSentryEvent(fluxFerme("The source stream closed early."))).toBe(true);
  });

  test("une chaîne d'exceptions dont une seule est inconnue reste critique", () => {
    const ev = {
      exception: {
        values: [
          { type: "Error", value: "The destination stream closed early." },
          { type: "TypeError", value: "Cannot read properties of undefined" },
        ],
      },
    };
    expect(isCriticalSentryEvent(ev)).toBe(true);
  });

  test("une marque « critical » posée à la main l'emporte sur la liste des erreurs sans conséquence", () => {
    const ev = { ...fluxFerme("The destination stream closed early."), tags: { critical: "true" } };
    expect(isCriticalSentryEvent(ev)).toBe(true);
  });

  test("le reste de la classification ne change pas", () => {
    expect(isCriticalSentryEvent({ message: "paiement refusé", tags: { critical: "true" } })).toBe(true);
    expect(isCriticalSentryEvent({ message: "info banale" })).toBe(false);
    expect(isCriticalSentryEvent({ exception: { values: [] } })).toBe(false);
    expect(isCriticalSentryEvent(null)).toBe(false);
  });
});
