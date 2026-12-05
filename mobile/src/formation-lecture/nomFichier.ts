// Nom du fichier de voix pour un texte dit : identique à la fonction « nomFichier » des pages (sons/<nom>.mp3).
// Ne pas modifier sans modifier aussi celle des pages de la formation : les noms de fichiers en dépendent.
const CODES: Record<string, string> = { é: 'e1', è: 'e2', ê: 'e3', ë: 'e4', à: 'a2', â: 'a3', î: 'i3', ï: 'i4', ô: 'o3', û: 'u3', ù: 'u2', ü: 'u4', ç: 'c5', œ: 'oe' };

export function nomFichier(texte: string): string {
  return String(texte)
    .toLowerCase()
    .normalize('NFC')
    .replace(/[éèêëàâîïôûùüçœ]/g, (c) => CODES[c])
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
