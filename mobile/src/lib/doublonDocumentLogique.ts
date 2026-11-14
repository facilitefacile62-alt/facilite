// Anti-doublon des documents importés (14/11/2026) : règle PURE (sans import), testable seule. Une personne ne doit pas mettre deux fois le MÊME fichier dans Profil > Documents
// (avec seulement 2 places, un doublon en prend une pour rien).
//
// Même fichier = même nom (majuscules, minuscules et espaces en trop ignorés) ET, quand les deux tailles sont connues, même taille. La taille n'est connue que pour les documents
// importés depuis cette règle (elle est rangée dans `content.size` de la ligne `resumes`) : pour un ancien document, le nom seul décide.

export type DocumentConnu = { titre: string; taille?: number | null };

export function normaliserNomFichier(nom: string): string {
  return String(nom ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

const tailleConnue = (t: number | null | undefined): t is number => typeof t === 'number' && Number.isFinite(t) && t > 0;

/** Le document déjà présent qui est le même fichier que celui qu'on importe, ou null. Un fichier sans nom (photo prise à l'appareil) n'est jamais un doublon. */
export function documentDejaPresent(nouveau: { nom?: string | null; taille?: number | null }, existants: DocumentConnu[]): DocumentConnu | null {
  const nom = normaliserNomFichier(nouveau.nom ?? '');
  if (!nom) return null;
  for (const e of existants) {
    if (normaliserNomFichier(e.titre) !== nom) continue;
    if (tailleConnue(nouveau.taille) && tailleConnue(e.taille) && nouveau.taille !== e.taille) continue;
    return e;
  }
  return null;
}
