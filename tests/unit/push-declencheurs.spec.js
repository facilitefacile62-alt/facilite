const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");
const lire = (p) => fs.readFileSync(path.join(__dirname, "../..", p), "utf8");

const ID = "a0000000-0000-4000-8000-000000000001";
const messages = (extra = {}) => {
  const ligne = { id: ID, sender_id: "moi", receiver_id: "lui", created_at: new Date().toISOString(), ...extra };
  const filtres = [];
  const chaine = { select: () => chaine, eq: (c, v) => (filtres.push([c, v]), chaine), maybeSingle: async () => ({ data: filtres.every(([c, v]) => ligne[c] === v) ? ligne : null, error: null }) };
  return { admin: { from: () => chaine } };
};

test("nouveau message : seul l'expéditeur peut le signaler, le destinataire vient de la base, une seule fois", async () => {
  const { notifierMessage } = await import("../../src/lib/push/message.js");
  const envois = [];
  const envoyer = async (_a, userId, type) => envois.push([userId, type]);
  expect(await notifierMessage(messages().admin, "intrus", ID, { envoyer })).toBe(false);
  expect(await notifierMessage(messages({ receiver_id: null }).admin, "moi", ID, { envoyer })).toBe(false);
  expect(await notifierMessage(messages({ created_at: "2020-01-01T00:00:00Z" }).admin, "moi", ID, { envoyer })).toBe(false);
  expect(await notifierMessage(messages().admin, "moi", ID, { envoyer })).toBe(true);
  expect(await notifierMessage(messages().admin, "moi", ID, { envoyer })).toBe(false);
  expect(envois).toEqual([["lui", "message"]]);
});

test("candidature et entretien : la notification part du serveur", () => {
  expect(lire("src/app/api/postuler/route.js")).toContain('envoyerNotification(getSupabaseAdmin(), offerRecruiterId, "candidatureRecue")');
  expect(lire("src/app/api/interviews/create-room/route.js")).toContain('envoyerNotification(admin, application.user_id, "candidature")');
  for (const f of ["src/lib/messages.js", "src/app/messagerie/MessagerieClient.js"]) expect(lire(f), f).toContain("prevenirDestinataire(supabase,");
});
