// Textes affichés dans une notification : toujours sur une ligne, 100 caractères au plus.
export const LONGUEUR_MAX = 100;

export function uneLigne(texte, max = LONGUEUR_MAX) {
  const c = Array.from(String(texte ?? "").replace(/\s+/g, " ").trim()); // par caractères entiers : un emoji n'est jamais coupé
  return c.length > max ? `${c.slice(0, max - 1).join("").trimEnd()}…` : c.join("");
}

export function apercuMessage({ content, attachment_type: piece } = {}) {
  if (piece === "image") return "📷 Photo";
  if (piece === "audio") return "🎤 Message vocal";
  if (piece === "video-interview") return "🎥 Entretien vidéo";
  if (piece) return "📎 Document";
  return uneLigne(content);
}

/** « 31/12 à 14:30 », heure de Dakar. */
export function dateEtHeure(date) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("fr-FR", { timeZone: "Africa/Dakar", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
      .formatToParts(date)
      .map((x) => [x.type, x.value])
  );
  return `${p.day}/${p.month} à ${p.hour}:${p.minute}`;
}
