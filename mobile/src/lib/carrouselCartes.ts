// Logique PURE (sans import, testable seule) du carrousel « cartes distribuées » du bloc du bas de la carte « Autour de moi » (Facilité).
//
// Demande de l'utilisateur (06/12/2026) : « balayer le carrousel comme les gens qui distribuent des cartes ». On pousse la carte du dessus d'un geste : elle s'en va,
// passe EN BAS DU PAQUET (elle revient à la fin), la carte d'en dessous prend sa place. Le carrousel ne disparaît jamais et les cartes tournent sans fin.
//
// Le paquet est une liste circulaire : `debut` est l'indice de la carte du dessus ; rien n'est supprimé, seul l'ordre tourne.

export type DecisionRelache = 'distribuer' | 'rester';

/** Glissement (px) à partir duquel un relâchement distribue la carte (le panneau du bas ne fait que ~90 px de haut : un geste vers le haut ou le bas doit y tenir). */
export const SEUIL_DISTRIBUTION = 44;
/** Vitesse (px/ms) à partir de laquelle un petit coup sec distribue la carte, même sur une courte distance. */
export const VITESSE_DISTRIBUTION = 0.35;
/** En dessous de cette distance (px), un coup sec n'est qu'un tremblement du doigt. */
export const DISTANCE_MIN_COUP_SEC = 12;
/** Glissement (px) à partir duquel le geste est pris pour un balayage (et non un simple toucher qui ouvre l'offre). */
export const SEUIL_DEBUT_BALAYAGE = 8;

/** Distance parcourue par le doigt, quelle que soit la direction (gauche, droite, haut, bas). */
export function distanceGeste(dx: number, dy: number): number {
  return Math.sqrt(dx * dx + dy * dy);
}

/** Un déplacement est-il assez grand pour être un balayage ? (sinon le toucher revient à la carte : ouvrir l'offre). */
export function estBalayage(dx: number, dy: number): boolean {
  return distanceGeste(dx, dy) > SEUIL_DEBUT_BALAYAGE;
}

/** Au relâchement : la carte part en bas du paquet, ou revient à sa place. Un paquet d'une seule carte ne distribue rien. */
export function decisionRelache(dx: number, dy: number, vitesse: number, total: number): DecisionRelache {
  if (total < 2) return 'rester';
  const d = distanceGeste(dx, dy);
  if (d >= SEUIL_DISTRIBUTION) return 'distribuer';
  if (vitesse >= VITESSE_DISTRIBUTION && d >= DISTANCE_MIN_COUP_SEC) return 'distribuer';
  return 'rester';
}

/** Indice de la carte du dessus après avoir distribué la première en bas du paquet. */
export function apresDistribution(debut: number, total: number): number {
  if (total < 1) return 0;
  return (((debut + 1) % total) + total) % total;
}

/** Indice de la carte du dessus après avoir remonté la dernière carte du paquet sur le dessus. */
export function apresRetour(debut: number, total: number): number {
  if (total < 1) return 0;
  return (((debut - 1) % total) + total) % total;
}

/** Les `nombre` premières cartes du paquet, dans l'ordre où elles se posent (dessus d'abord), sans jamais en répéter une. */
export function cartesAffichees<T>(donnees: readonly T[], debut: number, nombre: number): T[] {
  const total = donnees.length;
  if (total === 0 || nombre <= 0) return [];
  const base = ((debut % total) + total) % total;
  const n = Math.min(nombre, total);
  const sortie: T[] = [];
  for (let i = 0; i < n; i++) sortie.push(donnees[(base + i) % total]);
  return sortie;
}

/**
 * Combien de cartes poser pour que la rangée soit toujours pleine, même au milieu d'une glissade : celles qui se voient (entières ou à moitié)
 * plus UNE de réserve, sinon une case resterait vide pendant que le paquet avance. Jamais plus que le paquet.
 */
export function nombreARendre(largeurDisponible: number, largeurCarte: number, ecart: number, marge: number, total: number): number {
  const pas = largeurCarte + ecart;
  if (largeurCarte <= 0 || total <= 0) return 0;
  const utile = Math.max(0, largeurDisponible - 2 * marge);
  const visibles = Math.ceil((utile + ecart) / pas);
  return Math.min(total, Math.max(1, visibles) + 1);
}

/** Empreinte du paquet : si elle change (autre recherche, autres offres), le paquet repart de la première carte. */
export function empreintePaquet(cles: readonly string[]): string {
  return cles.length + ':' + cles.join('|');
}
