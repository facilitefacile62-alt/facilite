// Colonne de boutons des cartes « Autour de moi » (Facilité et Locaux) : recentrer, jour / nuit, couches, zoom + et zoom −.
//
// Avant (14/11/2026) : colonne posée à 140 px sous la barre d'état, 5 boutons de 44 px et 10 px d'écart = 260 px de haut, sans tenir compte de la hauteur de l'écran. Le bloc du
// bas (bandeau « offres ouvertes », choix Entreprises / Offres, ronds des entreprises) fait environ 226 px : sur un écran court (320×568, 360×640, 375×667) la colonne passait SUR ce
// bloc et des boutons en cachaient d'autres. Sur un vrai téléphone, la barre d'état décale encore la colonne vers le bas.
//
// Ici : la colonne reste à sa place habituelle quand il y a de la place ; sinon, dans cet ordre, elle remonte un peu, puis rétrécit, puis perd les deux boutons de zoom
// (le zoom se fait aussi à deux doigts). Les boutons « Recentrer », « Jour / nuit » et « Couches » restent toujours.
export type MiseEnPageCommandes = { nombre: number; taille: number; ecart: number; haut: number };

type Candidat = { nombre: number; taille: number; ecart: number; compact: boolean };

// Du plus proche de la maquette au plus serré. Un bouton de 44 px au moins est préféré à la présence du zoom.
const CANDIDATS: Candidat[] = [
  { nombre: 5, taille: 44, ecart: 10, compact: false },
  { nombre: 5, taille: 44, ecart: 10, compact: true },
  { nombre: 5, taille: 40, ecart: 8, compact: true },
  { nombre: 3, taille: 44, ecart: 10, compact: false },
  { nombre: 3, taille: 44, ecart: 10, compact: true },
  { nombre: 5, taille: 36, ecart: 6, compact: true },
  { nombre: 3, taille: 36, ecart: 6, compact: true },
];

const MARGE_AU_DESSUS_DU_BLOC = 10;

export const hauteurColonne = (nombre: number, taille: number, ecart: number): number => nombre * taille + (nombre - 1) * ecart;

export function miseEnPageCommandesCarte(p: { hauteurEcran: number; hauteurBloc: number; margeHautNormale: number; margeHautCompacte: number }): MiseEnPageCommandes {
  const normale: MiseEnPageCommandes = { nombre: 5, taille: 44, ecart: 10, haut: p.margeHautNormale };
  // Tant que les hauteurs ne sont pas connues (premier affichage), on garde la maquette.
  if (!(p.hauteurEcran > 0) || !(p.hauteurBloc > 0)) return normale;
  const basMax = p.hauteurEcran - p.hauteurBloc - MARGE_AU_DESSUS_DU_BLOC;
  for (const c of CANDIDATS) {
    const haut = c.compact ? p.margeHautCompacte : p.margeHautNormale;
    if (haut + hauteurColonne(c.nombre, c.taille, c.ecart) <= basMax) return { nombre: c.nombre, taille: c.taille, ecart: c.ecart, haut };
  }
  // Rien ne tient (écran minuscule) : le plus serré, sans jamais passer sur le bloc plus que nécessaire.
  const dernier = CANDIDATS[CANDIDATS.length - 1];
  return { nombre: dernier.nombre, taille: dernier.taille, ecart: dernier.ecart, haut: p.margeHautCompacte };
}
