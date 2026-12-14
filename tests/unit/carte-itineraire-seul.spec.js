// Demande du 14/12/2026 : « enlève Démarrer ; quand je clique sur Itinéraire, enlève le carrousel des autres boutiques et montre seulement ma position
// et la boutique où je veux aller, avec son carrousel ».
const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");
const ts = require("typescript");

const lire = (f) => fs.readFileSync(path.join(__dirname, "../..", f), "utf8");
const charger = (f) => {
  const module_ = { exports: {} };
  new Function("exports", "module", ts.transpileModule(lire(f), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText)(module_.exports, module_);
  return module_.exports;
};

test("cadrage de l'itinéraire : le carrousel est à l'opposé de ma position, et il reste de la place pour le trajet sur tous les téléphones", () => {
  const { cadreItineraire, HAUTEUR_CARROUSEL } = charger("mobile/src/lib/cadreItineraire.ts");
  for (const [largeurEcran, hauteurEcran, margeEncoche] of [[320, 568, 20], [375, 667, 20], [375, 812, 50], [390, 844, 47], [430, 932, 59], [440, 956, 62]]) {
    const nord = cadreItineraire({ largeurEcran, margeEncoche, versLeSud: false });
    const sud = cadreItineraire({ largeurEcran, margeEncoche, versLeSud: true });
    expect(nord.haut - sud.haut).toBe(HAUTEUR_CARROUSEL); // la place du carrousel change seulement de côté
    expect(sud.bas - nord.bas).toBe(HAUTEUR_CARROUSEL);
    for (const c of [nord, sud]) {
      expect(hauteurEcran - c.haut - c.bas).toBeGreaterThanOrEqual(90);
      expect(largeurEcran - 2 * c.cote).toBeGreaterThanOrEqual(60);
    }
  }
});

test("itinéraire : seules la boutique visée et ma position restent ; son carrousel s'affiche même si « Carrousel » était éteint ; la croix remet tout", () => {
  const a = lire("mobile/src/app/marketplace/autour.tsx");
  expect(a).toContain("const surCarte = useMemo(() => (destination ? (boutiques ?? []).filter((b) => b.id === destination) : visibles)");
  expect(a).toContain("const liste: MarqueurCarte[] = surCarte.map((b) => ({");
  expect(a).toContain("return surCarte.map((b) => ({");
  expect(a).toContain("if (!carrousel && !destination) return null;");
  expect(a).toContain("popup={carrousel || destination ? null : popup}");
  expect(a).toContain("focus={destination ?? selection");
  // en bas : seulement la distance et la durée ; en haut : plus de touches qui ramèneraient les autres boutiques
  expect((a.match(/display: destination \? 'none' : 'flex'/g) || []).length).toBe(2);
  expect(a).toContain("onPress={quitterItineraire} accessibilityLabel=\"Effacer le trajet\"");
  for (const attendu of ["effacerTrajet();\n    setRouteFermee(boutiqueParam ?? null);\n    carte?.restaurerVue();", "if (destination) quitterItineraire();"]) expect(a.replace(/\r\n/g, "\n")).toContain(attendu);
});

test("version boutiques : plus de « Démarrer », ni dans le carrousel ni dans l'aperçu d'une boutique", () => {
  const c = lire("mobile/src/components/CarteLeaflet.tsx");
  expect(c).toContain("var GUIDAGE = ${!versionBoutique()};");
  expect(c).toContain("+ (GUIDAGE ? '<div class=\"pb-bt pb-bt-dem\"");
  expect(lire("mobile/src/app/marketplace/autour.tsx")).toContain("action2: versionBoutique() ? undefined : { id: 'demarrer'");
});
