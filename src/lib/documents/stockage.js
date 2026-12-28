// Documents (CV, lettres, attestations) : noms de fichiers pour le stockage et messages d'erreur d'import. Logique PURE, sans dépendance.
//
// Pourquoi (audit du 28/12/2026) :
//  - l'extension se lisait avec `nom.split('.').pop()` : pour un nom SANS point (« Mon CV »), l'« extension » était le nom entier, espaces compris, et la clé
//    de stockage devenait « <id>/cvs/1734500000000.mon cv ». On lit maintenant le type du fichier d'abord, puis la fin du nom (1 à 5 caractères après un point) ;
//  - les routes de candidature mettaient le nom d'origine du fichier dans la clé de stockage (accents, espaces, parenthèses) : on le nettoie ;
//  - une erreur d'envoi ou d'enregistrement était avalée en silence (l'écran disait « ajouté » alors que rien n'était enregistré) : on dit la cause.

const EXTENSION_PAR_MIME = {
  "application/pdf": "pdf",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "image/heif": "heif",
};

/** Extension propre d'un fichier : d'après son type MIME, sinon d'après la fin de son nom. Chaîne vide si on ne peut pas la déterminer (jamais le nom entier). */
export function extensionSure(nom, mime) {
  const type = String(mime ?? "").split(";")[0].trim().toLowerCase();
  if (EXTENSION_PAR_MIME[type]) return EXTENSION_PAR_MIME[type];
  const fin = /\.([A-Za-z0-9]{1,5})$/.exec(String(nom ?? "").trim());
  return fin ? fin[1].toLowerCase() : "";
}

/** Nom de fichier sans accent ni caractère spécial, pour une clé de stockage (80 caractères au plus, extension conservée). */
export function nomPourCle(nom, longueurMax = 80) {
  const brut = String(nom ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const propre = brut.replace(/[^a-zA-Z0-9._-]/g, "_").replace(/_+/g, "_").replace(/^[._-]+/, "");
  if (!propre) return "fichier";
  if (propre.length <= longueurMax) return propre;
  const fin = /(\.[A-Za-z0-9]{1,5})$/.exec(propre);
  const extension = fin ? fin[1] : "";
  return propre.slice(0, longueurMax - extension.length) + extension;
}

/** Retire d'un message technique tout ce qui pourrait identifier quelqu'un (e-mails, identifiants, adresses), et le coupe à 80 caractères. */
export function causeCourte(erreur) {
  const brut = erreur && typeof erreur === "object" && "message" in erreur ? String(erreur.message) : String(erreur ?? "");
  return brut
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "[id]")
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s"')]+/gi, "[adresse]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

/** Phrase affichée quand le fichier n'a pas pu être envoyé dans le stockage (une copie de secours est alors gardée dans le profil). */
export function messageEnvoiFichierEchoue(erreur) {
  return `Le fichier n'a pas pu être envoyé au stockage (cause : ${causeCourte(erreur) || "inconnue"}). Une copie de secours est gardée dans votre profil ; si le document ne s'ouvre pas, supprimez-le puis ajoutez-le de nouveau.`;
}

/** Phrase affichée quand la ligne du document n'a pas pu être enregistrée dans le profil (au lieu de dire « ajouté » à tort). */
export function messageEnregistrementEchoue(erreur) {
  const cause = causeCourte(erreur);
  if (/quota|plus de \d+ documents|limite/i.test(cause)) {
    return "Limite atteinte : vous pouvez conserver au maximum 5 documents importés. Supprimez-en un depuis votre profil, puis réessayez.";
  }
  if (/jwt|session|unauthorized|401/i.test(cause)) {
    return "Votre session a expiré. Déconnectez-vous puis reconnectez-vous, et réessayez.";
  }
  return `Le document n'a pas pu être enregistré dans votre profil (cause : ${cause || "inconnue"}). Réessayez.`;
}
