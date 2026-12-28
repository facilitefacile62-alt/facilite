// Import d'un document depuis le profil : règles PURES (sans import React Native), testables seules.
//
// Pourquoi ce fichier (préparation de l'examen Apple, 28/12/2026) : l'écran « Envoi en cours… » de Profil > Documents pouvait tourner SANS FIN et
// sans aucun message : aucune étape n'avait de délai maximum, et une erreur de lecture, d'envoi ou de réseau n'était expliquée qu'avec le texte
// technique brut. Ici : un délai maximum par étape, des messages clairs en français (« Le document n'a pas pu être importé : … »), et une entrée de
// journal SANS donnée personnelle (ni nom de fichier, ni identifiant, ni adresse, ni chemin).

export type EtapeImport = 'selection' | 'lecture' | 'envoi' | 'enregistrement' | 'liste';

/**
 * Délai maximum de chaque étape, en millisecondes. La sélection du fichier n'en a pas (la personne choisit à son rythme) : seules les étapes
 * que fait l'application elle-même sont bornées. Total pire cas : 160 s (2 min 40) avant un message d'erreur.
 */
export const DELAIS_IMPORT_MS: Record<Exclude<EtapeImport, 'selection'>, number> = {
  liste: 20_000,
  lecture: 30_000,
  envoi: 90_000,
  enregistrement: 20_000,
};

/** Erreur d'import : l'étape où elle s'est produite, un code court sans donnée personnelle, et la raison lisible en français. */
export class ErreurImport extends Error {
  etape: EtapeImport;
  code: string;
  constructor(etape: EtapeImport, code: string, raison: string) {
    super(raison);
    this.name = 'ErreurImport';
    this.etape = etape;
    this.code = code;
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
  lecture: "la lecture du fichier a pris trop de temps. S'il est dans iCloud, ouvrez-le d'abord dans l'application Fichiers pour le télécharger sur le téléphone, puis réessayez.",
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
  if (MESSAGES_METIER.some((m) => m.test(brut))) return new ErreurImport(etape, `${etape}-regle`, brut.charAt(0).toLowerCase() + brut.slice(1));
  if (/network request failed|failed to fetch|fetch failed|internet|offline|timed? ?out|econn|enotfound|request aborted/i.test(brut)) {
    return new ErreurImport(etape, `${etape}-reseau`, 'pas de connexion internet (ou connexion trop faible). Vérifiez-la puis réessayez.');
  }
  if (/jwt|token|not authenticated|session|invalid claim|unauthorized|401/i.test(brut)) {
    return new ErreurImport(etape, `${etape}-session`, 'votre session a expiré. Déconnectez-vous puis reconnectez-vous, et réessayez.');
  }
  if (/row-level security|rls|not allowed|forbidden|permission|403|policy/i.test(brut)) {
    return new ErreurImport(etape, `${etape}-droits`, "l'envoi n'est pas autorisé pour ce compte. Déconnectez-vous puis reconnectez-vous ; si cela continue, écrivez-nous depuis la page Contact.");
  }
  if (/exceeded the maximum|payload too large|entity too large|413|too large/i.test(brut)) {
    return new ErreurImport(etape, `${etape}-taille`, 'le fichier est trop volumineux (10 Mo maximum).');
  }
  if (/mime|not supported|unsupported|invalid file|type de fichier/i.test(brut)) {
    return new ErreurImport(etape, `${etape}-type`, "ce type de fichier n'est pas accepté (PDF ou photo uniquement).");
  }
  if (/PickingInProgress|already.*(picking|presenting)|MissingViewController|view controller/i.test(brut)) {
    return new ErreurImport('selection', 'selection-occupee', "le choix du fichier n'a pas pu s'ouvrir. Fermez complètement l'application, rouvrez-la, et réessayez.");
  }
  if (/lecture du fichier|fichier vide|filereader|blob/i.test(brut)) {
    return new ErreurImport('lecture', 'lecture-erreur', "le fichier n'a pas pu être lu. Choisissez-le de nouveau (s'il est dans iCloud, ouvrez-le d'abord dans l'application Fichiers).");
  }
  return new ErreurImport(etape, `${etape}-inconnue`, 'une erreur inattendue est survenue. Réessayez.');
}

/** Message affiché à la personne : toujours « Le document n'a pas pu être importé : … », avec le code court pour nous le transmettre. */
export function messageImport(e: ErreurImport): string {
  return `Le document n'a pas pu être importé : ${e.message.replace(/\.?\s*$/, '')}.\n\n(Code : ${e.code})`;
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
