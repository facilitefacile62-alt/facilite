// Suppression de compte, côté application : la demande se fait sur la page du site (WebView), l'application ne fait que
// réagir. Aucun import React Native ici : ces fonctions sont testées seules.

export const MESSAGE_APP_SUPPRESSION = 'facilite:suppression-demandee';

/** Date prévue annoncée par la page /suppression-compte, ou null si le message n'est pas celui-là. */
export function lirePrevueLe(donnees: string): string | null {
  try {
    const m = JSON.parse(donnees);
    return m?.type === MESSAGE_APP_SUPPRESSION && typeof m.prevueLe === 'string' ? m.prevueLe : null;
  } catch {
    return null;
  }
}

/** « 11/01/2027 » (sans dépendre des langues installées sur le téléphone). */
export function dateCourte(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const deux = (n: number) => String(n).padStart(2, '0');
  return `${deux(d.getDate())}/${deux(d.getMonth() + 1)}/${d.getFullYear()}`;
}
