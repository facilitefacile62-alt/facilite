const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

const page = fs.readFileSync(path.resolve(__dirname, "../../src/app/confidentialite/page.js"), "utf8");

test.describe("Confidentialité : « Continuer avec Apple » et application iPhone", () => {
  test("le paragraphe Apple est présent et dit les autorisations de l'application", () => {
    expect(page).toContain("Continuer avec Apple (application iPhone)");
    expect(page).toContain("adresse masquée fournie par Apple");
    for (const mot of ["appareil photo", "photothèque", "micro", "position"]) expect(page).toContain(mot);
  });

  test("la page ne promet pas encore la révocation du jeton Apple (non codée en ligne)", () => {
    expect(page).not.toContain("compte Apple est déconnecté");
    expect(page).not.toContain("révoqu\u00e9 de Facilit\u00e9");
  });
});
