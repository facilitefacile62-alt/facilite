const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");
const ts = require("typescript");

/**
 * Carrousel du bas de « Autour de moi » (Facilité) — 06/12/2026, demande de l'utilisateur : « balayer le carrousel comme les gens qui distribuent des cartes ».
 * On pousse la carte du dessus : elle passe EN BAS DU PAQUET, celle d'en dessous prend sa place, le carrousel ne disparaît jamais.
 * Ces tests exécutent la logique pure et relisent les sources ; le geste lui-même se vérifie sur le téléphone (Expo Go).
 */
const racine = path.join(__dirname, "../..");
const lire = (p) => fs.readFileSync(path.join(racine, p), "utf8").replace(/\r\n/g, "\n");
const charger = (rel) => {
  const code = ts.transpileModule(fs.readFileSync(path.join(racine, rel), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const module_ = { exports: {} };
  new Function("exports", "module", code)(module_.exports, module_);
  return module_.exports;
};
const L = () => charger("mobile/src/lib/carrouselCartes.ts");

test("le paquet tourne : la carte du dessus part en bas, rien n'est perdu, rien n'est répété", () => {
  const { cartesAffichees, apresDistribution } = L();
  const paquet = ["A", "B", "C", "D", "E"];
  let debut = 0;
  expect(cartesAffichees(paquet, debut, 3)).toEqual(["A", "B", "C"]);
  debut = apresDistribution(debut, paquet.length); // A part en bas
  expect(cartesAffichees(paquet, debut, 5)).toEqual(["B", "C", "D", "E", "A"]);
  debut = apresDistribution(debut, paquet.length);
  expect(cartesAffichees(paquet, debut, 5)).toEqual(["C", "D", "E", "A", "B"]);
  // cinq distributions de suite : on retrouve l'ordre de départ
  for (let i = 0; i < 3; i++) debut = apresDistribution(debut, paquet.length);
  expect(cartesAffichees(paquet, debut, 5)).toEqual(paquet);
  // jamais plus de cartes que le paquet (sinon une carte apparaîtrait deux fois à l'écran)
  expect(cartesAffichees(["A", "B"], 0, 6)).toEqual(["A", "B"]);
  expect(cartesAffichees([], 0, 3)).toEqual([]);
  expect(new Set(cartesAffichees(paquet, 3, 5)).size).toBe(5);
});

test("« Précédent » remonte la dernière carte sur le dessus ; distribuer puis remonter ramène exactement à l'état d'avant", () => {
  const { cartesAffichees, apresDistribution, apresRetour } = L();
  const paquet = ["A", "B", "C", "D"];
  expect(cartesAffichees(paquet, apresRetour(0, 4), 4)).toEqual(["D", "A", "B", "C"]);
  for (let d = 0; d < 4; d++) expect(apresRetour(apresDistribution(d, 4), 4)).toBe(d);
  // indices hors bornes (le paquet a changé de taille entre-temps) : toujours ramenés dans le paquet
  expect(apresDistribution(9, 4)).toBe(2);
  expect(apresRetour(0, 0)).toBe(0);
  expect(apresDistribution(3, 0)).toBe(0);
  expect(cartesAffichees(paquet, 9, 2)).toEqual(["B", "C"]);
  expect(cartesAffichees(paquet, -1, 2)).toEqual(["D", "A"]);
});

test("un relâchement distribue la carte à partir de 44 px dans n'importe quelle direction, ou sur un coup sec ; sinon elle revient", () => {
  const { decisionRelache, SEUIL_DISTRIBUTION, VITESSE_DISTRIBUTION } = L();
  expect(SEUIL_DISTRIBUTION).toBe(44);
  expect(VITESSE_DISTRIBUTION).toBe(0.35);
  expect(decisionRelache(-80, 0, 0.1, 10)).toBe("distribuer"); // vers la gauche
  expect(decisionRelache(80, 5, 0.1, 10)).toBe("distribuer"); // vers la droite
  expect(decisionRelache(0, -70, 0.1, 10)).toBe("distribuer"); // vers le haut
  expect(decisionRelache(0, 70, 0.1, 10)).toBe("distribuer"); // vers le bas
  expect(decisionRelache(-32, 32, 0.1, 10)).toBe("distribuer"); // en diagonale : 45,3 px
  expect(decisionRelache(0, 53, 0.19, 10)).toBe("distribuer"); // mesuré : un glissement lent de 53 px vers le bas
  expect(decisionRelache(0, 40, 0.1, 10)).toBe("rester"); // 40 px et lent : la carte revient
  expect(decisionRelache(-20, 0, 0.1, 10)).toBe("rester"); // trop court et trop lent
  expect(decisionRelache(-30, 0, 0.3, 10)).toBe("rester"); // 30 px, vitesse moyenne : pas encore
  expect(decisionRelache(-30, 0, VITESSE_DISTRIBUTION + 0.1, 10)).toBe("distribuer"); // coup sec
  expect(decisionRelache(-5, 0, 3, 10)).toBe("rester"); // simple tremblement du doigt
  expect(decisionRelache(-11, 0, 3, 10)).toBe("rester"); // moins de 12 px : jamais
  expect(decisionRelache(0, 0, 0, 10)).toBe("rester");
  // un paquet d'une seule carte (ou vide) ne distribue rien
  expect(decisionRelache(-200, 0, 2, 1)).toBe("rester");
  expect(decisionRelache(-200, 0, 2, 0)).toBe("rester");
});

test("un toucher n'est jamais pris pour un balayage (il ouvre l'offre) : le geste ne démarre qu'après 8 px", () => {
  const { estBalayage, SEUIL_DEBUT_BALAYAGE } = L();
  expect(SEUIL_DEBUT_BALAYAGE).toBe(8);
  expect(estBalayage(0, 0)).toBe(false);
  expect(estBalayage(3, 4)).toBe(false); // 5 px
  expect(estBalayage(-8, 0)).toBe(false); // pile 8 px : pas encore
  expect(estBalayage(-9, 0)).toBe(true);
  expect(estBalayage(0, 12)).toBe(true);
});

test("la rangée est toujours pleine : les cartes visibles + une de réserve, jamais plus que le paquet", () => {
  const { nombreARendre } = L();
  // offres : cartes de 108 px, écart 12, marges 12 — écrans de 320 à 430 px de large
  const attendu = { 320: 4, 360: 4, 390: 5, 430: 5 };
  for (const [largeur, n] of Object.entries(attendu)) {
    const rendu = nombreARendre(Number(largeur), 108, 12, 12, 50);
    expect(rendu).toBe(n);
    // la dernière carte posée dépasse forcément du bord droit : aucune case vide quand le paquet avance d'un cran
    expect(12 + (rendu - 1) * 120).toBeGreaterThanOrEqual(Number(largeur) - 12);
  }
  expect(nombreARendre(390, 108, 12, 12, 2)).toBe(2); // paquet de 2 cartes : 2 cartes
  expect(nombreARendre(390, 108, 12, 12, 0)).toBe(0);
  expect(nombreARendre(0, 108, 12, 12, 9)).toBe(2); // largeur pas encore mesurée : au moins 1 + 1 de réserve
  expect(nombreARendre(390, 0, 12, 12, 9)).toBe(0);
});

test("si les cartes changent (autre recherche), le paquet repart de la première : l'empreinte l'indique", () => {
  const { empreintePaquet } = L();
  expect(empreintePaquet(["a", "b"])).toBe(empreintePaquet(["a", "b"]));
  expect(empreintePaquet(["a", "b"])).not.toBe(empreintePaquet(["b", "a"]));
  expect(empreintePaquet(["a", "b"])).not.toBe(empreintePaquet(["a", "b", "c"]));
  expect(empreintePaquet(["a|b"])).not.toBe(empreintePaquet(["a", "b"]));
  expect(empreintePaquet([])).toBe("0:");
});

test("le composant : geste pris après 8 px seulement, toucher conservé, retour en place si on lâche trop tôt, carte du dessus au premier plan", () => {
  const c = lire("mobile/src/components/CarrouselCartes.tsx");
  expect(c).toContain("PanResponder.create({");
  expect(c).toContain("onMoveShouldSetPanResponderCapture: (_e, g) => !vivant.current.occupe && vivant.current.total > 1 && estBalayage(g.dx, g.dy),");
  expect(c).not.toContain("onStartShouldSetPanResponder"); // aucun geste au simple toucher : la carte reste cliquable
  expect(c).toContain("onPanResponderTerminate: () => revenir(),");
  expect(c).toContain("Animated.spring(v.dragX");
  expect(c).toContain("zIndex: dessus ? 2 : 1,");
  // la carte distribuée REVIENT dans la rangée (bas du paquet) avec une entrée douce, elle n'est pas supprimée
  expect(c).toContain("apresDistribution(s.debut, s.total)");
  expect(c).toContain("distribuee: s.cleDessus");
  expect(c).toContain("v.entree.setValue(0);");
  // jamais d'état figé : garde-fou si une animation est interrompue
  expect(c).toContain("setTimeout(() => { s.occupe = false; }");
  // accessibilité : suivante / précédente sans geste
  expect(c).toContain("label: 'Carte suivante'");
  expect(c).toContain("label: 'Carte précédente'");
});

test("l'écran « Autour de moi » : les deux carrousels du bas (offres, entreprises/lieux) sont des paquets ; les flèches distribuent / remontent ; plus de défilement libre", () => {
  const a = lire("mobile/src/app/(tabs)/autour.tsx");
  expect(a).toContain("import { CarrouselCartes, type CarrouselCartesHandle } from '@/components/CarrouselCartes';");
  expect((a.match(/<CarrouselCartes\b/g) || []).length).toBe(2);
  expect(a).toContain("ref={paquetOffres}");
  expect(a).toContain("ref={paquetPastilles}");
  expect(a).toContain("largeurCarte={BLOC_CARTE.offre.largeur}");
  expect(a).toContain("largeurCarte={BLOC_CARTE.pastille.largeur}");
  expect(a).toContain("if (f.sens === 1) paquet?.suivant();");
  expect(a).toContain("else paquet?.precedent();");
  expect(a).not.toContain("FlatList");
  expect(a).not.toContain("scrollToOffset");
  // le carrousel n'a aucun moyen de disparaître : il reste dans le panneau du bas, bouton « œil » mis à part (inchangé)
  expect(a).toContain("minHeight: BLOC_CARTE.panneau.hauteurMin");
  // les cartes gardent leur toucher : une offre s'ouvre, une pastille choisit sa ville
  expect(a).toContain("router.push(`/offre/${item.id}` as Href)");
  expect(a).toContain("onPress={() => choisirVille(item.cle)}");
});
