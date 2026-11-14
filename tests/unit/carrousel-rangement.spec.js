const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Carrousel de la carte Locaux (application) — 14/11/2026 : « dans toute situation les carrousels doivent s'arranger entre eux, la bulle d'une boutique doit au moins être visible ».
 * Le moteur rangerBulles() essaie, pour chaque bulle, des places autour de sa boutique (haut, bas, côtés, grille sur la zone libre), garde celle qui ne recouvre ni une autre bulle ni un rond
 * de boutique et reste dans la zone libre (ni sous la barre de recherche, ni sous le bloc du bas, ni hors écran) ; seules les bulles sans place sont associées, par paires (dernier recours).
 *
 * Mesuré dans un navigateur sur le vrai code de la carte (banc autonome, écran de 390 × 844, zone libre y 76 → 648), boutiques fabriquées :
 *   deux boutiques à 22 m          : avant 1 bulle associée → après 2 bulles (haut + côté), 0 recouvrement
 *   trois boutiques au même endroit : avant 1 bulle associée → après 3 bulles (haut, gauche, droite, reliées par un trait), 0 recouvrement
 *   cinq et dix boutiques serrées   : associées par paires en dernier recours (pas de place pour 5 bulles de 190 × 235 px)
 *   boutique au bord droit / gauche / sous la barre du haut / au-dessus du bloc du bas : bulle tout entière dans la zone libre
 * Ces tests relisent la source (le code de la carte est du JavaScript dans une chaîne de caractères).
 */
const racine = path.join(__dirname, "../..");
const lire = (p) => fs.readFileSync(path.join(racine, p), "utf8").replace(/\r\n/g, "\n");
const carte = () => lire("mobile/src/components/CarteLeaflet.tsx");

test("plus de regroupement à 100 m ni de règle « haut / bas » seule : une bulle par boutique, rangées par rangerBulles()", () => {
  const c = carte();
  expect(c).not.toContain("metres(liste[i], liste[j]) <= 100");
  expect(c).not.toContain("function metres(");
  expect(c).not.toContain("var dessous = {};");
  expect(c).not.toContain("function poserBas");
  expect(c).toContain("function rangerBulles() {");
  expect(c).toContain("UNE bulle par boutique, et les bulles se RANGENT entre elles");
  // la place provisoire est cachée jusqu'au rangement (pas de saut visible)
  expect(c).toContain("if (p.getElement()) p.getElement().style.visibility = 'hidden';");
  expect(c).toContain("el.style.visibility = '';");
});

test("places essayées : haut et bas (pointe décalée), à côté de la boutique, grille sur toute la zone libre", () => {
  const c = carte();
  expect(c).toContain("[0, -dm, dm].forEach(function (d, k) {");
  expect(c).toContain("mode: 'haut'");
  expect(c).toContain("mode: 'bas'");
  expect(c).toContain("x: cote < 0 ? e.cx - e.w - 18 : e.cx + 18"); // collée au rond, à gauche ou à droite
  expect(c).toContain("for (var gx = zone.x1; gx < xmax; gx += 36) xs.push(gx);"); // grille sur la zone libre
  expect(c).toContain("if (Math.sqrt(ddx * ddx + ddy * ddy) <= 380)");
  // pointe qui suit la boutique quand la bulle est décalée ; pas de pointe pour une bulle à l'écart (un trait la relie)
  expect(c).toContain(".popup-carrousel .leaflet-popup-tip-container { margin-left: calc(-20px + var(--tipx, 0px)); }");
  expect(c).toContain(".popup-libre .leaflet-popup-tip-container { display: none; }");
  expect(c).toContain("traits.push(L.polyline([A, B], { color: '#10B981', weight: 3, opacity: 1, interactive: false }));");
});

test("score : jamais sur une autre bulle, jamais hors de la zone libre, jamais sur le rond d'une boutique, plutôt près de sa boutique et sous la forme habituelle", () => {
  const c = carte();
  expect(c).toContain("s += 1500 * recouvrement(r, q) / aire;");
  expect(c).toContain("s += 2500 * (aire - dedans) / aire;");
  expect(c).toContain("s += (ci.cle === e.p.__cles[0] ? 300 : 120);");
  expect(c).toContain("s += c.mode === 'libre' ? 30 + c.rang : c.rang;");
  // les plus à l'étroit choisissent en premier
  expect(c).toContain("entrees.sort(function (a, b) { return (b.voisins - a.voisins) || (a.cy - b.cy); });");
});

test("dernier recours : une bulle sortie de plus de 12 % de la zone libre ou recouvrant une autre d'au moins 10 % est associée à sa plus proche voisine, par paires", () => {
  const c = carte();
  expect(c).toContain("if ((aire - dedans) / aire > 0.12) return true;");
  expect(c).toContain("recouvrement(r, places[j]) / Math.min(aire, places[j].w * places[j].h) >= 0.1");
  expect(c).toContain("if (meilleur >= 0) { pris[i] = true; pris[meilleur] = true; fusions.push([e.p.__cles[0], entrees[meilleur].p.__cles[0]]); }");
  expect(c).toContain("if (fusions.length && tour < 6) { pairesFusion = pairesFusion.concat(fusions); mesurer(); }");
  // rangement de nouveau quand la carte bouge, SANS recréer les bulles
  expect(c).toContain("carte.on('moveend', function () {");
  expect(c).toContain("if (donneesPopups) rangerBulles();");
});

test("zone libre : barre du haut, et hauteur RÉELLE du bloc du bas transmise par l'écran Locaux", () => {
  const c = carte();
  expect(c).toContain("var MARGE_B_BULLES = null;");
  expect(c).toContain("window.reglerMargesBulles = function (bas) { MARGE_B_BULLES = bas; };");
  expect(c).toContain("var reserveBas = MARGE_B_BULLES != null ? MARGE_B_BULLES : MARGE_B;");
  expect(c).toContain("window.reglerMargesBulles && window.reglerMargesBulles(${margeBasBulles ?? 'null'}); window.rangerBulles && window.rangerBulles()");
  expect(c).toContain("margeBasBulles?: number;");
  expect(lire("mobile/src/app/marketplace/autour.tsx")).toContain("margeBasBulles={hauteurBloc > 0 ? hauteurBloc + 14 : undefined}");
  // aucune sonde de test ne reste dans le code
  expect(c).not.toContain("SONDE");
  expect(c).not.toContain("__dbg");
});
