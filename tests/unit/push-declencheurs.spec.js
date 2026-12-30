const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");
const lire = (p) => fs.readFileSync(path.join(__dirname, "../..", p), "utf8");

const ID = "a0000000-0000-4000-8000-000000000001";
const CONV = "c0000000-0000-4000-8000-00000000000c";
// Base simulée : chaque filtre est réellement appliqué, pour que « la conversation » ne puisse pas être confondue avec « la personne ».
function base({ messages = [], conversations = [{ id: CONV, user_1_id: "moi", user_2_id: "lui" }] }) {
  const tables = { messages, conversations, profiles: [{ id: "moi", full_name: "Moussa Kane" }] };
  return {
    from(table) {
      let lignes = [...tables[table]], compter = false, cree = null;
      const c = {
        select: (_c, o) => ((compter = !!o?.head), c),
        eq: (k, v) => ((lignes = lignes.filter((l) => l[k] === v)), c),
        or: (texte) => {
          const paires = [...texte.matchAll(/and\(user_1_id\.eq\.([^,]+),user_2_id\.eq\.([^)]+)\)/g)];
          lignes = lignes.filter((l) => paires.some((p) => l.user_1_id === p[1] && l.user_2_id === p[2]));
          return c;
        },
        limit: () => c,
        insert: (l) => ((cree = { id: CONV, ...l }), tables[table].push(cree), c),
        single: async () => ({ data: cree, error: null }),
        maybeSingle: async () => ({ data: lignes[0] || null, error: null }),
        then: (r) => r(compter ? { count: lignes.length } : { data: lignes, error: null }),
      };
      return c;
    },
  };
}
const message = (n, extra = {}) => ({ id: `a0000000-0000-4000-8000-00000000000${n}`, sender_id: "moi", receiver_id: "lui", created_at: new Date().toISOString(), is_read: false, conversation_id: CONV, type_discussion: "ECHANGE", content: "Salut", ...extra });

async function envoi(n, messages, conversations) {
  const { notifierMessage } = await import("../../src/lib/push/message.js");
  const recu = [];
  await notifierMessage(base({ messages, conversations }), "moi", message(n).id, { envoyer: async (_a, _u, _t, o) => recu.push(o) });
  return recu[0];
}

test("nouveau message : seul l'expéditeur peut le signaler, le destinataire vient de la base, une seule fois", async () => {
  const { notifierMessage } = await import("../../src/lib/push/message.js");
  const envois = [];
  const envoyer = async (_a, userId, type) => envois.push([userId, type]);
  const id = message(1).id;
  const avec = (extra) => base({ messages: [message(1, extra)] });
  expect(await notifierMessage(avec(), "intrus", id, { envoyer })).toBe(false);
  expect(await notifierMessage(avec({ receiver_id: null }), "moi", id, { envoyer })).toBe(false);
  expect(await notifierMessage(avec({ created_at: "2020-01-01T00:00:00Z" }), "moi", id, { envoyer })).toBe(false);
  expect(await notifierMessage(avec(), "moi", id, { envoyer })).toBe(true);
  expect(await notifierMessage(avec(), "moi", id, { envoyer })).toBe(false);
  expect(envois).toEqual([["lui", "message"]]);
});

test("le lien porte la CONVERSATION (jamais la personne), sur la bonne plateforme", async () => {
  // Facilité, support, candidature
  for (const [n, type] of [[2, "ECHANGE"], [3, "SUPPORT"], [4, "OFFRE"]]) expect((await envoi(n, [message(n, { type_discussion: type })])).lien).toBe("/chat/" + CONV);
  // Locaux
  expect((await envoi(5, [message(5, { type_discussion: "MARKETPLACE" })])).lien).toBe("/marketplace/chat/" + CONV);
  // réponse non marquée dans une conversation de Locaux : reste à Locaux ; une candidature dans la même conversation reste à Facilité
  const ancien = message(1, { type_discussion: "MARKETPLACE" });
  expect((await envoi(6, [ancien, message(6, { type_discussion: null })])).lien).toBe("/marketplace/chat/" + CONV);
  expect((await envoi(7, [ancien, message(7, { type_discussion: "OFFRE" })])).lien).toBe("/chat/" + CONV);
  // message sans conversation_id (écrit par le site) : retrouvée par les deux personnes ; introuvable : la liste
  expect((await envoi(8, [message(8, { conversation_id: null })])).lien).toBe("/chat/" + CONV);
  expect((await envoi(9, [message(9, { conversation_id: null })], [])).lien).toBe("/messages");
});

test("le titre est le nom, le texte le début du message ; plusieurs non lus : une seule notification remplacée", async () => {
  const { apercuMessage, dateEtHeure } = await import("../../src/lib/push/apercu.js");
  const long = await envoi(0, [message(0, { content: "Bonjour,\nêtes-vous libre ? " + "x".repeat(200) })]);
  expect(long.titre).toBe("Moussa Kane");
  expect(long.corps.startsWith("Bonjour, êtes-vous libre ?")).toBe(true);
  expect(Array.from(long.corps)).toHaveLength(100);
  expect(long.tag).toBe("message:moi");
  const { notifierMessage } = await import("../../src/lib/push/message.js");
  const recu = [];
  const trois = [message(1), message(2), { ...message(3), id: "a0000000-0000-4000-8000-0000000000aa" }];
  await notifierMessage(base({ messages: trois }), "moi", trois[2].id, { envoyer: async (_a, _u, _t, o) => recu.push(o) });
  expect(recu[0].corps).toBe("3 nouveaux messages · Salut");
  expect(apercuMessage({ content: "📎 Fichier joint : cv.pdf", attachment_type: "pdf" })).toBe("📎 Document");
  expect(apercuMessage({ content: "x", attachment_type: "image" })).toBe("📷 Photo");
  expect(dateEtHeure(new Date("2026-12-31T14:30:00Z"))).toBe("31/12 à 14:30");
});

test("entretien sans conversation : elle est créée, le message y est rangé, la notification y mène", async () => {
  const { conversationEntre, lienDiscussion } = await import("../../src/lib/push/destination.js");
  const admin = base({ conversations: [] });
  expect(await conversationEntre(admin, "moi", "lui")).toBeNull();
  expect(lienDiscussion(await conversationEntre(admin, "moi", "lui", { creer: true }))).toBe("/chat/" + CONV);
  const route = lire("src/app/api/interviews/create-room/route.js");
  expect(route).toContain("conversation_id: conversationId,");
  expect(route).toContain("lien: lienDiscussion(conversationId),");
  expect(lire("src/app/api/postuler/route.js")).toContain("lien: lienDiscussion(conversationId),");
  for (const f of ["src/app/api/postuler/route.js", "src/app/api/interviews/create-room/route.js"]) expect(lire(f), f).not.toMatch(/lien: `\/chat\/\$\{user\.id\}/);
});

test("candidature et entretien : la notification part du serveur", () => {
  expect(lire("src/app/api/postuler/route.js")).toContain('envoyerNotification(getSupabaseAdmin(), offerRecruiterId, "candidatureRecue", {');
  expect(lire("src/app/api/interviews/create-room/route.js")).toContain('envoyerNotification(admin, application.user_id, "entretien", {');
  for (const f of ["src/lib/messages.js", "src/app/messagerie/MessagerieClient.js"]) expect(lire(f), f).toContain("prevenirDestinataire(supabase,");
});
