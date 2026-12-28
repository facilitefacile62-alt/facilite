// Publier gratuitement exige un moyen de contact (décision du 11/12/2026) : un recruteur en formule Gratuit ne reçoit pas les candidatures dans Facilité,
// c'est donc par ce contact (e-mail, WhatsApp ou lien) que les candidats le joignent. Sans lui, l'offre serait sans issue pour le candidat.
// Logique pure : même test pour les deux chemins d'enregistrement de l'espace recruteur (nouvelle offre, republication).

export const MESSAGE_CONTACT_OBLIGATOIRE =
  "Pour publier avec la formule Gratuit, indiquez un contact : e-mail, WhatsApp ou lien de candidature. C’est par là que les candidats vous joindront.";

const texte = (v) => (typeof v === "string" ? v.trim() : "");

/** Vrai si l'offre porte au moins un moyen de contact exploitable. */
export function contactSuffisant({ email, applicationEmail, applicationUrl, externalLink, phoneDigits } = {}) {
  const courriel = [email, applicationEmail].some((e) => texte(e).includes("@"));
  const lien = [applicationUrl, externalLink].some((l) => texte(l).length > 0 && !texte(l).startsWith("mailto:"));
  const whatsapp = texte(phoneDigits).replace(/\D/g, "").length >= 8;
  return courriel || lien || whatsapp;
}
