const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");
const ts = require("typescript");

/**
 * Carte Locaux — 14/11/2026 : « les commerçants qui n'ont pas mis de produit ne mettent pas leur carrousel ni ne les rendent visibles dans la carte ».
 * Une boutique sans aucun article ACTIF n'a ni bulle ni point sur la carte (grande carte et mini-carte : même chargement). Relevé en production le 14/11/2026 :
 * 14 boutiques de produits avec position, dont 4 sans aucun produit ; 1 boutique de service, avec un article.
 */
const racine = path.join(__dirname, "../..");
const lire = (p) => fs.readFileSync(path.join(racine, p), "utf8").replace(/\r\n/g, "\n");
const charger = (rel) => {
  const code = ts.transpileModule(fs.readFileSync(path.join(racine, rel), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const module_ = { exports: {} };
  new Function("exports", "module", code)(module_.exports, module_);
  return module_.exports;
};

test("ensemblesDeProduits : « avec produit » = au moins un article actif, « en stock » = au moins un article avec du stock", () => {
  const { ensemblesDeProduits } = charger("mobile/src/lib/boutiquesAvecProduitsLogique.ts");
  const { avecProduit, enStock } = ensemblesDeProduits([
    { store_id: "A", quantite: 5 },
    { store_id: "A", quantite: 0 },
    { store_id: "B", quantite: 0 },      // produits mais rupture de stock : a bien mis des produits
    { store_id: "C", quantite: null },   // quantité inconnue : produit publié, pas « en stock »
    { store_id: null, quantite: 3 },     // ligne sans boutique : ignorée
  ]);
  expect([...avecProduit].sort()).toEqual(["A", "B", "C"]);
  expect([...enStock]).toEqual(["A"]);
});

test("garderBoutiquesAvecProduits : les boutiques sans produit sont écartées ; une lecture en échec ne cache rien", () => {
  const { garderBoutiquesAvecProduits } = charger("mobile/src/lib/boutiquesAvecProduitsLogique.ts");
  const boutiques = [{ id: "A" }, { id: "B" }, { id: "D" }, { id: "E" }];
  const avecProduit = new Set(["A", "B"]);
  expect(garderBoutiquesAvecProduits(boutiques, avecProduit, true).map((b) => b.id)).toEqual(["A", "B"]);
  // tout le monde est sans produit : la carte est vide (c'est voulu)
  expect(garderBoutiquesAvecProduits(boutiques, new Set(), true)).toEqual([]);
  // lecture des articles en échec (réseau, droits) : toutes les boutiques restent, une panne ne vide pas la carte
  expect(garderBoutiquesAvecProduits(boutiques, new Set(), false).map((b) => b.id)).toEqual(["A", "B", "D", "E"]);
  // l'ordre d'origine (distance) est conservé
  expect(garderBoutiquesAvecProduits([{ id: "B" }, { id: "A" }], avecProduit, true).map((b) => b.id)).toEqual(["B", "A"]);
});

test("le chargement des boutiques de la carte applique la règle (grande carte et mini-carte)", () => {
  const b = lire("mobile/src/lib/boutiquesCarte.ts");
  expect(b).toContain("import { ensemblesDeProduits, garderBoutiquesAvecProduits } from '@/lib/boutiquesAvecProduitsLogique';");
  expect(b).toContain(".from('marketplace_items').select('store_id, quantite').eq('actif', true).limit(5000)");
  expect(b).toContain("const liste = garderBoutiquesAvecProduits(toutes, avecProduit, !erreurArticles);");
  // le filtre « En stock (LIVE) » garde son sens : stock > 0
  expect(b).toContain("enStock: idsEnStock.has(b.id as string),");
  // les deux écrans passent par ce chargement : ni bulle ni point pour une boutique sans produit
  expect(lire("mobile/src/app/marketplace/autour.tsx")).toContain("chargerBoutiquesCarte(position)");
  expect(lire("mobile/src/components/MiniCarteBoutiques.tsx")).toContain("chargerBoutiquesCarte(position)");
  // aucune écriture en base
  expect(b).not.toMatch(/\.(insert|update|delete|upsert)\(/);
});
