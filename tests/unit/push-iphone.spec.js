const { test, expect } = require("@playwright/test");

// Envoi vers un iPhone : chiffre sur l'icône et un seul avis par conversation ; Android inchangé.
const envoyer = () => import("../../src/lib/push/envoyer.js");

function base(appareils, { nonLus = 3, compteRate = false } = {}) {
  const lectures = [];
  return {
    lectures,
    from: (table) => {
      lectures.push(table);
      if (table === "push_tokens") return { select: () => ({ eq: async () => ({ data: appareils, error: null }) }), delete: () => ({ in: async () => {} }) };
      const q = { select: () => q, eq: () => q, then: (ok, ko) => Promise.resolve(compteRate ? { count: null, error: { message: "coupure" } } : { count: nonLus, error: null }).then(ok, ko) };
      return q;
    },
  };
}
async function envoi(admin, options = {}) {
  const { envoyerNotification } = await envoyer();
  let corps;
  const fetchImpl = async (_url, { body }) => ((corps = JSON.parse(body)), { ok: true, json: async () => ({ data: corps.map(() => ({ status: "ok" })) }) });
  await envoyerNotification(admin, "u1", "message", { titre: "Moussa Kane", corps: "Salut", lien: "/chat/c1", tag: "message:p1", fetchImpl, jetonExpo: null, ...options });
  return corps;
}

test("iPhone : chiffre, remplacement et rangement par conversation ; rien d'Android", async () => {
  const [m] = await envoi(base([{ jeton: "I", plateforme: "ios" }]));
  expect(m).toMatchObject({ to: "I", title: "Facilité · Moussa Kane", body: "Salut", sound: "default", badge: 3, collapseId: "message:p1", threadId: "message:p1", data: { lien: "/chat/c1", tag: "message:p1" } });
  expect(m.channelId).toBeUndefined();
  expect(m.tag).toBeUndefined();
});

test("Android : comme avant, et les messages non lus ne sont pas comptés quand il n'y a que des Android", async () => {
  const admin = base([{ jeton: "A", canal: "alertes", plateforme: "android" }]);
  const [m] = await envoi(admin);
  expect(m).toMatchObject({ channelId: "alertes", tag: "message:p1", threadId: "conversations" });
  for (const champ of ["badge", "collapseId"]) expect(m[champ]).toBeUndefined();
  expect(admin.lectures).toEqual(["push_tokens"]);
});

test("compte des messages en panne : la notification part quand même, sans chiffre", async () => {
  const [m] = await envoi(base([{ jeton: "I", plateforme: "ios" }], { compteRate: true }));
  expect(m.to).toBe("I");
  expect(m.badge).toBeUndefined();
});
