// Contenu de la page publique « Devenir recruteur » (/devenir-recruteur) : étapes, formules, questions.
//
// RÈGLE : n'écrire ici que ce que la plateforme fait réellement aujourd'hui. L'onglet « Tarification » de l'administration l'affirme :
// « Aucun système de facturation n'est encore branché sur la plateforme ». Aucune formule ne peut donc être payante, ni limitée en
// nombre d'offres, de CV consultés ou d'analyses, tant que la facturation et ses plafonds n'existent pas côté serveur : une page
// publique qui promettrait 10 offres par mois ou 50 consultations de CV annoncerait des limites que rien ne fait respecter.
//
// Pour ajouter une formule payante le jour où la facturation existera : ajouter un objet à FORMULES_RECRUTEUR avec `prixFcfa` (nombre,
// par mois) et `periode: "mois"`. `prixFcfa: null` s'affiche « Sur devis ». `recommandee: true` pose le bandeau « Recommandée ».
// Les prix et quotas sont une décision de l'utilisateur : ne jamais les déduire des pages d'autres sites.

export const ETAPES_RECRUTEUR = [
  {
    id: "compte",
    icone: "fa-user-plus",
    titre: "Créez votre compte",
    texte: "Une adresse e-mail suffit, ou continuez avec Google. Le compte est gratuit.",
  },
  {
    id: "accreditation",
    icone: "fa-building-shield",
    titre: "Faites accréditer votre entreprise",
    texte:
      "Indiquez le nom de l’entreprise, son numéro NINEA et son numéro RCCM, puis joignez une attestation officielle (PDF ou image). Notre équipe examine la demande.",
  },
  {
    id: "publier",
    icone: "fa-bullhorn",
    titre: "Publiez et recrutez",
    texte: "Une fois le badge « Recruteur vérifié » obtenu, publiez vos offres, recevez les candidatures et écrivez aux candidats.",
  },
];

export const FORMULES_RECRUTEUR = [
  {
    id: "decouverte",
    nom: "Découverte",
    accroche: "Pour commencer à recruter",
    prixFcfa: 0,
    periode: null,
    note: "Offert aux entreprises accréditées",
    recommandee: true,
    avantages: [
      "Badge « Recruteur vérifié » après examen de vos documents",
      "Publication de vos offres d’emploi sur Facilité",
      "Candidatures reçues dans votre espace, avec le CV du candidat",
      "Messagerie avec les candidats",
      "CVthèque : les profils qui ont accepté d’être visibles des recruteurs",
      "Page entreprise publique, partageable",
    ],
    action: { type: "inscription", libelle: "Commencer gratuitement", libelleConnecte: "Accéder à mon espace recruteur" },
  },
  {
    id: "grands-comptes",
    nom: "Grands comptes",
    accroche: "Plusieurs recruteurs ou gros volumes",
    prixFcfa: null,
    periode: null,
    note: "Nous construisons l’offre avec vous",
    recommandee: false,
    avantages: ["Un échange avec l’équipe Facilité pour comprendre votre besoin", "Une proposition adaptée à votre situation"],
    action: { type: "contact", libelle: "Nous contacter" },
  },
];

export const QUESTIONS_RECRUTEUR = [
  {
    question: "Qui peut devenir recruteur ?",
    reponse:
      "Toute entreprise ou organisation qui recrute et qui dispose d’un numéro NINEA, d’un numéro RCCM et d’une attestation officielle (registre de commerce, NINEA ou équivalent).",
  },
  {
    question: "Pourquoi faut-il faire accréditer mon entreprise ?",
    reponse:
      "Pour protéger les données de nos candidats : l’espace recruteur (offres, candidatures, CVthèque) n’est ouvert qu’aux entreprises dont les documents ont été examinés.",
  },
  {
    question: "Combien coûte l’espace recruteur ?",
    reponse: "Aucune facturation n’est active aujourd’hui : l’espace recruteur est offert aux entreprises accréditées.",
  },
  {
    question: "Que se passe-t-il après l’envoi de ma demande ?",
    reponse:
      "Votre demande est en cours de revue par notre équipe et vous êtes notifié dès qu’elle est validée. Si elle est refusée, le motif s’affiche dans votre espace et vous pouvez déposer une nouvelle demande.",
  },
];

/** Texte du prix d'une formule : « 0 FCFA », « 20 000 FCFA / mois » ou « Sur devis ». */
export function libellePrix(formule) {
  if (formule.prixFcfa === null || formule.prixFcfa === undefined) return "Sur devis";
  const montant = `${Number(formule.prixFcfa).toLocaleString("fr-FR")} FCFA`;
  return formule.periode ? `${montant} / ${formule.periode}` : montant;
}
