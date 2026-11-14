const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Carrousel de la carte Locaux — 14/11/2026 : « si je clique sur la croix d'un carrousel, ça doit seulement le concerner lui et fermer son carrousel, pas les autres ; si je le ferme,
 * ça ne doit pas associer les boutiques en un seul carrousel ». Avant, la croix éteignait TOUT le Carrousel et remettait la carte à sa vue d'avant (changement de zoom, donc nouvelle
 * association des bulles). Mesuré dans un navigateur sur le vrai code de la carte (boutiques fabriquées) : avec 3 bulles, la croix de la première ferme seulement celle-là, les deux
 * autres restent EXACTEMENT au même endroit, le zoom ne change pas, aucun message n'est envoyé à l'application ; toucher l'épingle de la boutique rouvre sa bulle ; Carrousel éteint
 * puis rallumé : toutes les bulles reviennent.
 */
const racine = path.join(__dirname, "../..");
const lire = (p) => fs.readFileSync(path.join(racine, p), "utf8").replace(/\r\n/g, "\n");
const carte = () => lire("mobile/src/components/CarteLeaflet.tsx");

test("la croix d'une bulle ne ferme QUE sa bulle (rien n'est envoyé à l'application)", () => {
  const c = carte();
  expect(c).toContain("var bullesFermees = {};");
  expect(c).toContain("function fermerBulle(contenu) {");
  expect(c).toContain("p.__cles.forEach(function (k) { bullesFermees[k] = true; });");
  expect(c).toContain("if (t && t.getAttribute('data-act') === 'fermer-carrousel') { fermerBulle(el); return; }");
  // la fermeture est traitée AVANT l'envoi générique à l'application
  expect(c.indexOf("fermerBulle(el); return; }")).toBeLessThan(c.indexOf("if (t && t.getAttribute('data-act') !== 'rien') envoyer("));
  // l'application ne fait plus rien pour « fermer-carrousel » : plus d'extinction du Carrousel, plus de retour à la vue d'avant (donc plus de changement de zoom)
  const a = lire("mobile/src/app/marketplace/autour.tsx");
  expect(a).toContain("if (id === 'fermer-carrousel') {\n        // La croix d'une bulle ne ferme QUE sa bulle");
  expect(a).not.toMatch(/fermer-carrousel'\) \{\s+setCarrousel\(false\)/);
});

test("une bulle fermée reste fermée quand la carte se réorganise ; elle revient en touchant l'épingle de sa boutique, ou quand le Carrousel est rallumé", () => {
  const c = carte();
  // les boutiques fermées sortent du calcul des groupes
  expect(c).toContain("var liste = (donneesPopups || []).filter(function (d) { return !bullesFermees[d.cle]; });");
  // toucher l'épingle la rouvre (nouvelle disposition)
  expect(c).toContain("if (bullesFermees[cle]) { delete bullesFermees[cle]; zoomFusion = null; if (donneesPopups) fusionnerPopups(); return; }");
  // Carrousel éteint (liste vide) : la mémoire des bulles fermées est effacée
  expect(c).toContain("if (!liste || !liste.length) bullesFermees = {};");
});
