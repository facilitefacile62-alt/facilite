const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/** Décision du 13/12/2026 : la version envoyée aux boutiques n'a aucune fonction d'IA. */
const lire = (p) => fs.readFileSync(path.join(__dirname, "../../mobile/src", p), "utf8").replace(/\r\n/g, "\n");

test("dans la version boutique : ni badge « compatible », ni « Réponses de l'IA », ni « Recherche IA », ni CV envoyé à l'IA", () => {
  expect(lire("lib/useCandidateMatchScores.ts")).toContain("if (!userId || versionBoutique()) {");
  expect(lire("lib/candidature.ts")).toContain("if (versionBoutique()) formData.append('sans_ia', '1');");
  expect(lire("app/(tabs)/offres.tsx")).toContain("{versionBoutique() ? 'Rechercher' : 'Recherche IA'}");
  expect(lire("app/chat/[id].tsx")).toMatch(/\{versionBoutique\(\) \? null : \(\s*<Pressable\s*onPress=\{\(\) => \{\s*setMenuOuvert\(false\);\s*setModalIa\(true\);/);
});

test("la version boutique se signale aux pages du site, et la tuile « Mise à jour » n'existe que s'il y a une mise à jour", () => {
  expect(lire("lib/biensNumeriques.ts")).toContain("versionBoutique() ? 'FaciliteBoutique/1' : undefined");
  const menu = lire("app/menu.tsx");
  expect(menu).toContain("const tuileMaj = maj.disponible ? [TUILE_MAJ] : [];");
  expect(menu).not.toMatch(/filtre\([^\n]*[^.]TUILE_MAJ/);
});
