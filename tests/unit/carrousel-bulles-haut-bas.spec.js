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
  // l'ancien regroupement AUTOMATIQUE à 100 m (dans groupesPopups) est retiré ; la distance ne sert plus qu'à autoriser l'association de dernier recours (voir plus bas)
  expect(c).not.toContain("metres(liste[i], liste[j]) <= 100");
  expect(c).toContain("UNE bulle par boutique (association seulement entre boutiques à 100 m ou moins, en dernier recours)");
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
  expect(c).toContain("if (da && db && metres(da, db) <= DISTANCE_ASSOCIATION_M && pinsEnGrappe(da, db)) nouvelles.push([pa.__cles[0], pb.__cles[0]]);");
  expect(c).toContain("if ((nouvelles.length || separees) && tour < 10) {");
  // remises à zéro : nouvelles données et changement de zoom
  expect(c).toContain("    pairesFusion = [];\n    dessous = {};\n    var tour = 0;");
  expect(c).toContain("    zoomFusion = null;\n    pairesFusion = [];\n    dessous = {};\n    signalerFermees(!!donneesPopups);");
  expect(c).toContain("    if (donneesPopups) fusionnerPopups();\n  };");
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

test("association seulement entre boutiques à 100 m ou moins ; plus loin, les bulles restent chacune la leur", () => {
  const c = carte();
  expect(c).toContain("var DISTANCE_ASSOCIATION_M = 100;");
  expect(c).toContain("function metres(a, b) {");
  // la fonction de distance est exacte (haversine) : 0,001° de longitude à 14,77° de latitude ≈ 108 m
  const i = c.indexOf("function metres(a, b) {");
  const finFonction = "return 2 * R * Math.asin(Math.sqrt(h));";
  const m = c.slice(i, c.indexOf(finFonction, i) + finFonction.length) + " }";
  const metres = new Function(m + "; return metres;")();
  expect(Math.round(metres({ lat: 14.7667, lng: -17.35 }, { lat: 14.7667, lng: -17.349 }))).toBe(108);
  expect(Math.round(metres({ lat: 14.7667, lng: -17.35 }, { lat: 14.7667, lng: -17.35 }))).toBe(0);
  // mesuré dans un navigateur (boutiques fabriquées) : 3 boutiques espacées de 130 m = 3 bulles, 0 association ; espacées de 60 m = association de la paire à moins de 100 m
});

test("boutiques détachées de leur point (zoom 17 et plus) : chacune garde SON carrousel, l'association ne vaut que pour des épingles encore en grappe", () => {
  const c = carte();
  const i = c.indexOf("function pinsEnGrappe(a, b) {");
  expect(i).toBeGreaterThan(0);
  const corps = c.slice(i, c.indexOf("return Math.hypot(pa.x - pb.x, pa.y - pb.y) < 10;", i) + 60);
  // de loin : la règle des 100 m s'applique seule ; de près : seulement si les épingles sont quasi confondues (moins de 10 px, comme la grappe)
  expect(corps).toContain("if (carte.getZoom() < ZOOM_FIN_GRAPPES) return true;");
  expect(corps).toContain("return Math.hypot(pa.x - pb.x, pa.y - pb.y) < 10;");
  expect(c).toContain("var seuilGrappe = carte.getZoom() >= ZOOM_FIN_GRAPPES ? 10 : D + 6;");
  // mesuré dans un navigateur (3 boutiques dont 2 au même point, 1 à 17 m) : zoom 16 = 1 groupe ; zoom 17 et 18 = 3 bulles, 0 groupe
});

test("un appui sur une bulle, ou sur l'épingle de sa boutique, la met au premier plan (elle ne reste pas cachée sous une autre)", () => {
  const c = carte();
  expect(c).toContain("function amenerAuDessus(p) { var el = p && p.getElement(); if (el) el.style.zIndex = String(++zBulle); }");
  expect(c).toContain("function amenerBoutique(cle) {");
  expect(c).toContain("popupsOuverts.forEach(function (p) { if (p.__cles.indexOf(cle) >= 0) amenerAuDessus(p); });");
  expect(c).toContain("['pointerdown', 'touchstart', 'mousedown'].forEach(function (ev) { contenant.addEventListener(ev, function () { amenerAuDessus(p); }, true); });");
  // l'appui sur l'épingle amène la bulle de SA boutique au premier plan, avant tout le reste du traitement du clic
  expect(c).toContain("amenerBoutique(m.id);");
  expect(c.indexOf("amenerBoutique(m.id);")).toBeGreaterThan(c.indexOf("ma.on('click', function () {"));
  expect(c.indexOf("amenerBoutique(m.id);")).toBeLessThan(c.indexOf("var pl2 = piles[m.id];"));
  // la couche ne fait que croître
  expect(c).toContain("var zBulle = 1000;");
});
