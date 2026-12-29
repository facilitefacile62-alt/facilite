// /api/postuler : répondre dès que la candidature est enregistrée ; un renvoi ne crée rien.
const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

const route = fs.readFileSync(path.join(__dirname, "..", "..", "src/app/api/postuler/route.js"), "utf8").replace(/\r\n/g, "\n");
const apres = route.indexOf("const apresReponse = async");

test("messagerie, e-mails et analyse du CV passent après la réponse", () => {
  expect(apres).toBeGreaterThan(route.indexOf('.from("candidatures")\n      .insert('));
  for (const lent of ["resend.emails.send", '.from("chat-attachments")', "await extractAndEmbedResume"]) {
    expect(route.indexOf(lent), lent).toBeGreaterThan(apres);
  }
  expect(route).toContain("after(async () => {");
});

test("déjà postulé : réponse avant tout téléversement", () => {
  const controle = route.indexOf("Idempotence");
  expect(controle).toBeGreaterThan(0);
  expect(controle).toBeLessThan(route.indexOf(".upload(storagePath"));
});

test("sans_ia : aucune analyse pour l'application des boutiques", () => {
  expect(route).toContain('const sansIA = formData.get("sans_ia") === "1";');
  expect(route).toContain("if (!sansIA) aAnalyser.push(");
});
