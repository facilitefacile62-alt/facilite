// Demande du 13/12/2026 : « pour le build, pas la peine de mettre Service et Établissement, seulement Article, sur toute la largeur ».
const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

const lire = (f) => fs.readFileSync(path.join(__dirname, "../..", f), "utf8");

for (const [nom, fichier] of [
  ["page d'une boutique (visiteur)", "mobile/src/app/marketplace/boutique/[id].tsx"],
  ["Ma boutique", "mobile/src/app/marketplace/vendre/ma-boutique.tsx"],
]) {
  test(`${nom} : en version boutiques, seul l'onglet « Article » est montré`, () => {
    const s = lire(fichier);
    expect(s).toContain("import { versionBoutique } from '@/lib/featureFlagsLogique';");
    expect(s).toContain(".filter((o) => o.id === 'article' || !versionBoutique()).map((o) => {");
    // l'onglet ouvert au départ est « Article » : les deux autres rubriques ne peuvent pas s'afficher sans leur bouton
    expect(s).toContain("useState<Onglet>('article')");
    expect((s.match(/setOnglet\(/g) || []).length).toBe(1);
  });
}
