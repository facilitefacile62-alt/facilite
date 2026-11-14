// Boutiques de la carte et produits : règle PURE (sans import), testable seule.
//
// Une boutique qui n'a publié AUCUN produit n'a ni bulle (carrousel) ni point sur la carte (demande du 14/11/2026 : « les commerçants qui n'ont pas mis de produit ne mettent pas leur
// carrousel ni ne les rendent visibles dans la carte »). « Au moins un produit » = au moins un article ACTIF, quel que soit le stock (une boutique en rupture a bien mis des produits ;
// le filtre « En stock (LIVE) » reste, lui, réservé aux boutiques qui ont du stock).
export type LigneArticle = { store_id: string | null; quantite: number | null };

export function ensemblesDeProduits(lignes: LigneArticle[]): { avecProduit: Set<string>; enStock: Set<string> } {
  const avecProduit = new Set<string>();
  const enStock = new Set<string>();
  for (const l of lignes) {
    if (!l.store_id) continue;
    avecProduit.add(l.store_id);
    if ((l.quantite ?? 0) > 0) enStock.add(l.store_id);
  }
  return { avecProduit, enStock };
}

/**
 * Ne garde que les boutiques qui ont au moins un produit. `lectureReussie` = false (réseau, droits) : on NE cache RIEN, une panne de lecture ne doit pas vider la carte.
 */
export function garderBoutiquesAvecProduits<T extends { id: string }>(boutiques: T[], avecProduit: Set<string>, lectureReussie: boolean): T[] {
  if (!lectureReussie) return boutiques;
  return boutiques.filter((b) => avecProduit.has(b.id));
}
