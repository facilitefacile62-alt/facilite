// Formats de fichiers acceptés pour les documents (CV, lettres, pièces d'identité…) : UNE seule liste, la même que celle de l'application et que celle des
// routes serveur (ALLOWED_MIME_TYPES dans src/lib/validation.js) : PDF, Word, JPEG, PNG, WebP. Logique PURE, sans dépendance.
//
// Pourquoi (audit du 28/12/2026) :
//  - le sélecteur de « Scanner ou importer » proposait aussi .avif, que le serveur refuse (415) : la personne voyait un échec après l'envoi ;
//  - une photo d'iPhone au format HEIC choisie dans « tous les fichiers » partait telle quelle et échouait côté serveur sans explication ;
//  - l'application convertit désormais les HEIC en JPEG avant l'envoi : le site dit la même chose, avant l'envoi.

import { extensionSure } from "./stockage.js";

export const EXTENSIONS_DOCUMENT = Object.freeze(["pdf", "doc", "docx", "jpg", "jpeg", "png", "webp"]);
export const EXTENSIONS_IMAGE = Object.freeze(["jpg", "jpeg", "png", "webp"]);
export const EXTENSIONS_WORD_PDF = Object.freeze(["pdf", "doc", "docx"]);

/** Valeur de l'attribut `accept` d'un champ fichier, d'après une liste d'extensions. */
export const accepter = (extensions) => extensions.map((e) => `.${e}`).join(",");

export const LIBELLE_FORMATS = "PDF, Word, JPEG, PNG ou WebP";
export const MESSAGE_HEIC =
  "Les photos au format HEIC ne sont pas lues sur le site. Depuis un iPhone, choisissez la photo dans votre galerie (elle est alors envoyée en JPEG), ou importez-la depuis l'application Facilité.";

/**
 * Contrôle un fichier choisi AVANT son envoi. `extensions` : la liste autorisée pour ce champ (par défaut tous les formats de document).
 * Renvoie { ok: true, extension } ou { ok: false, message } (message en français simple, jamais le nom du fichier).
 */
export function controlerFormat(nom, mime, extensions = EXTENSIONS_DOCUMENT) {
  const extension = extensionSure(nom, mime);
  if (extension === "heic" || extension === "heif") return { ok: false, message: MESSAGE_HEIC };
  if (!extension || !extensions.includes(extension)) {
    const liste = extensions === EXTENSIONS_DOCUMENT ? LIBELLE_FORMATS : extensions.map((e) => e.toUpperCase()).join(", ");
    return { ok: false, message: `Ce format de fichier n'est pas accepté. Formats acceptés : ${liste}.` };
  }
  return { ok: true, extension };
}
