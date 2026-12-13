const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Un balayage de gauche à droite ne doit pas faire revenir en arrière sur la carte « Autour de moi » de Locaux (demande du 05/12/2026). La formation de lecture, qui l'utilise aussi, n'est pas dans cette version.
 * Règle pure : mobile/src/lib/sansBalayageRetourLogique.ts ; branchement : mobile/src/lib/sansBalayageRetour.ts.
 */
const logique = () => import("../../mobile/src/lib/sansBalayageRetourLogique.ts");
const lire = (p) => fs.readFileSync(path.join(__dirname, "../..", p), "utf8").replace(/\r\n/g, "\n");

const chaine = () => {
  const appels = [];
  const fabriquer = (nom, parent) => ({ setOptions: (o) => appels.push([nom, o.gestureEnabled]), getParent: () => parent });
  const racine = fabriquer("racine", undefined);
  const milieu = fabriquer("milieu", racine); // pile imbriquée (ex. Locaux)
  const ecran = fabriquer("ecran", milieu);
  return { appels, ecran };
};

test.describe("pas de retour par balayage", () => {
  test("le geste est coupé pour l'écran ET tous ses parents, puis rétabli pour tous", async () => {
    const { lierGesteRetour } = await logique();
    const { appels, ecran } = chaine();
    lierGesteRetour(ecran, false);
    expect(appels).toEqual([["ecran", false], ["milieu", false], ["racine", false]]);
    appels.length = 0;
    lierGesteRetour(ecran, true);
    expect(appels).toEqual([["ecran", true], ["milieu", true], ["racine", true]]);
  });

  test("sans navigation (écran hors pile) : aucune erreur", async () => {
    const { lierGesteRetour } = await logique();
    expect(() => lierGesteRetour(undefined, false)).not.toThrow();
  });

  test("le hook coupe le geste à l'affichage de l'écran et le rétablit à son départ", () => {
    const h = lire("mobile/src/lib/sansBalayageRetour.ts");
    expect(h).toContain("useFocusEffect(");
    expect(h).toContain("lierGesteRetour(navigation, false);");
    expect(h).toContain("return () => lierGesteRetour(navigation, true);");
  });

  test("la carte de Locaux l'utilise ; la carte de Facilité (onglet, sans retour possible) n'en a pas besoin", () => {
    expect(lire("mobile/src/app/marketplace/autour.tsx")).toContain("useSansBalayageRetour();");
    expect(lire("mobile/src/app/(tabs)/autour.tsx")).not.toContain("useSansBalayageRetour");
  });
});
