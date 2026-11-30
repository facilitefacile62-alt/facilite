const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

// Liste des offres de l'administration : « Retirer » refuse l'offre en modération. L'ancien « Archiver » écrivait le statut
// « archived », que la contrainte job_offers_status_check refuse : il échouait toujours.
const page = fs.readFileSync(path.join(__dirname, "../../src/app/admin/offres/page.js"), "utf8");

test("« Retirer » passe par la modération avec la décision « rejected », après confirmation", () => {
  const debut = page.indexOf("const handleRemoveOffer");
  expect(debut).toBeGreaterThan(-1);
  const fonction = page.slice(debut, page.indexOf("const filteredOffers", debut));
  expect(fonction.indexOf("window.confirm(")).toBeGreaterThan(-1);
  expect(fonction.indexOf("window.confirm(")).toBeLessThan(fonction.indexOf('supabase.rpc("moderate_job_offer"'));
  expect(fonction).toContain('decision: "rejected"');
  // La fonction SQL renvoie false sans erreur pour une offre sans compte recruteur : ce n'est pas un succès.
  expect(fonction).toContain("if (error || !ok)");
});

test("plus aucun bouton « Archiver » ni écriture d'un statut refusé par la base", () => {
  expect(page).not.toContain("Archiver l'offre");
  expect(page).not.toMatch(/status:\s*"archived"/);
  expect(page).toContain("onClick={() => handleRemoveOffer(offer)}");
});
