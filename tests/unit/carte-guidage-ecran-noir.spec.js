// Signalé le 13/12/2026 sur iPhone : « Démarrer », puis au premier geste la carte devient noire.
const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

const c = fs.readFileSync(path.join(__dirname, "../../mobile/src/components/CarteLeaflet.tsx"), "utf8");

test("carte : le filtre « nuit » est posé image par image, jamais sur toute la couche géante du guidage", () => {
  expect(c).toContain("body.sombre .leaflet-tile {");
  expect(c).not.toMatch(/\.leaflet-(tile|map)-pane\s*\{[^}]*filter/);
});

test("carte : une page coupée par le téléphone est recréée (iPhone et Android), et retrouve son contenu", () => {
  for (const attendu of ["key={vie}", "onContentProcessDidTerminate={relancer}", "onRenderProcessGone={relancer}", "setVie((n) => n + 1);"]) expect(c).toContain(attendu);
  // au chargement, la page reçoit de nouveau réglages, repères, bulles et trajet
  const fin = c.slice(c.indexOf("onLoadEnd={() => {"), c.indexOf("scrollEnabled={false}"));
  for (const appel of ["reglages();", "miseAJour();", "majPopups();", "majTrajet();"]) expect(fin).toContain(appel);
});
