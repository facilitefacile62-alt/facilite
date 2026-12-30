const { test, expect } = require("@playwright/test");

// Base simulée : une ligne par table et par personne.
const base = (tables) => ({
  from: (table) => {
    let id;
    const q = { select: () => q, limit: () => q, eq: (c, v) => ((c === "id" || c === "user_id" || c === "owner_id") && (id = v), q), maybeSingle: async () => ({ data: tables[table]?.[id] || null }) };
    return q;
  },
});
const db = base({
  profiles: { c: { full_name: "Awa Ndiaye Fall" }, v: { full_name: "Ibou Sarr" }, r: { full_name: "Moussa Kane" }, a: { full_name: "Admin" } },
  marketplace_stores: { v: { nom: "Boutique Sarr" } },
  recruiter_profiles: { r: { company_name: "Dem Dikk SA" } },
  user_roles: { a: { role: "admin" } },
});

test("entreprise, boutique, Support, sinon la personne ; nom masqué dans Locaux", async () => {
  const { nomAffiche } = await import("../../src/lib/push/identite.js");
  expect(await nomAffiche(db, "r", false)).toBe("Dem Dikk SA");
  expect(await nomAffiche(db, "v", true)).toBe("Boutique Sarr");
  expect(await nomAffiche(db, "a", false)).toBe("Support RH Facilité");
  expect(await nomAffiche(db, "c", false)).toBe("Awa Ndiaye Fall");
  expect(await nomAffiche(db, "c", true)).toBe("Awa N.");
  expect(await nomAffiche(db, "v", false)).toBe("Ibou Sarr");
  expect(await nomAffiche(db, "inconnu", true)).toBe("");
});
