// Quel genre de fichier est un document du profil, et comment le montrer dans la liste. Mêmes règles que l'application
// (mobile/src/lib/typeDocumentLogique.ts) : on reconnaît un Word, un PDF ou une photo sans l'ouvrir, et aucune ligne n'est grise.

const FAMILLE_PAR_EXTENSION = {
  doc: "word",
  docx: "word",
  pdf: "pdf",
  jpg: "photo",
  jpeg: "photo",
  png: "photo",
  webp: "photo",
  heic: "photo",
  heif: "photo",
  avif: "photo",
  gif: "photo",
  xls: "tableur",
  xlsx: "tableur",
  csv: "tableur",
  ods: "tableur",
  txt: "texte",
  rtf: "texte",
  odt: "texte",
  md: "texte",
};

/** Couleur de l'icône et de l'étiquette ; lettres de l'icône, ou pictogramme Font Awesome quand il n'y a pas de lettres. */
export const APPARENCE_DOCUMENT = {
  word: { couleur: "#2B579A", lettres: "W", picto: "" },
  pdf: { couleur: "#C62828", lettres: "PDF", picto: "" },
  photo: { couleur: "#6D28D9", lettres: "", picto: "fa-image" },
  tableur: { couleur: "#217346", lettres: "X", picto: "" },
  texte: { couleur: "#0F766E", lettres: "TXT", picto: "" },
  autre: { couleur: "#4338CA", lettres: "", picto: "fa-file" },
  "sans-fichier": { couleur: "#B45309", lettres: "", picto: "fa-file-lines" },
};

const extensionFichier = (nom) => /\.([a-z0-9]{1,5})(?:\?.*)?\s*$/i.exec(nom || "")?.[1].toLowerCase() || "";

const extensionDocument = (doc) => extensionFichier(doc?.file_url) || extensionFichier(doc?.title);

export function familleDocument(doc) {
  const chemin = String(doc?.file_url ?? "").trim();
  if (!chemin) return "sans-fichier";
  const mime = /^data:([^;,]*)/i.exec(chemin)?.[1].toLowerCase();
  if (mime) {
    if (mime.startsWith("image/")) return "photo";
    if (mime.includes("word")) return "word";
    if (mime === "application/pdf") return "pdf";
  }
  const familles = [extensionFichier(chemin), extensionFichier(doc?.title)].map((e) => FAMILLE_PAR_EXTENSION[e]);
  if (familles.includes("word")) return "word";
  if (familles.includes("photo")) return "photo";
  const extension = extensionDocument(doc);
  return extension ? (FAMILLE_PAR_EXTENSION[extension] ?? "autre") : "pdf";
}

export function etiquetteDocument(doc) {
  const famille = familleDocument(doc);
  if (famille === "autre") return extensionDocument(doc).toUpperCase();
  return { word: "WORD", pdf: "PDF", photo: "PHOTO", tableur: "TABLEUR", texte: "TEXTE", "sans-fichier": "SANS FICHIER" }[famille];
}
