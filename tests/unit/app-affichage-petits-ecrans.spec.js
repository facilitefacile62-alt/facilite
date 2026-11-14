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

test("point 4 — carte « Autour de moi » : la colonne de boutons ne passe plus sur le bloc du bas (avant : 4 recouvrements à 320×568, 1 à 360×640, 1 à 375×667)", () => {
  const { miseEnPageCommandesCarte, hauteurColonne } = charger("mobile/src/lib/miseEnPageCommandesCarte.ts");
  const normale = { nombre: 5, taille: 44, ecart: 10, haut: 164 };
  // hauteurs inconnues (premier affichage) : la maquette
  expect(miseEnPageCommandesCarte({ hauteurEcran: 0, hauteurBloc: 0, margeHautNormale: 164, margeHautCompacte: 136 })).toEqual(normale);
  // grand écran : la maquette, inchangée
  expect(miseEnPageCommandesCarte({ hauteurEcran: 760, hauteurBloc: 226, margeHautNormale: 164, margeHautCompacte: 136 })).toEqual(normale);
  const tailles = [[320, 568], [344, 882], [360, 640], [360, 720], [360, 800], [375, 667], [375, 812], [384, 824], [390, 844], [393, 852], [393, 873], [412, 915], [414, 896], [430, 932]];
  for (const barreEtat of [0, 24, 48]) {
    for (const [, h] of tailles) {
      const hauteurEcran = h - 60; // moins la barre d'onglets
      const m = miseEnPageCommandesCarte({ hauteurEcran, hauteurBloc: 226, margeHautNormale: barreEtat + 140, margeHautCompacte: barreEtat + 112 });
      // les trois boutons essentiels restent toujours ; la colonne tient au-dessus du bloc (sauf écran minuscule : meilleur effort)
      expect([3, 5]).toContain(m.nombre);
      expect(m.taille).toBeGreaterThanOrEqual(36);
      if (h >= 568 && barreEtat <= 24) expect(m.haut + hauteurColonne(m.nombre, m.taille, m.ecart)).toBeLessThanOrEqual(hauteurEcran - 226 - 10);
    }
  }
  // 360×640 avec une barre d'état de 24 px : 3 boutons de 44 px (le zoom se fait à deux doigts) ; 375×667 : 5 boutons de 40 px
  expect(miseEnPageCommandesCarte({ hauteurEcran: 580, hauteurBloc: 226, margeHautNormale: 164, margeHautCompacte: 136 })).toEqual({ nombre: 3, taille: 44, ecart: 10, haut: 164 });
  expect(miseEnPageCommandesCarte({ hauteurEcran: 607, hauteurBloc: 226, margeHautNormale: 164, margeHautCompacte: 136 })).toEqual({ nombre: 5, taille: 40, ecart: 8, haut: 136 });
  // les deux cartes (Facilité et Locaux) utilisent la même règle
  for (const f of ["mobile/src/app/(tabs)/autour.tsx", "mobile/src/app/marketplace/autour.tsx"]) {
    const s = lire(f);
    expect(s).toContain("import { miseEnPageCommandesCarte } from '@/lib/miseEnPageCommandesCarte';");
    expect(s).toContain("margeHautNormale: insets.top + 140, margeHautCompacte: insets.top + 112");
    expect(s).toContain("onLayout={(e) => setHauteurEcran(e.nativeEvent.layout.height)}");
    expect(s).toContain("onLayout={(e) => setHauteurBloc(e.nativeEvent.layout.height)}");
    expect(s).toContain("top: mise.haut");
    expect(s).toContain("].slice(0, mise.nombre).map((c) => (");
    expect(s).toContain("width: mise.taille, height: mise.taille");
    expect(s).toContain("style={{ minWidth: 0 }}");
    expect(s).not.toContain("top: insets.top + 140, gap: 10");
  }
});

test("point 5 — « Nom et prénom » : le titre « Comment t'appelles-tu ? » est retiré (avant : le « ? » restait seul sur sa ligne à 360 px)", () => {
  const n = lire("mobile/src/app/(auth)/nom-prenom.tsx");
  expect(n).not.toContain("Comment t&apos;appelles-tu ?</Text>");
  expect(n).toContain('<Text className="text-[15px] mt-3 mb-5" style={{ color: \'rgba(0,0,0,0.55)\', lineHeight: 21 }}>');
  // la phrase qui explique quoi saisir et les champs restent
  expect(n).toContain("Prénom</Text>");
  expect(n).toContain("Nom</Text>");
});
