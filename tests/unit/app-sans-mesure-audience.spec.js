// Clarity et Plausible ne sont jamais chargés dans l'application mobile
// (déclarations Google et Apple : aucun suivi). Le site ouvert dans un
// navigateur les garde.
import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { mesureAudienceAutorisee } from "../../src/lib/mesureAudience.js";

const layout = fs.readFileSync(path.join(process.cwd(), "src/app/layout.js"), "utf8").replace(/\r\n/g, "\n");

test("navigateur ordinaire : mesure autorisée", () => {
  expect(mesureAudienceAutorisee({ cookieAppEmbed: "", userAgent: "Mozilla/5.0 (Linux; Android 14) Chrome/130" })).toBe(true);
  expect(mesureAudienceAutorisee()).toBe(true);
});

test("dans l'application : jamais, par le cookie ou par le user-agent", () => {
  expect(mesureAudienceAutorisee({ cookieAppEmbed: "1", userAgent: "Mozilla/5.0" })).toBe(false);
  expect(mesureAudienceAutorisee({ userAgent: "Mozilla/5.0 (iPhone) FaciliteApp/ios" })).toBe(false);
  expect(mesureAudienceAutorisee({ userAgent: "Mozilla/5.0 (Linux; Android 14) FaciliteApp/android" })).toBe(false);
});

test("la mise en page ne charge les deux outils que sous cette condition", () => {
  const debut = layout.indexOf('process.env.NODE_ENV === "production" && avecMesure && (');
  expect(debut).toBeGreaterThan(-1);
  for (const marque of ["clarity.ms/tag", "plausible.io/js", "plausible.init"]) {
    expect(layout.indexOf(marque)).toBeGreaterThan(debut);
    expect(layout.slice(0, debut)).not.toContain(marque);
  }
});
