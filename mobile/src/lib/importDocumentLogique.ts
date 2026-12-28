// Import d'un document depuis le profil : règles PURES (sans import React Native), testables seules.
//
// Pourquoi ce fichier (préparation de l'examen Apple, 28/12/2026) : l'écran « Envoi en cours… » de Profil > Documents pouvait tourner SANS FIN et
// sans aucun message : aucune étape n'avait de délai maximum, et une erreur de lecture, d'envoi ou de réseau n'était expliquée qu'avec le texte
// technique brut. Ici : un délai maximum par étape, des messages clairs en français (« Le document n'a pas pu être importé : … »), et une entrée de
// journal SANS donnée personnelle (ni nom de fichier, ni identifiant, ni adresse, ni chemin).

export type EtapeImport = 'selection' | 'lecture' | 'envoi' | 'enregistrement' | 'liste';

/**
 * Délai maximum de chaque étape, en millisecondes. La sélection du fichier n'en a pas (la personne choisit à son rythme) : seules les étapes
 * que fait l'application elle-même sont bornées. Total pire cas : 175 s (2 min 55) avant un message d'erreur.
 */
export const DELAIS_IMPORT_MS: Record<Exclude<EtapeImport, 'selection'>, number> = {
  liste: 20_000,
  lecture: 45_000,
  envoi: 90_000,
  enregistrement: 20_000,
};

/** Erreur d'import : l'étape où elle s'est produite, un code court sans donnée personnelle, et la raison lisible en français. */
export class ErreurImport extends Error {
  etape: EtapeImport;
  code: string;
  /** Cause technique courte (80 caractères), nettoyée de toute donnée personnelle : affichée avec le code pour qu'une capture d'écran suffise à diagnostiquer. */
  detail: string;
  constructor(etape: EtapeImport, code: string, raison: string, detail = '') {
    super(raison);
    this.name = 'ErreurImport';
    this.etape = etape;
    this.code = code;
    this.detail = detail;
  }
}

/** Rejette avec une ErreurImport « délai » si la promesse n'a pas fini après `ms`. L'opération d'origine n'est pas annulée (elle ne peut pas l'être partout) : son résultat tardif est simplement ignoré. */
export function avecDelai<T>(promesse: Promise<T>, ms: number, etape: EtapeImport): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const minuteur = setTimeout(() => reject(new ErreurImport(etape, `${etape}-delai`, RAISON_DELAI[etape])), ms);
    promesse.then(
      (v) => {
        clearTimeout(minuteur);
        resolve(v);
      },
      (e) => {
        clearTimeout(minuteur);
        reject(e);
      }
    );
  });
}

const RAISON_DELAI: Record<EtapeImport, string> = {
  selection: "le choix du fichier n'a pas répondu. Fermez puis rouvrez l'application, et réessayez.",
  lecture: "le fichier n'a pas pu être lu à temps. S'il est dans iCloud et pas encore téléchargé, ouvrez-le d'abord dans l'application Fichiers (il se télécharge), puis réessayez.",
  envoi: "l'envoi a pris trop de temps. Vérifiez votre connexion internet puis réessayez.",
  enregistrement: "l'enregistrement dans votre profil a pris trop de temps. Vérifiez dans Profil > Documents si le document y est déjà, sinon réessayez.",
  liste: "la vérification de votre profil a pris trop de temps. Vérifiez votre connexion internet puis réessayez.",
};

/** Messages métier déjà rédigés en français par l'application : on les garde tels quels (ils expliquent déjà quoi faire). */
const MESSAGES_METIER = [/trop lourd/i, /déjà dans votre profil/i, /au maximum/i, /Autorisez l'accès/i, /fichier vide/i];

/** Transforme n'importe quelle erreur en ErreurImport avec une raison claire. `etape` = l'étape en cours quand l'erreur est survenue. */
export function classerErreur(e: unknown, etape: EtapeImport): ErreurImport {
  if (e instanceof ErreurImport) return e;
  const brut = e instanceof Error ? e.message : typeof e === 'string' ? e : '';
  const detail = nettoyerTexte(brut).slice(0, 80);
  if (MESSAGES_METIER.some((m) => m.test(brut))) return new ErreurImport(etape, `${etape}-regle`, brut.charAt(0).toLowerCase() + brut.slice(1), detail);
  if (/network request failed|failed to fetch|fetch failed|internet|offline|timed? ?out|econn|enotfound|request aborted/i.test(brut)) {
    return new ErreurImport(etape, `${etape}-reseau`, 'pas de connexion internet (ou connexion trop faible). Vérifiez-la puis réessayez.', detail);
  }
  if (/jwt|token|not authenticated|session|invalid claim|unauthorized|401/i.test(brut)) {
    return new ErreurImport(etape, `${etape}-session`, 'votre session a expiré. Déconnectez-vous puis reconnectez-vous, et réessayez.', detail);
  }
  if (/quota atteint|plus de \d+ documents/i.test(brut)) {
    return new ErreurImport(etape, `${etape}-quota`, "vous avez atteint le nombre maximum de documents importés. Supprimez-en un dans Profil > Documents, puis réessayez.", detail);
  }
  if (/row-level security|rls|not allowed|forbidden|permission|403|policy/i.test(brut)) {
    return new ErreurImport(etape, `${etape}-droits`, "l'envoi n'est pas autorisé pour ce compte. Déconnectez-vous puis reconnectez-vous ; si cela continue, écrivez-nous depuis la page Contact.", detail);
  }
  if (/exceeded the maximum|payload too large|entity too large|413|too large/i.test(brut)) {
    return new ErreurImport(etape, `${etape}-taille`, 'le fichier est trop volumineux (10 Mo maximum).', detail);
  }
  if (/mime|not supported|unsupported|invalid file|type de fichier/i.test(brut)) {
    return new ErreurImport(etape, `${etape}-type`, "ce type de fichier n'est pas accepté (PDF, Word ou photo).", detail);
  }
  if (/PickingInProgress|already.*(picking|presenting)|MissingViewController|view controller/i.test(brut)) {
    return new ErreurImport('selection', 'selection-occupee', "le choix du fichier n'a pas pu s'ouvrir. Fermez complètement l'application, rouvrez-la, et réessayez.", detail);
  }
  if (/lecture du fichier|fichier vide|filereader|blob/i.test(brut)) {
    return new ErreurImport('lecture', 'lecture-erreur', "le fichier n'a pas pu être lu. Choisissez-le de nouveau (s'il est dans iCloud, ouvrez-le d'abord dans l'application Fichiers).", detail);
  }
  return new ErreurImport(etape, `${etape}-inconnue`, 'une erreur inattendue est survenue. Réessayez.', detail);
}

/** Message affiché à la personne : toujours « Le document n'a pas pu être importé : … », avec le code court pour nous le transmettre. */
export function messageImport(e: ErreurImport): string {
  const cause = e.detail ? ` · cause : ${e.detail}` : '';
  return `Le document n'a pas pu être importé : ${e.message.replace(/\.?\s*$/, '')}.\n\n(Code : ${e.code}${cause})`;
}

/** Retire d'un texte technique tout ce qui pourrait identifier quelqu'un : e-mails, identifiants, chemins, adresses, longs numéros. */
export function nettoyerTexte(texte: string): string {
  return String(texte ?? '')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '[id]')
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s"')]+/gi, '[adresse]')
    .replace(/(?:[A-Za-z]:)?[\\/][^\s"')]*[\\/][^\s"')]+/g, '[chemin]')
    .replace(/\b\d{6,}\b/g, '[nombre]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

export type EntreeJournalImport = {
  date: string;
  etape: EtapeImport;
  code: string;
  /** Type MIME du fichier (« application/pdf », « image/jpeg »…) : jamais son nom. */
  type: string;
  /** Taille arrondie au Ko ; null si inconnue. */
  tailleKo: number | null;
  dureeMs: number | null;
  plateforme: string;
  /** Message technique d'origine, nettoyé de toute donnée personnelle et coupé à 120 caractères. */
  detail: string;
};

/** Construit l'entrée de journal : UNIQUEMENT des champs listés ici (jamais d'objet d'erreur ni de fichier recopié tel quel). */
export function entreeJournal(
  e: ErreurImport,
  brut: unknown,
  contexte: { type?: string | null; tailleOctets?: number | null; dureeMs?: number | null; plateforme?: string; maintenant?: Date }
): EntreeJournalImport {
  const message = brut instanceof Error ? brut.message : typeof brut === 'string' ? brut : '';
  const taille = typeof contexte.tailleOctets === 'number' && Number.isFinite(contexte.tailleOctets) ? Math.round(contexte.tailleOctets / 1024) : null;
  const type = /^[a-z]+\/[a-z0-9.+-]+$/i.test(contexte.type ?? '') ? String(contexte.type) : 'inconnu';
  return {
    date: (contexte.maintenant ?? new Date()).toISOString(),
    etape: e.etape,
    code: e.code,
    type,
    tailleKo: taille,
    dureeMs: typeof contexte.dureeMs === 'number' ? Math.round(contexte.dureeMs) : null,
    plateforme: contexte.plateforme ?? 'inconnue',
    detail: nettoyerTexte(message),
  };
}

/** Heure actuelle en millisecondes (fonction à part : les écrans la lisent sans appeler Date.now() pendant le rendu). */
export const horloge = (): number => Date.now();

/** Ajoute une entrée en gardant seulement les `max` dernières (les plus récentes en premier). */
export function ajouterAuJournal(journal: EntreeJournalImport[], entree: EntreeJournalImport, max = 20): EntreeJournalImport[] {
  return [entree, ...journal].slice(0, max);
}

// ─────────────────────────────────────────────────────────────────────────────
// Types de fichiers acceptés, nom de stockage, état d'un import (règles pures, 28/12/2026).
// ─────────────────────────────────────────────────────────────────────────────

/** Extensions acceptées : PDF, photos (jpeg, png, heic/heif, webp) et Word. Le contrôle se fait ICI, pas dans le sélecteur d'iOS. */
export const EXTENSIONS_ACCEPTEES = ['pdf', 'jpg', 'jpeg', 'png', 'heic', 'heif', 'webp', 'doc', 'docx'];

/** Liste montrée au sélecteur de fichiers. Si iOS la refuse, on retombe sur « tous les types » et on contrôle l'extension nous-mêmes. */
export const TYPES_SELECTEUR_DOCUMENT = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/heic',
  'image/heif',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
];

const EXTENSION_PAR_MIME: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'image/webp': 'webp',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
};

const MIME_PAR_EXTENSION: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  heic: 'image/heic',
  heif: 'image/heif',
  webp: 'image/webp',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

/**
 * Extension « propre » (lettres et chiffres, 5 au plus) d'un fichier choisi. Le type MIME donné par le téléphone passe en premier (une photo dont le nom
 * dit « .HEIC » mais dont le contenu est déjà du JPEG doit rester un .jpg), puis la fin du nom. Chaîne vide si on ne sait pas.
 */
export function extensionPropre(nom: string | null | undefined, mime: string | null | undefined): string {
  const type = String(mime ?? '').toLowerCase().split(';')[0].trim();
  if (EXTENSION_PAR_MIME[type]) return EXTENSION_PAR_MIME[type];
  const m = /\.([A-Za-z0-9]{1,5})$/.exec(String(nom ?? '').trim());
  return m ? m[1].toLowerCase() : '';
}

/** Contrôle le type du fichier et renvoie son extension propre et le type MIME à déclarer au stockage. Lève une ErreurImport claire sinon. */
export function verifierTypeFichier(nom: string | null | undefined, mime: string | null | undefined): { extension: string; contentType: string } {
  const extension = extensionPropre(nom, mime);
  if (!EXTENSIONS_ACCEPTEES.includes(extension)) {
    throw new ErreurImport('selection', 'selection-type', "ce type de fichier n'est pas accepté (PDF, Word ou photo).", extension ? `extension .${extension}` : 'extension inconnue');
  }
  return { extension, contentType: MIME_PAR_EXTENSION[extension] };
}

/**
 * Photo HEIC / HEIF (le format par défaut des photos d'iPhone). Le site et ses routes (stockage, analyse, candidature) ne lisent QUE PDF, Word, JPEG, PNG
 * et WebP, et un navigateur ou un téléphone Android n'affiche pas un HEIC : une telle photo est donc convertie en JPEG AVANT tout envoi, jamais stockée telle quelle.
 */
export function estPhotoHeic(nom: string | null | undefined, mime: string | null | undefined): boolean {
  const extension = extensionPropre(nom, mime);
  return extension === 'heic' || extension === 'heif';
}

/** Nom d'un fichier HEIC une fois converti : « IMG_0001.HEIC » devient « IMG_0001.jpg » ; sans nom, « photo.jpg ». */
export function nomEnJpeg(nom: string | null | undefined): string {
  const base = String(nom ?? '').trim().replace(/\.(heic|heif)$/i, '');
  return `${base || 'photo'}.jpg`;
}

/** Formats acceptés EN ENVOI, identiques sur le site : PDF, Word, JPEG, PNG, WebP (le HEIC de l'iPhone est converti en JPEG avant). */
export const FORMATS_ENVOI_TEXTE = 'PDF, Word, JPEG, PNG ou WebP (les photos HEIC de l\'iPhone sont converties en JPEG)';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** UUID version 4 à partir de 16 octets aléatoires (fournis par l'appelant : expo-crypto sur le téléphone, une doublure dans les tests). */
export function uuidDepuisOctets(octets: ArrayLike<number>): string {
  const b = Array.from({ length: 16 }, (_, i) => (octets[i] ?? 0) & 255);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = b.map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/**
 * Clé de stockage : `<id du compte>/<uuid>.<extension>`. Le nom d'origine du fichier (accents, espaces, parenthèses, apostrophes…) n'y est JAMAIS : il reste
 * seulement dans la base (colonne title). Le dossier du compte est exigé par la règle d'envoi du stockage.
 */
export function cheminStockage(userId: string, uuid: string, extension: string): string {
  if (!UUID_RE.test(userId) || !UUID_RE.test(uuid) || !/^[a-z0-9]{1,5}$/.test(extension)) {
    throw new ErreurImport('envoi', 'envoi-chemin', "le nom de stockage n'a pas pu être préparé. Déconnectez-vous puis reconnectez-vous, et réessayez.");
  }
  return `${userId.toLowerCase()}/${uuid.toLowerCase()}.${extension}`;
}

/** Où en est un import : sert à reprendre à l'étape qui a échoué (sans renvoyer un fichier déjà envoyé, sans en créer un deuxième). */
export type EtatImport = { chemin: string | null; envoye: boolean };
export const nouvelEtatImport = (): EtatImport => ({ chemin: null, envoye: false });

/** Texte affiché à côté de l'indicateur pendant l'import, étape par étape. */
export const LIBELLE_ETAPE: Record<Exclude<EtapeImport, 'selection'>, string> = {
  liste: 'Vérification du profil…',
  lecture: 'Lecture du fichier…',
  envoi: 'Envoi du fichier…',
  enregistrement: 'Enregistrement dans votre profil…',
};
