const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Carrousel de la carte Locaux (application) — 14/11/2026, modèle fourni par l'utilisateur (image) : UN couple de boutons sous les produits, côte à côte :
 * « Itinéraire » (plein, vert) et « Démarrer » (clair, bordé de vert), avec leur icône. Avant : deux petits boutons empilés sous CHAQUE article.
 * Mesuré dans un navigateur sur le vrai code de la carte (banc autonome, boutiques fabriquées) : les deux boutons sont sur la même ligne et chaque bulle n'en a que deux.
 */
const racine = path.join(__dirname, "../..");
const lire = (p) => fs.readFileSync(path.join(racine, p), "utf8").replace(/\r\n/g, "\n");
const carte = () => lire("mobile/src/components/CarteLeaflet.tsx");

test("plus de boutons empilés sous chaque article", () => {
  const c = carte();
  expect(c).not.toContain('class="pb-it"');
  expect(c).not.toContain("pb-it pb-dem");
  expect(c).not.toContain(".popup-carrousel .pb-it");
  // la carte d'un article ne contient plus que la photo, le prix et le titre
  expect(c).toContain("+ '<span class=\"pb-prix\">' + esc(a.prix) + '</span></div><div class=\"pb-titre\">' + esc(a.titre) + '</div></div></div>';");
});

test("un seul couple de boutons côte à côte sous le carrousel, avec icônes, aux couleurs du modèle", () => {
  const c = carte();
  expect(c).toContain(".popup-carrousel .pb-actions { display: flex; gap: 8px; padding: 6px 12px 4px; }");
  expect(c).toContain(".popup-carrousel .pb-bt-it { background: #10B981; color: #fff; }");
  expect(c).toContain(".popup-carrousel .pb-bt-dem { background: #D1FAE5; color: #065F46; border: 1.5px solid #10B981; }");
  expect(c).toContain("border-radius: 999px;"); // boutons en pilule
  expect(c).toContain("'<div class=\"pb-actions\"><div class=\"pb-bt pb-bt-it\" data-act=\"itineraire:' + esc(membres[0].cle) + '\">' + icItineraire + 'Itinéraire</div>'");
  expect(c).toContain("(GUIDAGE ? '<div class=\"pb-bt pb-bt-dem\" data-act=\"demarrer:' + esc(membres[0].cle) + '\">' + icDemarrer + 'Démarrer</div>' : '') + '</div>';");
  // posé SOUS le conteneur des produits (flèches comprises)
  expect(c.indexOf("      + boutonsHtml;")).toBeGreaterThan(c.indexOf("data-fl=\"d\" style=\"right:-4px\""));
});

test("bulle de plusieurs boutiques (dernier recours) : les boutons visent la boutique de l'article le plus à gauche, mis à jour au défilement", () => {
  const c = carte();
  expect(c).toContain("var viser = function () {");
  expect(c).toContain("if (!multi || !boutonIt) return;");
  expect(c).toContain("boutonIt.setAttribute('data-act', 'itineraire:' + cible); if (boutonDem) boutonDem.setAttribute('data-act', 'demarrer:' + cible);");
  expect(c).toMatch(/viser\(\);\n\s+\};\n\s+bande\.addEventListener\('scroll', maj\);/);
  // l'application reçoit toujours « itineraire:… » / « demarrer:… » (pas de changement de protocole)
  expect(lire("mobile/src/app/marketplace/autour.tsx")).toContain("id.startsWith('itineraire:') || id.startsWith('demarrer:')");
});
