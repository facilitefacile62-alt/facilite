import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { recruteursPouvantRepondre } from "../../src/lib/relanceCandidatures.js";

const base = (profils, admins) => ({
  from: (table) => ({
    select: () => ({
      contains: async () => ({ data: profils, error: null }),
      eq: async () => ({ data: table === "user_roles" ? admins : [], error: null }),
    }),
  }),
});

test("seuls les recruteurs vérifiés non administrateurs peuvent recevoir une relance", async () => {
  const ids = await recruteursPouvantRepondre(base([{ id: "recruteur" }, { id: "facilite" }], [{ user_id: "facilite" }]));
  expect(ids).toEqual(["recruteur"]);
});

test("la relance des candidatures est filtrée sur ces recruteurs", () => {
  const route = fs.readFileSync(path.join(__dirname, "../../src/app/api/cron/reminders/route.js"), "utf8");
  expect(route).toContain('.in("recruiter_id", recruteurs)');
});
