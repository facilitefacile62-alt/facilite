const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Guidage « Démarrer » en vue 3D — 14/11/2026 : « regarde la carte, il y a une partie qui est anormale ». En haut de l'écran la carte s'arrêtait net : une bande vide au fond uni, au bord franc
 * (et penché), la route coupée. Cause : pendant le guidage la carte est dans un cadre fini (3 fois la largeur sur 4 fois la hauteur) qu'on tourne au cap puis qu'on incline de 55° ; le bord
 * lointain de ce cadre tombait entre 25 et 220 px du haut d'un écran de 677 px (jusqu'à 471 px sur 1250 px de haut), le plus bas quand on roule vers l'est ou l'ouest.
 * Correctif : le cadre devient un CARRÉ (3,6 fois la plus grande dimension de l'écran, 3200 px au plus), et une brume d'horizon (dégradé vers la couleur du fond) cache ce qui reste au-dessus
 * du bord lointain ; sa hauteur est CALCULÉE d'après la vraie géométrie (cap, inclinaison, taille d'écran).
 * Mesuré dans un navigateur (écran 400 x 677), brume cachée, par les pixels : bande vide AVANT 40 / 25-127 / 75-223 / 219 px aux caps 0 / 20 / 45 / 90 ; APRÈS 65 / 28-73 / 0-36 / 65 px,
 * toujours recouverte par la partie pleine de la brume (72 / 81 / 45 / 72 px). Tuiles chargées : 72 avant, 100 après. Écran 800 x 1250 : 292-471 px avant, 401 px après (cadre plafonné à 3200 px,
 * soit autant de tuiles qu'avant : 196 contre 200).
 */
const racine = path.join(__dirname, "../..");
const carte = () => fs.readFileSync(path.join(racine, "mobile/src/components/CarteLeaflet.tsx"), "utf8").replace(/\r\n/g, "\n");

test("le cadre de la carte pendant le guidage est un carré centré, plafonné à 3200 px", () => {
  const c = carte();
  expect(c).toContain("var cote = Math.min(Math.round(3.6 * Math.max(ecranL, ecranH)), 3200);");
  expect(c).toContain("el.style.width = actif ? cote + 'px' : '';");
  expect(c).toContain("el.style.height = actif ? cote + 'px' : '';");
  expect(c).toContain("el.style.left = actif ? Math.round((ecranL - cote) / 2) + 'px' : '';");
  expect(c).toContain("el.style.top = actif ? Math.round((ecranH - cote) / 2) + 'px' : '';");
  // l'ancien cadre (300 % x 400 %) a disparu
  expect(c).not.toContain("'300%'");
  expect(c).not.toContain("'400%'");
});

test("la brume d'horizon : un dégradé du fond vers rien, au-dessus de la carte, qui ne gêne aucun appui", () => {
  const c = carte();
  expect(c).toContain('<div id="brume"></div>');
  const css = c.slice(c.indexOf("#brume {"), c.indexOf("#brume {") + 520);
  expect(css).toContain("position: fixed");
  expect(css).toContain("pointer-events: none");
  expect(css).toContain("z-index: 1000");
  expect(css).toContain("linear-gradient(to bottom, var(--fond,");
  expect(css).toContain("var(--brume-plein, 90px), transparent 100%)");
  // appliquée à chaque transformation (cap, inclinaison, rotation à deux doigts), retirée avec le guidage et en vue à plat
  expect(c).toContain("    majBrume(el);\n  }");
  expect(c).toContain("if (!inclinaison) { brume.style.opacity = '0'; return; }");
  expect(c).toContain("if (brume) brume.style.opacity = '0';");
  expect(c).toContain("brume.style.setProperty('--brume-plein', Math.round(vide + 6) + 'px');");
});

test("videEnHaut : hauteur du vide au-dessus du bord lointain du cadre incliné (mêmes valeurs que mesurées par les pixels dans le navigateur)", () => {
  const c = carte();
  const i = c.indexOf("function videEnHaut(el, transformation) {");
  const j = c.indexOf("  // Brume d'horizon : un dégradé", i);
  expect(i).toBeGreaterThan(0);
  expect(j).toBeGreaterThan(i);
  const texte = c.slice(i, j);

  // produit de matrices 4 x 4 (colonne de points, comme CSS) et fabrique de DOMMatrix (mij = colonne i, ligne j) : on compose translateY · perspective · rotateX · rotate comme le fait appliquerTransform
  const mul = (A, B) => A.map((_, r) => B[0].map((__, k) => A[r].reduce((s, __2, m) => s + A[r][m] * B[m][k], 0)));
  const rad = (d) => (d * Math.PI) / 180;
  const matrice = (ty, d, tilt, rot) => {
    const T = [[1, 0, 0, 0], [0, 1, 0, ty], [0, 0, 1, 0], [0, 0, 0, 1]];
    const P = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, -1 / d, 1]];
    const X = [[1, 0, 0, 0], [0, Math.cos(rad(tilt)), -Math.sin(rad(tilt)), 0], [0, Math.sin(rad(tilt)), Math.cos(rad(tilt)), 0], [0, 0, 0, 1]];
    const Z = [[Math.cos(rad(rot)), -Math.sin(rad(rot)), 0, 0], [Math.sin(rad(rot)), Math.cos(rad(rot)), 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]];
    return mul(mul(mul(T, P), X), Z);
  };
  const mesure = (L, H, cap) => {
    const cote = Math.min(Math.round(3.6 * Math.max(L, H)), 3200);
    const el = { offsetWidth: cote, offsetHeight: cote, offsetLeft: Math.round((L - cote) / 2), offsetTop: Math.round((H - cote) / 2) };
    const A = matrice(Math.round(H * 0.2), 1400, 55, -cap);
    const fabrique = function () {
      for (let col = 1; col <= 4; col++) for (let lig = 1; lig <= 4; lig++) this["m" + col + lig] = A[lig - 1][col - 1];
    };
    const f = new Function("window", "DOMMatrix", texte + "; return videEnHaut;")({ innerWidth: L, innerHeight: H }, fabrique);
    return f(el, "x");
  };
  // écran 400 x 677 : 65 px mesurés par les pixels aux caps 0 et 90 (cadre carré : même bord dans les 4 directions), 36 à 45° (le coin pointe vers le haut : plus bas sur les côtés)
  expect(Math.abs(mesure(400, 677, 0) - 65)).toBeLessThanOrEqual(5);
  expect(Math.abs(mesure(400, 677, 90) - 65)).toBeLessThanOrEqual(5);
  expect(Math.abs(mesure(400, 677, 45) - 36)).toBeLessThanOrEqual(6);
  // écran 800 x 1250 (cadre plafonné à 3200 px) : 401 px mesurés
  expect(Math.abs(mesure(800, 1250, 0) - 401)).toBeLessThanOrEqual(6);
  // sans inclinaison le vide serait nul : le cadre à plat couvre l'écran
  const plat = new Function("window", "DOMMatrix", texte + "; return videEnHaut;")(
    { innerWidth: 400, innerHeight: 677 },
    function () { Object.assign(this, { m11: 1, m21: 0, m41: 0, m12: 0, m22: 1, m42: 0, m14: 0, m24: 0, m44: 1 }); }
  );
  expect(plat({ offsetWidth: 1200, offsetHeight: 2700, offsetLeft: -400, offsetTop: -1000 }, "x")).toBe(0);
  // un cadre qui ne commence qu'à 100 px du haut laisse un vide de 100 px (arrondi au pas de 3 px du balayage)
  expect(Math.abs(plat({ offsetWidth: 1200, offsetHeight: 2700, offsetLeft: -400, offsetTop: 100 }, "x") - 100)).toBeLessThanOrEqual(3);
});
