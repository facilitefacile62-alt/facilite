/**
 * Règles de la demande de suppression faite sur la page /suppression-compte (navigateur et WebView de l'application).
 */
export const MOT_CONFIRMATION = "SUPPRIMER";

/** La casse est ignorée : le clavier d'un téléphone met souvent « Supprimer ». */
export function motValide(saisie) {
  return String(saisie || "").trim().toUpperCase() === MOT_CONFIRMATION;
}

export function dateLisible(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
}

export const MESSAGE_APP_SUPPRESSION = "facilite:suppression-demandee";

/** Message envoyé à l'application (WebView) après la demande : elle déconnecte la session native. */
export function messagePourApp(prevueLe) {
  return JSON.stringify({ type: MESSAGE_APP_SUPPRESSION, prevueLe });
}
