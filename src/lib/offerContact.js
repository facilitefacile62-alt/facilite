/**
 * Helper unifié pour la détection automatique de numéro de téléphone / WhatsApp
 * et la génération des liens directs de contact pour toute offre d'emploi ou publication.
 */

/**
 * Nettoie une chaîne de numéro de téléphone pour obtenir le format international standard (chiffres uniquement).
 * Exemple : "+221 77 717 73 73" -> "221777177373"
 * "77 717 73 73" -> "221777177373" (auto-préfixe 221 pour le Sénégal si 9 chiffres commençant par 7x/33)
 */
export function normalizePhoneNumber(rawPhone) {
  if (!rawPhone || typeof rawPhone !== "string") return null;

  // Si c'est déjà une URL WhatsApp wa.me ou api.whatsapp.com
  const waMatch = rawPhone.match(/(?:wa\.me\/|phone=)(\+?\d+)/i);
  if (waMatch && waMatch[1]) {
    const digits = waMatch[1].replace(/\D/g, "");
    if (digits.length >= 8 && digits.length <= 15) return digits;
  }

  // Nettoyage général : supprimer les caractères non numériques
  let digits = rawPhone.replace(/\D/g, "");

  // Si commence par 00 (ex: 00221...), supprimer les deux premiers zéros
  if (digits.startsWith("00")) {
    digits = digits.slice(2);
  }

  // Cas spécifique Sénégal : 9 chiffres commençant par 70, 75, 76, 77, 78 ou 33 -> ajouter l'indicatif 221
  if (digits.length === 9 && /^(?:70|75|76|77|78|33)\d{7}$/.test(digits)) {
    digits = `221${digits}`;
  }

  // Cas spécifique Côte d'Ivoire : 10 chiffres commençant par 01, 05, 07 -> ajouter l'indicatif 225
  if (digits.length === 10 && /^(?:01|05|07)\d{8}$/.test(digits)) {
    digits = `225${digits}`;
  }

  // Vérifier la cohérence de taille (un numéro international fait entre 8 et 15 chiffres)
  if (digits.length >= 8 && digits.length <= 15) {
    return digits;
  }

  return null;
}

/**
 * Recherche et extrait un numéro de téléphone/WhatsApp depuis n'importe quel texte ou objet offre.
 */
/**
 * Recherche si l'offre propose explicitement une candidature par WhatsApp.
 * Ne se déclenche QUE si WhatsApp est explicitement mentionné comme canal de postulation
 * ou si un champ contact_whatsapp / lien wa.me est fourni.
 */
export function detectWhatsAppNumber(offer, extraText = "") {
  if (!offer && !extraText) return null;

  // 1. Vérification des champs WhatsApp explicites
  const explicitWaCandidates = [
    offer?.contact_whatsapp,
    offer?.whatsapp,
  ];

  for (const candidate of explicitWaCandidates) {
    if (candidate) {
      const normalized = normalizePhoneNumber(String(candidate));
      if (normalized) return normalized;
    }
  }

  // 2. Vérification dans external_link si c'est un lien WhatsApp explicite
  const urlCandidates = [offer?.external_link, offer?.externalLink, offer?.apply_url, offer?.url];
  for (const url of urlCandidates) {
    if (url && typeof url === "string") {
      if (url.includes("wa.me/") || url.includes("whatsapp.com/")) {
        const normalized = normalizePhoneNumber(url);
        if (normalized) return normalized;
      }
    }
  }

  // 3. Extraction dans le texte UNIQUEMENT si le texte mentionne explicitement de postuler par WhatsApp
  const textContent = [
    extraText,
    offer?.description,
    offer?.descFR,
    offer?.descEN,
    offer?.title,
    offer?.titleFR,
  ]
    .filter(Boolean)
    .join("\n");

  if (!textContent) return null;

  // Pattern strict : candidature / CV / postulation explicitement demandée par WhatsApp
  const explicitWaApplicationPattern = /(?:candidature|postuler|postulez|envoyez?(?:\s+vos|\s+votre)?\s+(?:cv|vid[ée]o|dossier)|d[ée]p[ôo]t)\s+(?:sur|via|par|au)\s*whatsapp\s*(?::|-|\sau|\sau\s*num[ée]ro)?\s*(\+?[0-9\s.-]{8,20})/i;
  const match = explicitWaApplicationPattern.exec(textContent);
  if (match && match[1]) {
    const normalized = normalizePhoneNumber(match[1]);
    if (normalized) return normalized;
  }

  // Pattern alternatif : mention "WhatsApp : +221..." spécifiquement étiquetée
  const labeledWaPattern = /\b(?:whatsapp|wa)\s*:\s*(\+?[0-9\s.-]{8,20})/i;
  const matchLabeled = labeledWaPattern.exec(textContent);
  if (matchLabeled && matchLabeled[1]) {
    const normalized = normalizePhoneNumber(matchLabeled[1]);
    if (normalized) return normalized;
  }

  return null;
}

/**
 * Génère le lien complet WhatsApp (wa.me) avec message personnalisé selon l'offre.
 */
export function buildWhatsAppLink(phoneNumber, offer = {}) {
  if (!phoneNumber) return null;
  const cleanPhone = normalizePhoneNumber(phoneNumber);
  if (!cleanPhone) return null;

  const company = offer?.company ? ` chez ${offer.company}` : "";
  const title = offer?.title || offer?.titleFR || "l'opportunité";
  
  const defaultMsg = `Bonjour${offer?.company ? ` ${offer.company}` : ""}, je vous contacte concernant l'offre "${title}"${company} publiée sur Facilité.`;
  
  return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(defaultMsg)}`;
}

/**
 * Extrait toutes les méthodes de contact disponibles pour une offre donnée :
 * - Email direct (mailto: / candidature Facilité)
 * - WhatsApp direct (wa.me - UNIQUEMENT si explicitement indiqué)
 * - Portail web externe (https://...)
 */
export function extractOfferContactMethods(offer = {}) {
  // 1. Détection WhatsApp (Strictement si explicitement demandé)
  const phone = detectWhatsAppNumber(offer);
  const waUrl = phone ? buildWhatsAppLink(phone, offer) : null;

  // 2. Détection Email
  let emailUrl = null;
  const emailCandidate = offer?.application_email || offer?.contact_email || offer?.recruiter_email || offer?.recruiterEmail;
  if (emailCandidate && typeof emailCandidate === "string" && emailCandidate.includes("@")) {
    const title = offer?.title || offer?.titleFR || "Offre d'emploi";
    emailUrl = `mailto:${emailCandidate.trim()}?subject=${encodeURIComponent(`Candidature - ${title}`)}`;
  } else if (typeof offer?.external_link === "string" && offer.external_link.startsWith("mailto:")) {
    emailUrl = offer.external_link;
  } else if (typeof offer?.externalLink === "string" && offer.externalLink.startsWith("mailto:")) {
    emailUrl = offer.externalLink;
  }

  // 3. Détection Lien Externe (Plateforme Web - non mailto, non whatsapp)
  let portalUrl = null;
  const ext = offer?.external_link || offer?.externalLink || offer?.apply_url || offer?.source_url || offer?.url;
  if (ext && typeof ext === "string" && ext.trim().length > 0 && !ext.startsWith("mailto:") && !ext.includes("wa.me") && !ext.includes("whatsapp")) {
    portalUrl = ext.trim();
  }

  const hasBoth = Boolean((emailUrl || portalUrl) && waUrl);

  return {
    phone,
    waUrl,
    emailUrl,
    portalUrl,
    hasBoth,
  };
}

/**
 * Analyse une offre et détermine l'action de candidature prioritaire et fidèle :
 * 1. Email recruteur ou lien mailto -> Postuler via Facilité (ou Postuler par E-mail)
 * 2. Lien externe officiel (site web, portail SIGOF, etc.) -> Postuler sur le site officiel
 * 3. WhatsApp UNIQUEMENT si l'offre le demande explicitement
 * 4. Candidature interne Facilité standard
 */
function resolveOfferActionBase(offer = {}, options = {}) {
  const { customLabel } = options;

  const extLink = offer?.external_link || offer?.externalLink || offer?.apply_url || offer?.source_url || offer?.url;
  const email = offer?.application_email || offer?.contact_email || offer?.recruiter_email || offer?.recruiterEmail;

  // 0. ADRESSE DE CANDIDATURE EXPLICITE (20260824120000_offre_adresse_candidature.sql)
  //
  // Ce que l'annonce désigne elle-même comme moyen de postuler l'emporte
  // sur toute déduction. Les branches 1 à 6 ci-dessous devinent la
  // destination à partir de mots-clés d'URL (vacancy|sigof|forms|jobs|
  // apply…) et d'un repli « pas d'email => tout lien externe est un
  // portail » : deux erreurs symétriques mesurées le 2026-08-24 —
  // https://recrutement.ucad.sn accompagné d'un simple email de contact
  // était ignoré au profit d'un mailto générique, et à l'inverse un
  // https://…/fiche-poste.pdf sans email devenait la destination du
  // bouton « Postuler ». Elles restent en place pour les offres publiées
  // AVANT l'Examinateur, qui n'ont pas ces champs.
  const applicationUrl = typeof offer?.application_url === "string" ? offer.application_url.trim() : "";
  const applicationEmail = typeof offer?.application_email === "string" ? offer.application_email.trim() : "";

  if (applicationUrl && !applicationUrl.startsWith("mailto:")) {
    if (applicationUrl.includes("wa.me") || applicationUrl.includes("whatsapp")) {
      return {
        type: "whatsapp",
        isWhatsApp: true,
        isEmail: false,
        url: applicationUrl,
        phoneNumber: normalizePhoneNumber(applicationUrl),
        label: customLabel || "Postuler sur WhatsApp",
        buttonColorClass: "bg-[#25D366] hover:bg-[#20bd5a] text-white",
        iconClass: "fa-brands fa-whatsapp",
      };
    }
    return {
      type: "external",
      isWhatsApp: false,
      isEmail: false,
      url: applicationUrl,
      phoneNumber: null,
      label: customLabel || "Postuler sur le site officiel",
      buttonColorClass: "bg-blue-600 hover:bg-blue-700 text-white",
      iconClass: "fa-solid fa-arrow-up-right-from-square",
    };
  }

  // Le lien de candidature prime sur l'e-mail quand les deux sont donnés :
  // un portail dédié est l'instruction la plus précise de l'annonce.
  if (applicationEmail && applicationEmail.includes("@")) {
    const titreOffre = offer?.title || offer?.titleFR || "Offre d'emploi";
    return {
      type: "email",
      isWhatsApp: false,
      isEmail: true,
      email: applicationEmail,
      mailtoUrl: `mailto:${applicationEmail}?subject=${encodeURIComponent(`Candidature - ${titreOffre}`)}`,
      url: null, // url null déclenche ApplyModal (candidature directe Facilité)
      phoneNumber: null,
      label: customLabel || "Postuler via Facilité",
      buttonColorClass: "bg-blue-600 hover:bg-blue-700 text-white",
      iconClass: "fa-solid fa-paper-plane",
    };
  }

  // 1. WhatsApp explicite dans l'URL
  if (typeof extLink === "string" && (extLink.includes("wa.me") || extLink.includes("whatsapp"))) {
    return {
      type: "whatsapp",
      isWhatsApp: true,
      isEmail: false,
      url: extLink.trim(),
      phoneNumber: normalizePhoneNumber(extLink),
      label: customLabel || "Postuler sur WhatsApp",
      buttonColorClass: "bg-[#25D366] hover:bg-[#20bd5a] text-white",
      iconClass: "fa-brands fa-whatsapp",
    };
  }

  // 2. Portail de candidature officiel dédié en ligne (ERA, SIGOF, MIRADOR, Forms, LinkedIn, etc.)
  const isDirectApplyPortal = typeof extLink === "string" && extLink.trim().length > 0 && !extLink.startsWith("mailto:") && (
    extLink.includes("vacancy") ||
    extLink.includes("sigof") ||
    extLink.includes("mirador") ||
    extLink.includes("forms") ||
    extLink.includes("jobs") ||
    extLink.includes("tzportal") ||
    extLink.includes("lnkd.in") ||
    extLink.includes("youthmedia") ||
    extLink.includes("opportunites") ||
    extLink.includes("apply") ||
    !email // S'il n'y a pas d'email fourni, tout lien externe renseigné sert de portail officiel
  );

  if (isDirectApplyPortal && typeof extLink === "string" && !extLink.startsWith("mailto:")) {
    const cleanExt = extLink.trim();
    return {
      type: "external",
      isWhatsApp: false,
      isEmail: false,
      url: cleanExt,
      phoneNumber: null,
      label: customLabel || "Postuler sur le site officiel",
      buttonColorClass: "bg-blue-600 hover:bg-blue-700 text-white",
      iconClass: "fa-solid fa-arrow-up-right-from-square",
    };
  }

  // 3. Email recruteur explicite (Dépôt de candidature direct avec CV Facilité)
  if (email && typeof email === "string" && email.includes("@")) {
    const title = offer?.title || offer?.titleFR || "Offre d'emploi";
    return {
      type: "email",
      isWhatsApp: false,
      isEmail: true,
      email: email.trim(),
      mailtoUrl: `mailto:${email.trim()}?subject=${encodeURIComponent(`Candidature - ${title}`)}`,
      url: null, // url null déclenche ApplyModal (candidature directe Facilité)
      phoneNumber: null,
      label: customLabel || "Postuler via Facilité",
      buttonColorClass: "bg-blue-600 hover:bg-blue-700 text-white",
      iconClass: "fa-solid fa-paper-plane",
    };
  }

  // 4. Lien externe standard restant
  if (extLink && typeof extLink === "string" && extLink.trim().length > 0 && !extLink.startsWith("mailto:")) {
    return {
      type: "external",
      isWhatsApp: false,
      isEmail: false,
      url: extLink.trim(),
      phoneNumber: null,
      label: customLabel || "Postuler sur le site officiel",
      buttonColorClass: "bg-blue-600 hover:bg-blue-700 text-white",
      iconClass: "fa-solid fa-arrow-up-right-from-square",
    };
  }

  // 5. WhatsApp UNIQUEMENT si l'annonce le demande explicitement
  const phone = detectWhatsAppNumber(offer);
  if (phone) {
    const waUrl = buildWhatsAppLink(phone, offer);
    return {
      type: "whatsapp",
      isWhatsApp: true,
      url: waUrl,
      phoneNumber: phone,
      label: customLabel || "Postuler sur WhatsApp",
      buttonColorClass: "bg-[#25D366] hover:bg-[#20bd5a] text-white",
      iconClass: "fa-brands fa-whatsapp",
    };
  }

  // 6. Candidature interne Facilité standard par défaut
  return {
    type: "internal",
    isWhatsApp: false,
    isEmail: false,
    url: null,
    phoneNumber: null,
    label: customLabel || "Postuler via Facilité",
    buttonColorClass: "bg-blue-600 hover:bg-blue-700 text-white",
    iconClass: "fa-solid fa-paper-plane",
  };
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// FORMULE GRATUITE DU RECRUTEUR (décision du 11/12/2026) : le recruteur Gratuit publie sans payer mais ne reçoit PAS les candidatures dans Facilité.
// Le serveur pose alors candidatures_dans_facilite = false sur l'offre ; le candidat n'a plus que le contact externe (e-mail, WhatsApp ou lien).
// Champ ABSENT (offre importée, ancienne lecture, serveur pas encore à jour) = comportement inchangé : seule la valeur false ferme les candidatures.
// ---------------------------------------------------------------------------------------------------------------------------------------------

/** Vrai si l'offre n'accepte AUCUNE candidature dans Facilité (recruteur en formule Gratuit). */
export function candidaturesFermeesDansFacilite(offer) {
  return offer?.candidatures_dans_facilite === false;
}

export const LIBELLE_CONTACT_NON_RENSEIGNE = "Contact non renseigné";
export const MESSAGE_RECRUTEUR_GRATUIT = "Ce recruteur reçoit les candidatures directement : écrivez-lui par le contact ci-dessous.";

// Les deux actions qui ouvraient le formulaire de Facilité (« internal » et « email », url nulle) deviennent un contact externe ; les autres (site officiel,
// WhatsApp) ne passaient déjà pas par Facilité et restent telles quelles.
function versContactExterneSeul(action, offer, options = {}) {
  if (action.type !== "internal" && action.type !== "email") return action;
  const { customLabel } = options;
  if (action.type === "email" && action.mailtoUrl) {
    return { ...action, url: action.mailtoUrl, label: customLabel || "Écrire par e-mail", iconClass: "fa-solid fa-envelope" };
  }
  const phone = detectWhatsAppNumber(offer);
  if (phone) {
    return {
      type: "whatsapp", isWhatsApp: true, isEmail: false, url: buildWhatsAppLink(phone, offer), phoneNumber: phone,
      label: customLabel || "Écrire sur WhatsApp", buttonColorClass: "bg-[#25D366] hover:bg-[#20bd5a] text-white", iconClass: "fa-brands fa-whatsapp",
    };
  }
  const courriel = [offer?.application_email, offer?.contact_email, offer?.recruiter_email, offer?.recruiterEmail].find((e) => typeof e === "string" && e.includes("@"));
  if (courriel) {
    const titre = offer?.title || offer?.titleFR || "Offre d'emploi";
    const mailto = "mailto:" + courriel.trim() + "?subject=" + encodeURIComponent("Candidature - " + titre);
    return {
      type: "email", isWhatsApp: false, isEmail: true, email: courriel.trim(), mailtoUrl: mailto, url: mailto, phoneNumber: null,
      label: customLabel || "Écrire par e-mail", buttonColorClass: "bg-blue-600 hover:bg-blue-700 text-white", iconClass: "fa-solid fa-envelope",
    };
  }
  return {
    type: "aucun", isWhatsApp: false, isEmail: false, url: null, phoneNumber: null, indisponible: true,
    label: LIBELLE_CONTACT_NON_RENSEIGNE, buttonColorClass: "bg-gray-300 text-gray-600", iconClass: "fa-solid fa-circle-info",
  };
}

/**
 * Que fait le bouton « Postuler » d'une offre ? (voir resolveOfferActionBase) — avec la règle de la formule Gratuit : si l'offre est fermée aux candidatures
 * dans Facilité, jamais de formulaire de Facilité : seulement le contact externe, ou « Contact non renseigné » (type « aucun », indisponible: true).
 */
export function resolveOfferAction(offer = {}, options = {}) {
  const action = resolveOfferActionBase(offer, options);
  return candidaturesFermeesDansFacilite(offer) ? versContactExterneSeul(action, offer, options) : action;
}
