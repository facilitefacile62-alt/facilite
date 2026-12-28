// Documents : règles PURES (sans import React Native) pour toutes les opérations AUTRES que l'import — afficher la liste, ouvrir, télécharger, supprimer,
// joindre un fichier à une candidature ou à un e-mail. Testables seules.
//
// Pourquoi (audit du 28/12/2026) : ces opérations n'avaient aucun délai maximum. Une liste qui ne répond pas laissait un cercle de chargement sans fin ;
// « Ouvrir » ne faisait rien pendant plusieurs secondes puis rien du tout si le réseau coupait ; l'envoi d'une candidature pouvait tourner sans fin ; les
// erreurs étaient affichées avec le texte technique brut (ou pas du tout). Ici : un délai par opération, une phrase claire en français, et la vraie
// cause courte (sans donnée personnelle) avec un code, pour qu'une capture d'écran suffise à diagnostiquer.
import { ErreurImport, nettoyerTexte } from './importDocumentLogique';

export type OperationDocument = 'liste' | 'ouverture' | 'telechargement' | 'suppression' | 'candidature' | 'piece-jointe' | 'analyse';

/** Délai maximum de chaque opération, en millisecondes. */
export const DELAIS_OPERATION_MS: Record<OperationDocument, number> = {
  liste: 20_000,
  ouverture: 20_000,
  telechargement: 20_000,
  suppression: 20_000,
  candidature: 120_000,
  'piece-jointe': 45_000,
  analyse: 90_000,
};

const DEBUT: Record<OperationDocument, string> = {
  liste: "La liste de vos documents n'a pas pu être chargée",
  ouverture: "Le document n'a pas pu être ouvert",
  telechargement: "Le document n'a pas pu être téléchargé",
  suppression: "Le document n'a pas pu être supprimé",
  candidature: "La candidature n'a pas pu être envoyée",
  'piece-jointe': "Le fichier n'a pas pu être joint",
  analyse: "Le document n'a pas pu être analysé",
};

const RAISON_DELAI: Record<OperationDocument, string> = {
  liste: "la liste n'a pas répondu à temps. Vérifiez votre connexion internet puis touchez Réessayer.",
  ouverture: "le document n'a pas répondu à temps. Vérifiez votre connexion internet puis réessayez.",
  telechargement: "le document n'a pas répondu à temps. Vérifiez votre connexion internet puis réessayez.",
  suppression: "la suppression n'a pas répondu à temps. Regardez dans Profil > Documents si le document est encore là, puis réessayez.",
  candidature: "l'envoi a pris trop de temps. Vérifiez votre connexion internet, regardez si votre candidature n'est pas déjà partie (onglet Messages), puis réessayez.",
  analyse: "l'analyse a pris trop de temps. Vérifiez votre connexion internet puis réessayez, ou remplissez vos informations à la main. Si le fichier est dans iCloud et pas encore téléchargé, ouvrez-le d'abord dans l'application Fichiers.",
  'piece-jointe': "le fichier n'a pas pu être lu à temps. S'il est dans iCloud et pas encore téléchargé, ouvrez-le d'abord dans l'application Fichiers (il se télécharge), puis réessayez.",
};

/** Phrase finale lue par la personne : « Le document n'a pas pu être ouvert : … » puis le code et la cause courte. */
export function composerMessage(operation: OperationDocument, code: string, raison: string, detail = ''): string {
  const cause = detail ? ` · cause : ${detail}` : '';
  return `${DEBUT[operation]} : ${raison.replace(/\.?\s*$/, '')}.\n\n(Code : ${code}${cause})`;
}

/** Erreur d'une opération sur les documents. `message` est DÉJÀ la phrase finale : tout écran qui affiche `e.message` montre le texte complet. */
export class ErreurDocument extends Error {
  operation: OperationDocument;
  code: string;
  /** La raison seule, sans le début de phrase ni le code. */
  raison: string;
  /** Cause technique courte (80 caractères), nettoyée de toute donnée personnelle. */
  detail: string;
  constructor(operation: OperationDocument, code: string, raison: string, detail = '') {
    super(composerMessage(operation, code, raison, detail));
    this.name = 'ErreurDocument';
    this.operation = operation;
    this.code = code;
    this.raison = raison;
    this.detail = detail;
  }
}

/** Transforme n'importe quelle erreur en ErreurDocument avec une raison claire. */
export function classerErreurDocument(e: unknown, operation: OperationDocument): ErreurDocument {
  if (e instanceof ErreurDocument) return e;
  // Erreur du sélecteur de fichiers (déjà rédigée en français, avec son code) : on la reprend telle quelle.
  if (e instanceof ErreurImport) return new ErreurDocument(operation, e.code, e.message, e.detail);
  const brut = e instanceof Error ? e.message : typeof e === 'string' ? e : '';
  const detail = nettoyerTexte(brut).slice(0, 80);
  const faire = (suffixe: string, raison: string) => new ErreurDocument(operation, `${operation}-${suffixe}`, raison, detail);
  if (/network request failed|failed to fetch|fetch failed|internet|offline|timed? ?out|econn|enotfound|request aborted|network error/i.test(brut)) {
    return faire('reseau', 'pas de connexion internet (ou connexion trop faible). Vérifiez-la puis réessayez.');
  }
  if (/jwt|not authenticated|session|invalid claim|unauthorized|\b401\b/i.test(brut)) {
    return faire('session', 'votre session a expiré. Déconnectez-vous puis reconnectez-vous, et réessayez.');
  }
  if (/object not found|not found|no such|does not exist|\b404\b|introuvable/i.test(brut)) {
    return faire('introuvable', "le fichier n'existe plus sur nos serveurs. Supprimez ce document puis ajoutez-le de nouveau.");
  }
  if (/row-level security|rls|not allowed|forbidden|permission|\b403\b|policy|not authorized/i.test(brut)) {
    return faire('droits', "ce compte n'est pas autorisé à faire cela. Déconnectez-vous puis reconnectez-vous ; si cela continue, écrivez-nous depuis la page Contact.");
  }
  if (/exceeded the maximum|payload too large|entity too large|\b413\b|too large|trop lourd/i.test(brut)) {
    return faire('taille', 'le fichier est trop volumineux (10 Mo maximum).');
  }
  if (/\b5\d\d\b|internal server error|bad gateway|service unavailable|gateway time/i.test(brut)) {
    return faire('serveur', 'le service ne répond pas pour le moment. Réessayez dans quelques minutes.');
  }
  if (/lecture du fichier|filereader|blob|unsupported formdatapart/i.test(brut)) {
    return faire('lecture', "le fichier n'a pas pu être lu. Choisissez-le de nouveau (s'il est dans iCloud, ouvrez-le d'abord dans l'application Fichiers).");
  }
  return faire('inconnue', 'une erreur inattendue est survenue. Réessayez.');
}

/**
 * Lance un travail annulable avec un délai maximum : à l'échéance, le signal est ANNULÉ (la lecture ou la requête s'arrête) et l'erreur « délai » est
 * renvoyée. Toute autre erreur est classée. Le résultat tardif d'un travail non annulable est simplement ignoré.
 */
export function avecAnnulation<T>(ms: number, operation: OperationDocument, travail: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controleur = new AbortController();
  return new Promise<T>((resolve, reject) => {
    const delai = () => new ErreurDocument(operation, `${operation}-delai`, RAISON_DELAI[operation]);
    const minuteur = setTimeout(() => {
      controleur.abort();
      reject(delai());
    }, ms);
    let promesse: Promise<T>;
    try {
      promesse = travail(controleur.signal);
    } catch (e) {
      clearTimeout(minuteur);
      reject(classerErreurDocument(e, operation));
      return;
    }
    promesse.then(
      (valeur) => {
        clearTimeout(minuteur);
        resolve(valeur);
      },
      (e) => {
        clearTimeout(minuteur);
        reject(controleur.signal.aborted ? delai() : classerErreurDocument(e, operation));
      }
    );
  });
}

/** Version simple, pour une promesse déjà lancée (non annulable). */
export function avecDelaiDocument<T>(promesse: Promise<T>, ms: number, operation: OperationDocument): Promise<T> {
  return avecAnnulation(ms, operation, () => promesse);
}

/** Réponse d'erreur de la route du site (« success: false », « error » texte ou objet) : le message du serveur est déjà rédigé en français, on le garde. */
export function erreurServeurCandidature(statut: number, corps: unknown): ErreurDocument {
  const err = (corps as { error?: unknown } | null)?.error;
  const message =
    typeof err === 'object' && err !== null
      ? (err as { message?: unknown }).message
      : err;
  const raison = typeof message === 'string' && message.trim() ? message.trim() : "Une erreur est survenue lors de l'envoi.";
  return new ErreurDocument('candidature', 'candidature-serveur', raison, `HTTP ${Number.isFinite(statut) ? statut : 0}`);
}
