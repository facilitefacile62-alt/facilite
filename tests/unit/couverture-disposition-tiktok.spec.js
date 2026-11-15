const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");
const ts = require("typescript");

/**
 * Profil Facilité et page d'une boutique (Locaux), avec photo de couverture — 15/11/2026 : l'utilisateur montre une capture de profil TikTok (« je veux ça, mais garde notre propre écriture :
 * juste la disposition de la photo de profil et de la couverture, et le dégradé »). Mesuré sur la capture de référence (912 px de large) : la couverture se fond dans le blanc sur ~180 px,
 * le haut de la photo ronde (240 px) tombe à 37 % de ce fondu, donc la photo ronde est à moitié sur la couverture ; le nom est aligné sur le haut de la photo ronde (au milieu du fondu) ;
 * la photo ronde fait 26 % de la largeur. Avant : couverture de 220 px FIXES (une mince bande de 800 x 220 sur une tablette), photo ronde de 96 px presque toute sous la couverture
 * (alignée en bas), fondu court de 120 px en 3 paliers.
 * Maintenant : tout suit la largeur de l'écran (couverture = moitié de la largeur, de 190 à 400 px ; fondu = moitié de la couverture ; rond = 26 % de la largeur, de 100 à 150 px), le rond
 * et le nom remontent sur la couverture pour que le haut du rond tombe à 37 % du fondu, fondu en 5 paliers. Les textes, boutons et le « + » de la photo ne changent pas.
 */
const racine = path.join(__dirname, "../..");
const lire = (p) => fs.readFileSync(path.join(racine, p), "utf8").replace(/\r\n/g, "\n");

function metriques() {
  const c = lire("mobile/src/components/EnteteCouverture.tsx");
  const i = c.indexOf("export function metriquesCouverture(");
  const j = c.indexOf("export function useMetriquesCouverture");
  expect(i).toBeGreaterThan(0);
  expect(j).toBeGreaterThan(i);
  const js = ts.transpileModule(c.slice(i, j).replace("export function", "function") + "\nmodule.exports = metriquesCouverture;", { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const m = { exports: {} };
  new Function("module", "exports", js)(m, m.exports);
  return m.exports;
}

test("les dimensions suivent la largeur de l'écran (pas de pixels fixes)", () => {
  const f = metriques();
  expect(f(400)).toEqual({ hauteur: 200, fondu: 100, rond: 104, chevauchement: 63 });
  expect(f(800)).toEqual({ hauteur: 400, fondu: 200, rond: 110, chevauchement: 126 });
  // petit écran : planchers (couverture 190, rond 100)
  expect(f(320)).toEqual({ hauteur: 190, fondu: 95, rond: 100, chevauchement: 60 });
  // tablette et très grand écran : plafonds (couverture 400, rond 110 : il ne grossit plus, demande du 15/11/2026)
  expect(f(650)).toEqual({ hauteur: 325, fondu: 163, rond: 110, chevauchement: 103 });
  expect(f(1200)).toEqual({ hauteur: 400, fondu: 200, rond: 110, chevauchement: 126 });
});

test("le haut de la photo ronde tombe à 37 % du fondu, comme sur la capture TikTok de référence", () => {
  const f = metriques();
  for (const largeur of [320, 360, 400, 480, 600, 800, 1000]) {
    const m = f(largeur);
    const partDuFondu = (m.fondu - m.chevauchement) / m.fondu;
    expect(Math.abs(partDuFondu - 0.37)).toBeLessThan(0.02);
    // le rond dépasse du bas de la couverture d'un peu moins de la moitié de sa hauteur : il est à moitié sur la photo
    const surLaPhoto = m.chevauchement / m.rond;
    expect(surLaPhoto).toBeGreaterThan(0.45);
  }
  // référence mesurée : rond 240 px de large pour 912 px d'écran = 26 %
  expect(Math.round(240 / 912 * 100)).toBe(26);
});

test("couverture : fondu en 5 paliers, plus transparent en haut, hauteurs tirées des dimensions ; sans couverture le contenu s'affiche seul", () => {
  const c = lire("mobile/src/components/EnteteCouverture.tsx");
  expect(c).toContain("colors={[`${fond}00`, `${fond}4D`, `${fond}9E`, `${fond}E0`, fond]}");
  expect(c).toContain("locations={[0, 0.25, 0.5, 0.75, 1]}");
  expect(c).toContain("style={{ height: hauteur, backgroundColor: '#D9D4C7' }}>"); // hauteur = m.hauteur (+ marge du haut de l'écran, profil Locaux)
  expect(c).toContain("const hauteur = m.hauteur + margeHaut;");
  expect(c).toContain("height: m.fondu }}");
  expect(c).toContain("<View style={{ marginTop: -m.chevauchement }}>{children}</View>");
  expect(c).toContain("if (!uri && !degradeParDefaut) return <>{children}</>;"); // sans couverture et sans couverture par défaut : le contenu seul, comme avant
  expect(c).toContain("useWindowDimensions");
  // plus de dimensions fixes
  expect(c).not.toContain("HAUTEUR_COUVERTURE");
  expect(c).not.toContain("HAUTEUR_FONDU");
  expect(c).not.toContain("marginTop: -78");
});

test("Profil Facilité et page d'une boutique : nom aligné en haut avec la photo ronde, qui prend sa taille des dimensions ; textes et boutons inchangés", () => {
  const p = lire("mobile/src/app/(tabs)/profil.tsx");
  expect(p).toContain("const couv = useMetriquesCouverture();");
  expect(p).toContain('<View className="flex-row items-start gap-3">');
  expect(p).toContain("style={{ width: couv.rond, height: couv.rond, borderWidth: 3, borderColor: '#fff' }}>");
  expect(p).toContain("taille={couv.rond - 6}");
  expect(p).not.toContain("w-[96px] h-[96px]");
  expect(p).toContain("{t('Modifier infos')}"); // le bouton reste
  expect(p).toContain('accessibilityLabel="Photo de profil"'); // la photo reste modifiable
  expect(p).toContain("text-[26px] font-black"); // le nom garde son écriture

  const b = lire("mobile/src/app/marketplace/boutique/[id].tsx");
  expect(b).toContain("const couv = useMetriquesCouverture();");
  expect(b).toContain('<View className="flex-row items-start gap-3">');
  expect(b).toContain("style={{ width: couv.rond, height: couv.rond, borderWidth: 3, borderColor: '#fff' }}>");
  expect(b).toContain("style={{ width: couv.rond - 6, height: couv.rond - 6 }}");
  expect(b).not.toContain("w-[96px] h-[96px]");
  expect(b).toContain("Contacter");
  // le crochet est déclaré avant tout retour anticipé de l'écran
  expect(b.indexOf("const couv = useMetriquesCouverture();")).toBeLessThan(b.indexOf("if (boutique === undefined"));
});
