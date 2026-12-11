// GEL DE LA BANQUE DE CV (11/12/2026).
//
// Les 773 CV de la banque ont été importés sans que les personnes concernées aient donné leur accord. Tant qu'une campagne
// de consentement n'a pas eu lieu et que la liste des profils consentants n'existe pas, la banque est FIGÉE :
//   - plus aucun import (ni CV seul, ni lot) ;
//   - plus aucun envoi de texte de CV à un service d'IA (catégorisation, OCR, embedding, diagnostic) ;
//   - plus aucune recherche qui s'appuie sur ces CV.
// Rien n'est supprimé : les 773 lignes et leurs fichiers restent tels quels, consultables par l'administrateur.
//
// Ce gel est une constante de code, volontairement SANS interrupteur en base : l'interrupteur « Banque de CV — Analyse IA »
// (feat_banque_cv_ia) ne couvre que les crédits IA ; il pourrait être rouvert pour une raison de crédits sans que
// le consentement soit réglé. Pour dégeler : une décision écrite de l'utilisateur, puis un commit qui passe cette
// constante à false.
export const BANQUE_CV_GELEE = true;

export const MESSAGE_BANQUE_CV_GELEE =
  "La banque de CV est gelée : aucun import et aucun envoi à l'IA tant que les personnes concernées n'ont pas donné leur accord (campagne de consentement à faire). Les CV déjà présents sont conservés, rien n'est supprimé.";

/** Lève une erreur si la banque est gelée — à appeler en tête de toute fonction qui enverrait un texte de CV à un service externe. */
export function refuserSiBanqueGelee() {
  if (BANQUE_CV_GELEE) {
    const e = new Error(MESSAGE_BANQUE_CV_GELEE);
    e.code = "banque_cv_gelee";
    throw e;
  }
}
