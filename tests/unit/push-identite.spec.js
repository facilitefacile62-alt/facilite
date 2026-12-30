const { test, expect } = require("@playwright/test");

// Base simulée : une ligne par table et par personne.
const base = (tables) => ({
  rpc: async (nom, args) => ({ data: nom === "publieur_recoit_les_candidatures" && Boolean(tables.verifies?.[args.p_publieur_id]) }),
  from: (table) => {
    let id;
    let lignes = [];
    const filtres = {};
    const q = {
      select: () => q,
      limit: () => q,
      order: () => {
        lignes = [...lignes].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
        return q;
      },
      eq: (c, v) => ((filtres[c] = v), ["id", "user_id", "owner_id"].includes(c) && ((id = v), (lignes = [].concat(tables[table]?.[id] || []))), q),
      maybeSingle: async () => ({ data: lignes[0] || null }),
      // Messages : la notification compte les non lus et relit le message.
      then: (ok) => ok({ count: 1 }),
    };
    if (table === "messages") q.maybeSingle = async () => ({ data: tables.messages[filtres.id] || null });
    return q;
  },
});
const fiche = (entreprise) => ({ company_name: entreprise });
const db = base({
  profiles: { c: { full_name: "Awa Ndiaye Fall" }, v: { full_name: "Ibou Sarr" }, p: { full_name: "Moussa Kane" }, q: { full_name: "Fatou Diop" }, g: { full_name: "Omar Ba" }, a: { full_name: "Admin" } },
  marketplace_stores: { v: { nom: "Boutique Sarr" } },
  recruiter_profiles: { p: fiche("Facilité Démonstration"), g: fiche("Entreprise Gratuite"), a: fiche("Entreprise Admin") },
  recruiter_plans: { p: { active: true }, q: { active: true }, a: { active: true } },
  verifies: { p: true, q: true, g: true },
  user_roles: { a: { role: "admin" } },
});
const nom = async (id, locaux = false) => (await import("../../src/lib/push/identite.js")).nomAffiche(db, id, locaux);

test("recruteur premium avec fiche : l'entreprise ; premium sans fiche : la personne", async () => {
  expect(await nom("p")).toBe("Facilité Démonstration");
  expect(await nom("q")).toBe("Fatou Diop");
});

test("sans formule (offre non premium) : jamais le nom de l'entreprise ; l'administrateur parle au nom de Facilité", async () => {
  expect(await nom("g")).toBe("Omar Ba");
  expect(await nom("a")).toBe("Support RH Facilité");
});

test("vendeur avec boutique dans Locaux ; particulier au nom masqué", async () => {
  expect(await nom("v", true)).toBe("Boutique Sarr");
  expect(await nom("v")).toBe("Ibou Sarr");
  expect(await nom("c", true)).toBe("Awa N.");
  expect(await nom("c")).toBe("Awa Ndiaye Fall");
  expect(await nom("inconnu", true)).toBe("");
});

test("plusieurs expéditeurs en même temps : une notification par discussion, chacune avec son nom", async () => {
  const { notifierMessage } = await import("../../src/lib/push/message.js");
  const quand = new Date().toISOString();
  const message = (sender_id, type_discussion) => ({ sender_id, receiver_id: "moi", created_at: quand, content: "Bonjour", type_discussion, conversation_id: `conv-${sender_id}` });
  const boite = base({
    messages: { m1: message("v", "MARKETPLACE"), m2: message("p", "ECHANGE"), m3: message("c", "ECHANGE") },
    profiles: { c: { full_name: "Awa Ndiaye Fall" } },
    marketplace_stores: { v: { nom: "Boutique Sarr" } },
    recruiter_profiles: { p: fiche("Facilité Démonstration") },
    recruiter_plans: { p: { active: true } },
    verifies: { p: true },
  });
  const envois = [];
  const envoyer = async (_a, _u, _t, o) => void envois.push(o);
  for (const [m, s] of [["m1", "v"], ["m2", "p"], ["m3", "c"]]) await notifierMessage(boite, s, m, { envoyer });
  expect(envois.map((e) => e.titre)).toEqual(["Boutique Sarr", "Facilité Démonstration", "Awa Ndiaye Fall"]);
  expect(new Set(envois.map((e) => e.tag)).size).toBe(3);
});

test("vendeur à plusieurs boutiques : la plus récente", async () => {
  const { nomAffiche } = await import("../../src/lib/push/identite.js");
  const deux = base({ marketplace_stores: { v: [{ nom: "Ancienne", created_at: "2026-01-01" }, { nom: "Récente", created_at: "2026-12-01" }] } });
  expect(await nomAffiche(deux, "v", true)).toBe("Récente");
});

test("plusieurs vendeurs en même temps : un nom et une notification chacun", async () => {
  const { notifierMessage } = await import("../../src/lib/push/message.js");
  const quand = new Date().toISOString();
  const message = (sender_id) => ({ sender_id, receiver_id: "moi", created_at: quand, content: "Disponible", type_discussion: "MARKETPLACE", conversation_id: `conv-${sender_id}` });
  const boite = base({ messages: { v1m: message("v1"), v2m: message("v2") }, marketplace_stores: { v1: { nom: "Boutique Un" }, v2: { nom: "Boutique Deux" } } });
  const envois = [];
  for (const s of ["v1", "v2"]) await notifierMessage(boite, s, `${s}m`, { envoyer: async (_a, _u, _t, o) => void envois.push(o) });
  expect(envois.map((e) => e.titre)).toEqual(["Boutique Un", "Boutique Deux"]);
  expect(new Set(envois.map((e) => e.tag)).size).toBe(2);
});
