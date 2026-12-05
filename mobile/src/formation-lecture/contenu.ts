// Contenu de la formation de lecture « Miki et Mimi » : pages, voix de l'utilisateur, consignes composées.
// Il est copié par `npm run formation:sync` dans ./contenu-genere/ (dossier ignoré par git : jamais commité).
// Sans cette copie, CONTENU vaut null et l'écran l'explique au lieu de planter.

export type ContenuFormation = {
  PAGES: Record<string, string>;
  TITRES: Record<string, string>;
  /** Voix de l'utilisateur : nom de fichier (sans extension) → ressource audio. Vide tant qu'il n'a rien enregistré. */
  SONS: Record<string, number>;
  GABARITS: string[];
  texteParle: (texte: string) => string;
  morceaux: (texte: string, gabarits: string[]) => string[] | null;
};

function charger(): ContenuFormation | null {
  try {
    // Chargement optionnel : si le dossier généré est absent, Metro laisse passer et le catch répond null.
    const pages = require('./contenu-genere/pages');
    const sons = require('./contenu-genere/sons');
    const composition = require('./contenu-genere/composition');
    return {
      PAGES: pages.PAGES,
      TITRES: pages.TITRES,
      SONS: sons.SONS,
      GABARITS: composition.GABARITS,
      texteParle: composition.texteParle,
      morceaux: composition.morceaux,
    };
  } catch {
    return null;
  }
}

export const CONTENU = charger();
