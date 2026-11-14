const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Carte Locaux (application), 14/11/2026 — demande de l'utilisateur :
 *  1. « le carrousel reste toujours par défaut activé » : la croix d'une bulle ou le guidage l'éteignent, mais à chaque retour sur la carte il est de nouveau activé.
 *  2. « les boutiques reliées par un point, quand je zoome de plus près ça doit se détacher » : de près (zoom 17 et plus) les boutiques quittent leur grappe en couronne et reprennent
 *     leur place exacte ; seules des boutiques quasi confondues (moins de 10 px) restent en couronne pour qu'aucune ne soit cachée.
 * Mesuré dans un navigateur sur le vrai code de la carte (boutiques fabriquées, 3 boutiques à ~20 m les unes des autres) :
 *   avant : en grappe aux zooms 15, 16, 17 et 18, détachées seulement au zoom 19
 *   après : en grappe aux zooms 15 et 16, détachées dès le zoom 17 ; deux boutiques au MÊME point restent en couronne à tous les zooms.
 */
const racine = path.join(__dirname, "../..");
const lire = (p) => fs.readFileSync(path.join(racine, p), "utf8").replace(/\r\n/g, "\n");

test("grappes : de près (zoom 17 et plus), seules les boutiques quasi confondues (moins de 10 px) restent en couronne", () => {
  const c = lire("mobile/src/components/CarteLeaflet.tsx");
  expect(c).toContain("var ZOOM_FIN_GRAPPES = 17;");
  expect(c).toContain("var grappesActives = carte.getZoom() >= 12;"); // en vue très éloignée, rien ne bouge (inchangé)
  expect(c).toContain("var seuilGrappe = carte.getZoom() >= ZOOM_FIN_GRAPPES ? 10 : D + 6;");
  expect(c).toContain("var proche = function (u, v) { return grappesActives && Math.hypot(u.x - v.x, u.y - v.y) < seuilGrappe; };");
  // la forme de loin ne change pas : seuil de D + 6 px (≈ 35 px)
  expect(c).toContain("var D = TAILLE + 1;");
});

test("Carrousel de Locaux : activé par défaut, et de nouveau activé à chaque retour sur la carte (sauf pendant un guidage)", () => {
  const a = lire("mobile/src/app/marketplace/autour.tsx");
  expect(a).toContain("import { useLocalSearchParams, useNavigation, useRouter, type Href } from 'expo-router';");
  expect(a).toContain("const [carrousel, setCarrousel] = useState(true);");
  // à chaque retour sur la carte (événement « focus » de la navigation), sauf pendant un guidage
  expect(a).toContain("return navigation.addListener('focus', () => {\n      if (!guidageEnCours.current) setCarrousel(true);\n    });");
  expect(a).toContain("guidageEnCours.current = guidage !== null;");
  // le comportement existant reste : la croix d'une bulle éteint le Carrousel, le guidage l'éteint puis le rétablit
  expect(a).toContain("if (id === 'fermer-carrousel') {\n        setCarrousel(false);");
  expect(a).toContain("carrouselAvantGuidage.current = carrousel;");
});
