const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");
const ts = require("typescript");
const lire = (p) => fs.readFileSync(path.join(__dirname, "../..", p), "utf8").replace(/\r\n/g, "\n");
const ADMIN = "admin", CANDIDAT = "candidat";

// Le VRAI src/lib/messages.js, avec une base simulée qui retient ce qui est écrit.
function chargerMessages(conversations) {
  const ecrits = [];
  const supabase = {
    from(table) {
      let ligne = null;
      const c = {
        select: () => c, or: () => c, limit: () => c, eq: () => c,
        insert: (l) => { ligne = { id: table === "messages" ? "m1" : "conv-neuve", ...l }; ecrits.push([table, ligne]); if (table === "conversations") conversations.push(ligne); return c; },
        maybeSingle: async () => ({ data: conversations[0] || null, error: null }),
        single: async () => ({ data: ligne, error: null }),
      };
      return c;
    },
  };
  const js = ts.transpileModule(lire("src/lib/messages.js"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  new Function("require", "exports", js)((n) => (n === "./supabase" || n === "@/lib/supabase" ? { supabase } : n.endsWith("prevenir") ? { prevenirDestinataire: () => {} } : {}), exports);
  return { messages: exports, ecrits };
}

for (const [cas, existantes, attendue] of [["conversation existante", [{ id: "conv-1" }], "conv-1"], ["aucune conversation : créée", [], "conv-neuve"]]) {
  test(`réponse du support (${cas}) : elle est rangée dans la conversation, visible dans l'application`, async () => {
    const { messages, ecrits } = chargerMessages([...existantes]);
    const { data } = await messages.envoyerReponseSupport({ adminId: ADMIN, userId: CANDIDAT, content: "Bonjour" });
    expect(data.conversation_id).toBe(attendue);
    expect(data).toMatchObject({ sender_id: ADMIN, receiver_id: CANDIDAT, type_discussion: "SUPPORT" });
    expect(ecrits.filter(([t]) => t === "conversations")).toHaveLength(existantes.length ? 0 : 1);
    expect(lire("src/app/admin/support/page.js")).toContain("envoyerReponseSupport({ adminId: adminSession.user.id, userId: selectedUserId, content })");
  });
}

test("sur le site, la réponse reste dans le fil « Support » de l'utilisateur (conversation avec l'équipe non classée Locaux)", async () => {
  const { repartirConversationsDirectes } = await import("../../src/lib/conversationsDirectes.js");
  const r = repartirConversationsDirectes({ mesConversations: [{ id: "conv-1", user_1_id: CANDIDAT, user_2_id: ADMIN }], messages: [{ conversationId: "conv-1", typeDiscussion: "SUPPORT" }], userId: CANDIDAT, adminId: ADMIN });
  expect(r.messagesSupport).toHaveLength(1);
});

test("entretien : la conversation reçoit un aperçu, seulement si le message est bien enregistré", () => {
  const route = lire("src/app/api/interviews/create-room/route.js");
  expect(route).toContain('} else if (conversationId) {');
  expect(route).toContain('.update({ last_message: annonce.slice(0, 200)');
});

test("cloche : un message de Locaux ne déclenche plus l'alerte « recruteur » de Facilité", () => {
  const m = lire("supabase/migrations/20261230200000_cloche_sans_locaux.sql");
  expect(m).toContain("WHEN (NEW.type_discussion IS DISTINCT FROM 'MARKETPLACE')");
  expect(m).not.toMatch(/\b(DELETE|UPDATE|ALTER TABLE|DROP TABLE|INSERT INTO)\b/);
});
