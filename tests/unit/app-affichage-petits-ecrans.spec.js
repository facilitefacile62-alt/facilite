const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");
const ts = require("typescript");

/**
 * Application native, petits écrans (14/11/2026) — défauts relevés en photographiant l'application sur 14 tailles de téléphone (320×568 à 430×932).
 * Ces tests relisent les sources et exécutent la fonction pure ; la mesure réelle se fait dans l'aperçu web de l'application.
 */
const racine = path.join(__dirname, "../..");
const lire = (p) => fs.readFileSync(path.join(racine, p), "utf8").replace(/\r\n/g, "\n");
const charger = (rel) => {
  const code = ts.transpileModule(fs.readFileSync(path.join(racine, rel), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const module_ = { exports: {} };
  new Function("exports", "module", code)(module_.exports, module_);
  return module_.exports;
};

test("point 1 — barre du bas : le libellé tient sur UNE ligne à toutes les tailles (avant : « Autour de / moi » sur deux lignes à 320 et 344 px)", () => {
  const { tailleLibelleOnglet, TAILLE_LIBELLE_NORMALE, TAILLE_LIBELLE_MIN } = charger("mobile/src/lib/tailleLibelleOnglet.ts");
  expect(TAILLE_LIBELLE_NORMALE).toBe(10.5);
  expect(TAILLE_LIBELLE_MIN).toBe(8);
  // valeurs mesurées dans l'aperçu : 14 tailles de téléphone, 5 onglets
  const attendu = { 320: 8.3, 344: 9, 360: 9.4, 375: 9.9, 384: 10.1, 390: 10.3, 393: 10.4, 412: 10.5, 414: 10.5, 430: 10.5 };
  for (const [largeur, taille] of Object.entries(attendu)) expect(tailleLibelleOnglet(Number(largeur), 5)).toBe(taille);
  // « Autour de moi » mesure 6,83 em en gras (71,7 px à 10,5 px) : il doit toujours tenir dans son onglet
  for (const largeur of [320, 344, 360, 375, 384, 390, 393, 412, 414, 430]) {
    const tailleLue = tailleLibelleOnglet(largeur, 5);
    expect(6.83 * tailleLue).toBeLessThanOrEqual(largeur / 5 - 3);
  }
  // jamais au-dessus de la taille normale, jamais sous le plancher ; valeurs absurdes : taille normale
  expect(tailleLibelleOnglet(1000, 5)).toBe(10.5);
  expect(tailleLibelleOnglet(200, 5)).toBe(8);
  expect(tailleLibelleOnglet(0, 5)).toBe(10.5);
  expect(tailleLibelleOnglet(360, 0)).toBe(10.5);
  // plus l'écran est large, plus la police grandit (jamais l'inverse)
  let precedent = 0;
  for (let l = 300; l <= 450; l += 5) { const t = tailleLibelleOnglet(l, 5); expect(t).toBeGreaterThanOrEqual(precedent); precedent = t; }
});

test("point 1 — les deux barres du bas (Facilité et Locaux) : une ligne, taille adaptée, pas agrandie par la police du téléphone", () => {
  for (const f of ["FaciliteBottomBar", "MarketplaceBottomBar"]) {
    const s = lire(`mobile/src/components/${f}.tsx`);
    expect(s).toContain("import { tailleLibelleOnglet } from '@/lib/tailleLibelleOnglet';");
    expect(s).toContain("useWindowDimensions");
    expect(s).toContain("numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} allowFontScaling={false}");
    expect(s).toContain("style={{ color: couleur, fontSize: tailleLibelle }}");
    expect(s).not.toContain('className="text-[10.5px] font-bold mt-0.5"');
  }
  expect(lire("mobile/src/components/FaciliteBottomBar.tsx")).toContain("tailleLibelleOnglet(largeurEcran, entreesVisibles.length)");
  expect(lire("mobile/src/components/MarketplaceBottomBar.tsx")).toContain("tailleLibelleOnglet(largeurEcran, ENTREES.length)");
});

test("point 2 — Messages : les pastilles de filtre passent à la ligne au lieu d'être coupées à droite (avant : « Support » et « Stages » perdus jusqu'à 414 px de large)", () => {
  const m = lire("mobile/src/app/(tabs)/messages.tsx");
  expect(m).toContain('<View className="flex-row flex-wrap gap-2 px-4 pb-3.5">\n          {PUCES.map((puce) => (');
  expect(m).not.toContain('<View className="flex-row gap-2 px-4 pb-3.5">');
});

test("point 3 — Candidature spontanée : les deux filtres passent à la ligne (avant : « Stations-Services » dépassait de l'écran jusqu'à 384 px de large)", () => {
  const c = lire("mobile/src/app/candidature-spontanee.tsx");
  expect(c).toContain('<View className="flex-row flex-wrap gap-2 mt-4">');
  expect(c).not.toContain('<View className="flex-row gap-2 mt-4">\n                <Pressable\n                  onPress={() => setFiltre(\'toutes\')}');
});
