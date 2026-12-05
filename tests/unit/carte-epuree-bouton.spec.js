const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * « Autour de moi » : un bouton masque tous les autres boutons de la carte pour la faire défiler facilement ; il ne reste que la barre de recherche et le bouton
 * qui rétablit le reste (demande du 05/12/2026).
 */
const lire = (p) => fs.readFileSync(path.join(__dirname, "../..", p), "utf8").replace(/\r\n/g, "\n");
const c = lire("mobile/src/app/(tabs)/autour.tsx");

test.describe("carte épurée", () => {
  test("un état « épuré », fermé au départ", () => {
    expect(c).toContain("const [epure, setEpure] = useState(false);");
  });

  test("le bouton qui épure existe, reste toujours affiché, au même endroit, et dit ce qu'il fait", () => {
    expect(c).toContain("onPress={() => setEpure((v) => !v)}");
    expect(c).toContain("accessibilityLabel={epure ? 'Afficher les boutons' : 'Masquer les boutons'}");
    expect(c).toContain("<Ionicons name={epure ? 'eye' : 'eye-off'}");
    // Jamais derrière la condition « !epure » : il est posé hors des blocs masqués.
    const iBouton = c.indexOf("onPress={() => setEpure((v) => !v)}");
    const avant = c.slice(0, iBouton);
    const ouvertures = (avant.match(/\{!epure \? \(/g) || []).length;
    const fermetures = (avant.match(/\) : null\}/g) || []).length;
    expect(ouvertures).toBeGreaterThanOrEqual(3);
    expect(fermetures).toBeGreaterThanOrEqual(ouvertures);
    expect(c).toContain("style={{ position: 'absolute', left: 14, top: mise.haut,");
  });

  test("épurée, la carte retire la croix, les filtres et les commandes ; la barre de recherche reste", () => {
    expect((c.match(/\{!epure \? \(/g) || []).length).toBe(3);
    const iRecherche = c.indexOf('placeholder="Rechercher une offre, une entreprise..."');
    const iBoutonRechercher = c.indexOf("Rechercher</Text>");
    const iPremierMasque = c.indexOf("{!epure ? (");
    expect(iRecherche).toBeGreaterThan(0);
    expect(iBoutonRechercher).toBeLessThan(iPremierMasque);
    // La croix, les filtres et la colonne de commandes sont les trois blocs masqués.
    const croix = c.indexOf('accessibilityLabel="Fermer"');
    const filtres = c.indexOf("Toutes les offres · Candidatures spontanées");
    const commandes = c.indexOf("Commandes de carte : recentrer");
    expect(croix).toBeGreaterThan(iPremierMasque);
    expect(filtres).toBeGreaterThan(croix);
    expect(commandes).toBeGreaterThan(filtres);
  });

  test("le carrousel et le bandeau du bas deviennent invisibles et insensibles au toucher, sans être retirés (défilement conservé)", () => {
    expect(c).toContain("pointerEvents={epure ? 'none' : 'auto'}");
    expect(c).toContain("accessibilityElementsHidden={epure}");
    expect(c).toContain("importantForAccessibility={epure ? 'no-hide-descendants' : 'auto'}");
    expect(c).toContain("opacity: epure ? 0 : 1");
  });

  test("épurée, les zones vides du haut laissent passer les doigts jusqu'à la carte", () => {
    expect(c).toContain("pointerEvents={epure ? 'box-none' : 'auto'}");
  });
});
