const { test, expect } = require("@playwright/test");

test("la plateforme est écrite dans le titre, d'après la destination", async () => {
  const { avecPlateforme } = await import("../../src/lib/push/envoyer.js");
  expect(avecPlateforme("facile demo", "/marketplace/chat/abc")).toBe("Locaux · facile demo");
  expect(avecPlateforme("facile demo", "/chat/abc")).toBe("Facilité · facile demo");
  expect(avecPlateforme("Nouvelle candidature", "/messagerie")).toBe("Facilité · Nouvelle candidature");
});
