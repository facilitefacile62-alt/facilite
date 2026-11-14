const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Carrousel de la carte Locaux (application) — 14/11/2026 : deux boutiques proches ne partagent plus UNE bulle ; chacune garde la sienne, l'une s'ouvre vers le haut,
 * l'autre vers le bas. Mesuré dans un navigateur sur le vrai code de la carte (banc autonome, boutiques fabriquées) :
 *   deux boutiques à ~22 m          : avant 1 bulle associée      → après 2 bulles (1 vers le haut, 1 vers le bas), 0 recouvrement
 *   deux boutiques au même endroit  : avant 1 bulle associée      → après 2 bulles (haut / bas), 0 recouvrement
 *   trois boutiques au même endroit : avant 1 bulle associée      → après 2 bulles (la 3e est associée, dernier recours)
 *   deux boutiques éloignées        : 2 bulles vers le haut, inchangé
 * Ces tests relisent la source (le code de la carte est du JavaScript dans une chaîne de caractères).
 */
const racine = path.join(__dirname, "../..");
const lire = (p) => fs.readFileSync(path.join(racine, p), "utf8").replace(/\r\n/g, "\n");
const carte = () => lire("mobile/src/components/CarteLeaflet.tsx");

test("plus de regroupement à 100 m : une bulle par boutique", () => {
  const c = carte();
  expect(c).not.toContain("metres(liste[i], liste[j]) <= 100");
  expect(c).not.toContain("function metres(");
  expect(c).toContain("UNE bulle par boutique (plus de fusion à 100 m)");
  // le regroupement ne subsiste qu'en dernier recours : les paires mesurées en contact après séparation
  expect(c).toContain("pairesFusion.forEach(function (pr) {");
  expect(c).toContain("dernier recours, on les associe");
});

test("deux bulles qui se recouvrent : celle de la boutique la plus basse s'ouvre vers le bas", () => {
  const c = carte();
  expect(c).toContain("var dessous = {};");
  expect(c).toContain("var basse = yBoutique(pb) >= yBoutique(pa) ? pb : pa;");
  expect(c).toContain("basse.__cles.forEach(function (k) { dessous[k] = true; });");
  // seulement si les DEUX sont encore vers le haut ; sinon (déjà séparées, ou deux bulles basses) : association de dernier recours
  expect(c).toContain("if (!versLeBas(pa) && !versLeBas(pb)) {");
  expect(c).toContain("else nouvelles.push([pa.__cles[0], pb.__cles[0]]);");
  expect(c).toContain("if ((nouvelles.length || separees) && tour < 10) {");
  // remises à zéro : nouvelles données et changement de zoom
  expect(c).toContain("    pairesFusion = [];\n    dessous = {};\n    var tour = 0;");
  expect(c).toContain("    zoomFusion = null;\n    pairesFusion = [];\n    dessous = {};\n    if (donneesPopups) fusionnerPopups();");
});

test("bulle vers le bas : pointe en haut tournée vers la boutique, posée 6 px sous la pointe de l'épingle", () => {
  const c = carte();
  expect(c).toContain(".popup-bas .leaflet-popup-tip-container { top: auto; bottom: 100%; margin-top: 0; margin-bottom: -1px; transform: rotate(180deg); }");
  expect(c).toContain("className: 'popup-boutique popup-carrousel' + (bas ? ' popup-bas' : '')");
  // décalage = 6 (air) + 19 (pointe) + hauteur de la bulle + 20 (marge de la pointe) = 45 + hauteur ; recalculé quand la bulle est affichée (hauteur connue)
  expect(c).toContain("p.options.offset = L.point(dxBulle, basRond + 45 + w.offsetHeight);");
  expect(c).toContain("setTimeout(poserBas, 30); setTimeout(poserBas, 120); setTimeout(poserBas, 450);");
  // un groupe mélangé (bulle haute associée à une bulle basse) redevient une bulle vers le haut
  expect(c).toContain("if (!bas) membres.forEach(function (m) { delete dessous[m.cle]; });");
  // la bulle vers le haut ne change pas
  expect(c).toContain("L.point(dxBulle, hautRond - TAILLE / 2 - 6)");
});

test("la touche Carrousel de Locaux le dit (commentaires à jour)", () => {
  expect(lire("mobile/src/app/marketplace/autour.tsx")).toContain("une bulle par boutique ; deux bulles qui se recouvrent partent l'une vers le haut, l'autre vers le bas");
  expect(carte()).toContain("fusion seulement en dernier recours");
});
