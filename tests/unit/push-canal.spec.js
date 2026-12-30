const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

// Base simulée : avec ou sans la colonne « canal ».
function base(appareils, { colonne = true } = {}) {
  return { from: () => ({ select: (cols) => ({ eq: async () => (!colonne && cols.includes("canal") ? { data: null, error: { message: "column push_tokens.canal does not exist" } } : { data: appareils, error: null }) }) }) };
}
async function envoyer(appareils, options, titre = "Moussa") {
  const { envoyerNotification } = await import("../../src/lib/push/envoyer.js");
  let envoye = null;
  const fetchImpl = async (_u, r) => ((envoye = JSON.parse(r.body)), { ok: true, json: async () => ({ data: envoye.map(() => ({ status: "ok" })) }) });
  await envoyerNotification(base(appareils, options), "u", "message", { titre, corps: "Salut", lien: "/chat/c", tag: "message:x", fetchImpl, jetonExpo: null });
  return envoye;
}

test("appareil sans canal déclaré (2.0.5, 2.0.6) : « general » ; appareil avec canal : « alertes » ; priorité haute pour les deux", async () => {
  const m = await envoyer([{ jeton: "A", canal: null }, { jeton: "B", canal: "alertes" }, { jeton: "C" }]);
  expect(m.map((x) => [x.to, x.channelId])).toEqual([["A", "general"], ["B", "alertes"], ["C", "general"]]);
  for (const x of m) expect(x).toMatchObject({ priority: "high", sound: "default", data: { lien: "/chat/c" }, tag: "message:x" });
});

test("migration pas encore appliquée : l'envoi fonctionne comme avant", async () => {
  const m = await envoyer([{ jeton: "A" }], { colonne: false });
  expect(m).toHaveLength(1);
  expect(m[0].channelId).toBe("general");
});

test("deuxième message de la même personne : envoyé à nouveau avec le même « tag » (une seule notification, qui peut resonner)", async () => {
  const un = await envoyer([{ jeton: "B", canal: "alertes" }]);
  const deux = await envoyer([{ jeton: "B", canal: "alertes" }]);
  expect(deux[0].tag).toBe(un[0].tag);
  expect(deux[0].channelId).toBe("alertes");
  expect(JSON.stringify(deux[0])).not.toMatch(/onlyAlertOnce|_contentAvailable/);
});

test("les deux migrations sont additives et ont un retour arrière", () => {
  const lire = (p) => fs.readFileSync(path.join(__dirname, "../..", p), "utf8").replace(/--[^\n]*/g, "");
  const canal = lire("supabase/migrations/20261230210000_canal_notifications.sql");
  expect(canal).not.toMatch(/\b(DROP|DELETE|TRUNCATE|RENAME)\b/);
  expect(canal).not.toContain("enregistrer_jeton_push");
  for (const n of ["20261230200000_cloche_sans_locaux", "20261230210000_canal_notifications"]) expect(fs.existsSync(path.join(__dirname, "../..", "supabase/retours_arriere/" + n + ".sql")), n).toBe(true);
});
