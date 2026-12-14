// Cadrage de la carte quand « Itinéraire » ne laisse que ma position, la boutique visée et son carrousel (demande du 14/12/2026). Règle PURE (sans import), testable seule.
// Le carrousel s'ouvre du côté OPPOSÉ à ma position : sous la boutique quand elle est au sud de moi, au-dessus sinon. Il ne me cache donc jamais.
export const HAUTEUR_CARROUSEL = 260;

export function cadreItineraire({ largeurEcran, margeEncoche, versLeSud }: { largeurEcran: number; margeEncoche: number; versLeSud: boolean }) {
  return {
    haut: margeEncoche + 80 + (versLeSud ? 0 : HAUTEUR_CARROUSEL), // sous la barre de recherche
    bas: 90 + (versLeSud ? HAUTEUR_CARROUSEL : 0), // au-dessus de la pastille distance / durée
    cote: Math.min(155, Math.round(largeurEcran * 0.4)), // le carrousel reste entre les boutons ronds de gauche et de droite
  };
}
