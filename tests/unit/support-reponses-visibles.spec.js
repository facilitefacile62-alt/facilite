const { test, expect } = require("@playwright/test");
const { filSupport } = require("../../src/lib/filSupport.js");
const m = (id, type, de, a, heure) => ({ id, type_discussion: type, sender_id: de, receiver_id: a, created_at: `2026-12-30T${heure}:00Z` });

test("la page Support montre les réponses envoyées sans marquage, et rien d'autre de la conversation", () => {
  const lignes = [
    m("avant", "ECHANGE", "u", "admin", "09:00"),
    m("demande", "SUPPORT", "u", "admin", "10:00"),
    m("reponse", "SUPPORT", "admin", "u", "10:05"),
    m("appli", "ECHANGE", "u", "admin", "10:10"),
    m("ancien", null, "u", "admin", "10:11"),
    m("locaux", "MARKETPLACE", "u", "admin", "10:12"),
    m("candidature", "OFFRE", "u", "admin", "10:13"),
    m("tiers", "ECHANGE", "u", "autre", "10:14"),
  ];
  expect(filSupport(lignes, "admin").map((x) => x.id)).toEqual(["demande", "reponse", "appli", "ancien"]);
  expect(filSupport([lignes[3]], "admin")).toEqual([]);
});
