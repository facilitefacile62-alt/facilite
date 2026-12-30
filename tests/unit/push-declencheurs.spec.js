const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");
const lire = (p) => fs.readFileSync(path.join(__dirname, "../..", p), "utf8");

const ID = "a0000000-0000-4000-8000-000000000001";
const messages = (extra = {}) => {
  const ligne = { id: ID, sender_id: "moi", receiver_id: "lui", created_at: new Date().toISOString(), ...extra };
  const filtres = [];
  const chaine = { select: () => chaine, eq: (c, v) => (filtres.push([c, v]), chaine), maybeSingle: async () => ({ data: filtres.every(([c, v]) => ligne[c] === v) ? ligne : null, error: null }) };
  const profil = { select: () => profil, eq: () => profil, maybeSingle: async () => ({ data: { full_name: "Moussa Kane" } }) };
  const compte = { eq: () => compte, then: (r) => r({ count: extra.nonLus ?? 1 }) };
  return { admin: { from: (t) => (t === "profiles" ? profil : { select: (_c, o) => (o?.head ? compte : chaine), eq: chaine.eq }) } };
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

test("le titre est le nom, le texte le début du message ; plusieurs non lus : une seule notification remplacée", async () => {
  const { notifierMessage } = await import("../../src/lib/push/message.js");
  const { apercuMessage, dateEtHeure } = await import("../../src/lib/push/apercu.js");
  const recu = [];
  const envoyer = async (_a, _u, _t, o) => recu.push(o);
  const id = (n) => `a0000000-0000-4000-8000-00000000000${n}`;
  await notifierMessage(messages({ id: id(2), content: "Bonjour,\nêtes-vous libre ? " + "x".repeat(200) }).admin, "moi", id(2), { envoyer });
  expect(recu[0].titre).toBe("Moussa Kane");
  expect(recu[0].corps.startsWith("Bonjour, êtes-vous libre ?")).toBe(true);
  expect(Array.from(recu[0].corps)).toHaveLength(100);
  expect(recu[0].lien).toBe("/chat/moi");
  expect(recu[0].tag).toBe("message:moi");
  await notifierMessage(messages({ id: id(3), content: "Salut", nonLus: 3, type_discussion: "MARKETPLACE" }).admin, "moi", id(3), { envoyer });
  expect(recu[1].corps).toBe("3 nouveaux messages · Salut");
  expect(recu[1].lien).toBe("/marketplace/chat/moi");
  expect(apercuMessage({ content: "📎 Fichier joint : cv.pdf", attachment_type: "pdf" })).toBe("📎 Document");
  expect(apercuMessage({ content: "x", attachment_type: "image" })).toBe("📷 Photo");
  expect(dateEtHeure(new Date("2026-12-31T14:30:00Z"))).toBe("31/12 à 14:30");
});

test("candidature et entretien : la notification part du serveur", () => {
  expect(lire("src/app/api/postuler/route.js")).toContain('envoyerNotification(getSupabaseAdmin(), offerRecruiterId, "candidatureRecue", {');
  expect(lire("src/app/api/interviews/create-room/route.js")).toContain('envoyerNotification(admin, application.user_id, "entretien", {');
  for (const f of ["src/lib/messages.js", "src/app/messagerie/MessagerieClient.js"]) expect(lire(f), f).toContain("prevenirDestinataire(supabase,");
});
