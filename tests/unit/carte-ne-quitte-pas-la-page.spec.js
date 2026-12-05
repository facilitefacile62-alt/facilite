const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * « Autour de moi » : balayer la carte ne doit jamais faire quitter la page. Le lien « Leaflet » de l'attribution (en bas à droite) et toute navigation
 * http(s) de la carte étaient permis : un balayage qui finissait dessus remplaçait la carte par un site web.
 */
const lire = (p) => fs.readFileSync(path.join(__dirname, "../..", p), "utf8").replace(/\r\n/g, "\n");

test.describe("la carte reste affichée quoi qu'on balaye", () => {
  const c = lire("mobile/src/components/CarteLeaflet.tsx");
  test("le lien « Leaflet » de l'attribution est retiré ; l'attribution des fonds de carte reste", () => {
    expect(c).toContain("carte.attributionControl.setPrefix(false);");
    expect(c).toContain("attributionControl: true");
    expect(c).toContain("Map &copy; Esri, HERE, Garmin, OpenStreetMap contributors");
  });
  test("la carte refuse toute navigation vers un site web (http, https)", () => {
    expect(c).toContain("onShouldStartLoadWithRequest={(demande: { url: string }) => !/^https?:/i.test(demande.url)}");
  });
  test("le chargement de la carte elle-même (page locale, about:blank) reste permis", () => {
    const refuse = (url) => /^https?:/i.test(url);
    expect(refuse("about:blank")).toBe(false);
    expect(refuse("https://leafletjs.com/")).toBe(true);
    expect(refuse("http://www.openstreetmap.org/copyright")).toBe(true);
  });
});
