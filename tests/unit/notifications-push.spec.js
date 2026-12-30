const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

const lire = (p) => fs.readFileSync(path.join(__dirname, "../..", p), "utf8");
const module_ = () => import("../../src/lib/push/envoyer.js");

function fausseBase(jetons, supprimes) {
  return { from: () => ({ select: () => ({ eq: async () => ({ data: jetons.map((jeton) => ({ jeton })) }) }), delete: () => ({ in: async (_c, v) => supprimes.push(...v) }) }) };
}

test("texte par défaut sans donnée de personne ; le jeton mort est supprimé", async () => {
  const { envoyerNotification } = await module_();
  const supprimes = [];
  let corps;
  const fetchImpl = async (_u, o) => {
    corps = JSON.parse(o.body);
    return { ok: true, json: async () => ({ data: [{ status: "ok" }, { status: "error", details: { error: "DeviceNotRegistered" } }] }) };
  };
  expect(await envoyerNotification(fausseBase(["a", "b"], supprimes), "u1", "message", { fetchImpl })).toEqual({ envoyees: 1 });
  expect(supprimes).toEqual(["b"]);
  expect(corps[0].channelId).toBe("general");
  expect(corps[0].body).toBe("Ouvrez FFacilite pour le lire.");
  expect(corps[0].tag).toBeUndefined();
});

test("une panne d'envoi ne lève jamais ; type inconnu ou aucun appareil : aucun appel", async () => {
  const { envoyerNotification } = await module_();
  const appel = async () => {
    throw new Error("réseau");
  };
  expect(await envoyerNotification(fausseBase(["a"], []), "u1", "message", { fetchImpl: appel })).toEqual({ envoyees: 0 });
  expect(await envoyerNotification(fausseBase([], []), "u1", "message", { fetchImpl: appel })).toEqual({ envoyees: 0 });
  expect(await envoyerNotification(fausseBase(["a"], []), "u1", "inconnu", { fetchImpl: appel })).toEqual({ envoyees: 0 });
});

test("migration : table fermée aux applications, fonctions à chemin figé, retour arrière présent", () => {
  const sql = lire("supabase/migrations/20261230120000_notifications_push.sql");
  expect(sql).toContain("ENABLE ROW LEVEL SECURITY");
  expect(sql).toContain("REVOKE ALL ON public.push_tokens FROM PUBLIC, anon, authenticated");
  expect(sql).toContain("ON DELETE CASCADE");
  expect(sql.match(/SECURITY DEFINER SET search_path = public, pg_temp/g)).toHaveLength(2);
  expect(lire("supabase/retours_arriere/20261230120000_notifications_push.sql")).toContain("DROP TABLE IF EXISTS public.push_tokens");
});
