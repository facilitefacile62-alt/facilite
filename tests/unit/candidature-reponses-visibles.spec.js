const { test, expect } = require("@playwright/test");
const { visibleDansCandidature } = require("../../src/lib/conversationsDirectes.js");

test("la conversation avec la personne montre les réponses (et l'entretien), jamais les messages de Locaux", () => {
  const direct = { direct: true, typeDiscussion: "OFFRE" };
  const carte = { isCandidature: true, typeDiscussion: "OFFRE" };
  const reponse = { typeDiscussion: "ECHANGE", text: "Oui, je suis disponible" };
  expect(visibleDansCandidature(direct, reponse)).toBe(true);
  expect(visibleDansCandidature(direct, { typeDiscussion: "OFFRE", text: "Entretien vidéo" })).toBe(true);
  expect(visibleDansCandidature(direct, { typeDiscussion: "MARKETPLACE", text: "Prix ?" })).toBe(false);
  expect(visibleDansCandidature(carte, reponse)).toBe(false);
  expect(visibleDansCandidature(carte, { isCandidatureReceipt: true })).toBe(true);
});
