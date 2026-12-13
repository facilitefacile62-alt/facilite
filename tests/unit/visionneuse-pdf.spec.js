const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Les documents (CV, lettres) sont affichés DANS l'application : leur adresse ne part chez aucun service tiers.
 * Avant le 13/12/2026, l'application Android passait par la visionneuse en ligne de Google.
 */
const APP = path.join(__dirname, "../../mobile");
const lire = (p) => fs.readFileSync(path.join(APP, p), "utf8").replace(/\r\n/g, "\n");
const tousLesFichiers = (dossier) =>
  fs.readdirSync(path.join(APP, dossier), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? tousLesFichiers(`${dossier}/${e.name}`) : /\.tsx?$/.test(e.name) ? [`${dossier}/${e.name}`] : []
  );

test("aucune visionneuse en ligne dans le code de l'application", () => {
  for (const f of tousLesFichiers("src")) expect(lire(f), f).not.toMatch(/docs\.google\.com|gview|view\.officeapps\.live\.com/);
});

test("sur Android la visionneuse et la vignette passent par le même affichage local", () => {
  expect(lire("src/app/document.tsx")).toContain("Platform.OS === 'android' ? (");
  expect(lire("src/app/document.tsx")).toContain("source={{ html: htmlPdf(lien) }}");
  expect(lire("src/components/ApercuDocument.tsx")).toContain("htmlPdf(url, { premiereSeulement: true })");
});

test("le code affiché ne s'adresse qu'à la bibliothèque et au fichier, sans exécution de code venu du PDF", async () => {
  const { htmlPdf, PAGES_MAX } = await import("../../mobile/src/lib/htmlPdf.ts");
  const url = "https://exemple.supabase.co/storage/v1/object/sign/resumes/a/cv.pdf?token=abc";
  for (const html of [htmlPdf(url), htmlPdf(url, { premiereSeulement: true })]) {
    expect(html).toContain("isEvalSupported: false");
    const adresses = [...html.matchAll(/https?:\/\/[^'"\s)]+/g)].map((m) => new URL(m[0]).host);
    expect([...new Set(adresses)].sort()).toEqual(["cdnjs.cloudflare.com", "exemple.supabase.co"]);
  }
  expect(htmlPdf(url)).toContain(`Math.min(pdf.numPages, ${PAGES_MAX})`);
  expect(htmlPdf(url, { premiereSeulement: true })).toContain("var total = 1;");
});

test("une adresse piégée ne peut pas ajouter son propre code", async () => {
  const { htmlPdf } = await import("../../mobile/src/lib/htmlPdf.ts");
  const html = htmlPdf("https://x.test/a.pdf</script><script>alert(1)</script>");
  expect(html).not.toContain("<script>alert(1)");
  expect(html.match(/<\/script>/g)).toHaveLength(2);
});
