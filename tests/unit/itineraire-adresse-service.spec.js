const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Le fournisseur d'itinéraire a fermé api.openrouteservice.org (réponse « 410 ») : la route doit appeler la nouvelle adresse, et plus aucun
 * fichier du site ni de l'application ne doit citer l'ancienne. Aucun accès au réseau ici.
 */
const racine = path.join(__dirname, "../..");
const lib = () => import("../../src/lib/itineraireAlternatives.js");

function fichiers(dossier) {
  return fs.readdirSync(dossier, { withFileTypes: true }).flatMap((e) => {
    const complet = path.join(dossier, e.name);
    if (e.isDirectory()) return e.name === "node_modules" ? [] : fichiers(complet);
    return /\.(js|jsx|ts|tsx)$/.test(e.name) ? [complet] : [];
  });
}

test("la demande d'itinéraire part vers la nouvelle adresse du service", async () => {
  const { urlItineraire } = await lib();
  expect(urlItineraire("driving-car")).toBe("https://api.heigit.org/openrouteservice/v2/directions/driving-car/geojson");
  expect(urlItineraire("foot-walking")).toBe("https://api.heigit.org/openrouteservice/v2/directions/foot-walking/geojson");
});

test("la route utilise cette adresse, et l'ancienne n'apparaît plus nulle part", () => {
  const route = fs.readFileSync(path.join(racine, "src/app/api/marketplace/itineraire/route.js"), "utf8");
  expect(route).toContain("fetch(urlItineraire(PROFILS[profil])");
  const anciens = [...fichiers(path.join(racine, "src")), ...fichiers(path.join(racine, "mobile/src"))].filter((f) =>
    fs.readFileSync(f, "utf8").includes("https://api.openrouteservice.org")
  );
  expect(anciens.map((f) => path.relative(racine, f))).toEqual([]);
});
