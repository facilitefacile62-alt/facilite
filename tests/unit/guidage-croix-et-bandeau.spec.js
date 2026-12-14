const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");
const ts = require("typescript");

/**
 * Carte Locaux (application), 14/11/2026 — deux défauts relevés par l'utilisateur sur sa tablette :
 *  1. « j'ai cliqué sur X pour fermer mais le trajet reste » : l'itinéraire routier (57 km) se calcule en plusieurs secondes ; sa réponse arrivait APRÈS la croix et remettait le trajet.
 *  2. « la direction ne doit pas augmenter de taille jusqu'à cacher celle du trajet » : le bandeau de direction du guidage doit garder une taille bornée.
 */
const racine = path.join(__dirname, "../..");
const lire = (p) => fs.readFileSync(path.join(racine, p), "utf8").replace(/\r\n/g, "\n");
const charger = (rel) => {
  const code = ts.transpileModule(fs.readFileSync(path.join(racine, rel), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const module_ = { exports: {} };
  new Function("exports", "module", code)(module_.exports, module_);
  return module_.exports;
};

test("demandes numérotées : une réponse tardive d'un trajet effacé n'est pas gardée", () => {
  const { creerDemandesNumerotees } = charger("mobile/src/lib/demandesNumeroteesLogique.ts");
  const d = creerDemandesNumerotees();
  // la personne demande un itinéraire, puis appuie sur la croix AVANT la réponse
  const n1 = d.nouvelle();
  d.invalider();
  expect(d.estCourante(n1)).toBe(false); // le trajet ne revient plus
  // sans croix, la réponse est gardée
  const n2 = d.nouvelle();
  expect(d.estCourante(n2)).toBe(true);
  // deux demandes de suite : seule la dernière compte (la réponse de la première, plus lente, est ignorée)
  const a = d.nouvelle(), b = d.nouvelle();
  expect(d.estCourante(a)).toBe(false);
  expect(d.estCourante(b)).toBe(true);
  // croix après la réponse : rien à annuler, une nouvelle demande reste possible
  d.invalider();
  expect(d.estCourante(b)).toBe(false);
  expect(d.estCourante(d.nouvelle())).toBe(true);
});

test("la carte Locaux numérote tous ses calculs de trajet ; la croix et l'arrêt du guidage les annulent", () => {
  const a = lire("mobile/src/app/marketplace/autour.tsx");
  expect(a).toContain("import { creerDemandesNumerotees } from '@/lib/demandesNumeroteesLogique';");
  expect(a).toContain("if (demandesTrajet.current.estCourante(numero)) setTrajet(t);");
  // plus aucun calcul qui écrit directement le résultat dans l'état
  expect(a).not.toMatch(/calculerItineraire\([^;]+\)\.then\(setTrajet\)/);
  expect((a.match(/demanderTrajet\(/g) || []).length).toBeGreaterThanOrEqual(5); // 5 appels : trajet de « M'y rendre », 3 façons d'ouvrir un itinéraire (bulle, Carrousel, Démarrer) et le recalcul du guidage
  expect(a).toContain("onPress={quitterItineraire}");
  expect(a.replace(/\r\n/g, "\n")).toContain("effacerTrajet();\n    setRouteFermee(boutiqueParam ?? null);");
  expect(a).toContain("    setGuidage(null);\n    effacerTrajet();");
  expect(a).toContain("demandesTrajet.current.invalider();");
});

test("bandeau de direction : hauteur plafonnée à 16 % de l'écran, consigne sur une ligne sous la distance, écritures jamais agrandies par la police du téléphone", () => {
  const { hauteurMaxBandeau, PART_MAX_BANDEAU } = charger("mobile/src/lib/bandeauGuidageLogique.ts");
  expect(PART_MAX_BANDEAU).toBe(0.16);
  expect(hauteurMaxBandeau(844)).toBe(135);
  expect(hauteurMaxBandeau(568)).toBe(91);
  expect(hauteurMaxBandeau(1280)).toBe(205); // tablette
  expect(hauteurMaxBandeau(0)).toBe(120); // hauteur inconnue
  // la hauteur naturelle du bandeau avec la distance au-dessus et la consigne sur une ligne (2 × 14 de marge + 28 px de distance en ~34 + 17 px de consigne en ~22) tient dans le plafond dès 568 px
  expect(2 * 14 + 34 + 22).toBeLessThanOrEqual(hauteurMaxBandeau(568));
  const g = lire("mobile/src/components/GuidageNavigation.tsx");
  expect(g).toContain("maxHeight: hauteurMaxBandeau(hauteurEcran), overflow: 'hidden'");
  expect(g).toContain("numberOfLines={detail ? 1 : 2}");
  expect(g).toContain("return <Text maxFontSizeMultiplier={1} {...props} />;");
  // aucune écriture du composant ne contourne le plafond de police
  expect((g.match(/<Text /g) || []).length).toBe(1); // celle du composant Texte lui-même
  expect((g.match(/<Texte/g) || []).length).toBeGreaterThanOrEqual(10);
  // l'interface existante est intacte
  for (const t of ["Puis", "Recentrer", "km/h", "Arrêter le guidage", "heureArrivee(minutes)"]) expect(g).toContain(t);
});
