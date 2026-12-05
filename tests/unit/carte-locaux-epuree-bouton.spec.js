const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Carte « Autour de moi » de Locaux : le même bouton que sur celle de Facilité masque tous les autres boutons pour faire défiler la carte ; il ne reste que la barre
 * de recherche et le bouton qui rétablit le reste (demande du 05/12/2026).
 */
const lire = (p) => fs.readFileSync(path.join(__dirname, "../..", p), "utf8").replace(/\r\n/g, "\n");
const c = lire("mobile/src/app/marketplace/autour.tsx");

test.describe("carte de Locaux épurée", () => {
  test("un état « épuré », fermé au départ", () => {
    expect(c).toContain("const [epure, setEpure] = useState(false);");
  });

  test("le bouton qui épure existe, dit ce qu'il fait, a la même place et la même icône que sur la carte de Facilité", () => {
    expect(c).toContain("onPress={() => setEpure((v) => !v)}");
    expect(c).toContain("accessibilityLabel={epure ? 'Afficher les boutons' : 'Masquer les boutons'}");
    expect(c).toContain("<Ionicons name={epure ? 'eye' : 'eye-off'}");
    expect(c).toContain("style={{ position: 'absolute', left: 14, top: mise.haut,");
  });

  test("il reste affiché même épurée (jamais sous « !epure »), et seulement caché pendant le guidage qui a sa propre interface", () => {
    const iBouton = c.indexOf("onPress={() => setEpure((v) => !v)}");
    const debutBloc = c.lastIndexOf("{!guidage ? (", iBouton);
    expect(debutBloc).toBeGreaterThan(0);
    expect(iBouton - debutBloc).toBeLessThan(200); // la seule condition qui l'entoure est « hors guidage »
    const avant = c.slice(0, iBouton);
    const ouvertures = (avant.match(/\{!epure \? \(/g) || []).length;
    const fermetures = (avant.match(/\) : null\}/g) || []).length;
    expect(fermetures).toBeGreaterThanOrEqual(ouvertures);
  });

  test("épurée, la carte retire la fermeture, les touches (Toutes, Carrousel, Livreur, Rouvrir), le message de position et les commandes ; la barre de recherche reste", () => {
    expect((c.match(/\{!epure \? \(/g) || []).length).toBe(2);
    const iRechercher = c.indexOf("Rechercher</Text>");
    const iPremierMasque = c.indexOf("{!epure ? (");
    expect(iRechercher).toBeGreaterThan(0);
    expect(iRechercher).toBeLessThan(iPremierMasque); // la recherche est avant les blocs masqués
    const croix = c.indexOf('accessibilityLabel="Fermer"');
    const touches = c.indexOf("Toutes les boutiques</Text>");
    const position = c.indexOf("{!epure && (etat === 'refusee' || etat === 'erreur') ? (");
    expect(croix).toBeGreaterThan(iPremierMasque);
    expect(touches).toBeGreaterThan(croix);
    expect(position).toBeGreaterThan(touches);
    expect(c).toContain("display: guidage || epure ? 'none' : 'flex'"); // colonne de commandes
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
