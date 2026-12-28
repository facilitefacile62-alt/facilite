// Contenu de la page publique « Devenir recruteur » (/devenir-recruteur) : étapes, formules, questions.
//
// FORMULES ET PRIX : fixés par l'utilisateur le 07/12/2026, en FCFA PAR MOIS :
//   Gratuit 0 · Essentiel 15 000 · Pro 35 000 (« Recommandée »).
// Pour changer un prix, un nom ou une ligne : modifier ce fichier seulement (et FORMULES_DEMANDABLES ci-dessous).
//
// RÈGLE DU 11/12/2026 (décision de l'utilisateur) : PUBLIER est gratuit pour tous, avec le publieur ; un contact (e-mail, WhatsApp ou lien) est
// obligatoire dans l'offre : c'est par là que les candidats joignent un recruteur Gratuit. RECEVOIR les candidatures dans Facilité et utiliser les
// filtres (tri par score, offre, statut, score minimum, ville) n'existent QUE sur Essentiel et Pro. Les candidatures reçues avant la bascule restent visibles.
//
// VÉRITÉ DES LIGNES : la page n'affiche QUE ce que la plateforme fait réellement (candidatures, messagerie avec les candidats, matching IA :
// onglet « Matching » de l'espace recruteur). Aucune option « Bientôt ». La CVthèque n'est volontairement PAS listée dans les formules
// tant que la décision sur la Banque de données n'est pas prise. Le badge « Recruteur vérifié » n'est pas une option de formule : il est
// accordé à tout recruteur dont l'entreprise est accréditée (NINEA / RCCM), formule gratuite comprise (voir BADGE_VERIFIE).
//
// APPLICATION DES LIMITES : le nombre d'offres actives (1 / 5 / illimité) n'est PAS encore compté automatiquement par le serveur : la formule est
// activée à la main par l'administrateur (écran /admin/formules-recruteurs) et la limite est suivie à la main. Le comptage automatique et le
// paiement en ligne viendront plus tard.

export const ETAPES_RECRUTEUR = [
  {
    id: "compte",
    icone: "fa-user-plus",
    titre: "Créez votre compte",
    texte: "Une adresse e-mail suffit, ou continuez avec Google ou Apple. Le compte est gratuit.",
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
    texte:
      "Une fois le badge « Recruteur vérifié » obtenu, publiez vos offres gratuitement. Avec Essentiel ou Pro, vous recevez aussi les candidatures dans Facilité, vous les filtrez et vous écrivez aux candidats.",
  },
];

/** Formules demandables en ligne (la formule gratuite n'a rien à demander : on s'inscrit). Même liste que dans la base (recruiter_plans.plan). */
export const FORMULES_DEMANDABLES = ["essentiel", "pro"];

export const FORMULES_RECRUTEUR = [
  {
    id: "gratuit",
    nom: "Gratuit",
    accroche: "Pour publier vos offres",
    prixFcfa: 0,
    offres: "1 offre active",
    inclus: ["Publication avec le publieur", "Les candidats vous contactent par votre e-mail, WhatsApp ou lien"],
    nonInclus: ["Candidatures reçues dans Facilité", "Tri et filtres des candidatures"],
    recommandee: false,
  },
  {
    id: "essentiel",
    nom: "Essentiel",
    accroche: "Pour recruter régulièrement",
    prixFcfa: 15000,
    offres: "Jusqu’à 5 offres actives",
    inclus: ["Publication avec le publieur", "Candidatures reçues dans Facilité", "Tri et filtres : score, offre, statut, ville", "Messagerie avec les candidats", "Matching IA"],
    recommandee: false,
  },
  {
    id: "pro",
    nom: "Pro",
    accroche: "Pour recruter sans compter",
    prixFcfa: 35000,
    offres: "Offres illimitées",
    inclus: ["Publication avec le publieur", "Candidatures reçues dans Facilité", "Tri et filtres : score, offre, statut, ville", "Messagerie avec les candidats", "Matching IA"],
    recommandee: true,
  },
];

/** Le badge n'est pas une option payante : tout recruteur vérifié l'obtient. */
export const BADGE_VERIFIE = {
  titre: "Le badge « Recruteur vérifié » est pour tous",
  texte:
    "Il est accordé à tout recruteur dont l’entreprise est accréditée (numéros NINEA et RCCM, attestation officielle), formule gratuite comprise. Aucune formule ne s’achète pour l’obtenir.",
};

export const QUESTIONS_RECRUTEUR = [
  {
    question: "Qui peut devenir recruteur ?",
    reponse:
      "Toute entreprise ou organisation qui recrute et qui dispose d’un numéro NINEA, d’un numéro RCCM et d’une attestation officielle (registre de commerce, NINEA ou équivalent).",
  },
  {
    question: "Pourquoi faut-il faire accréditer mon entreprise ?",
    reponse:
      "Pour protéger les données de nos candidats : l’espace recruteur n’est ouvert qu’aux entreprises dont les documents ont été examinés. Cette accréditation est gratuite et donne le badge « Recruteur vérifié », quelle que soit la formule.",
  },
  {
    question: "Combien ça coûte, et comment payer ?",
    reponse:
      "Publier vos offres est gratuit. Recevoir les candidatures dans Facilité et les filtrer demande Essentiel (15 000 FCFA par mois) ou Pro (35 000 FCFA par mois). Le paiement en ligne n’est pas encore ouvert : cliquez sur « Choisir cette formule », l’équipe Facilité reçoit votre demande, vous répond pour convenir du règlement, puis active votre formule.",
  },
  {
    question: "Que comprend la formule Gratuit ?",
    reponse:
      "Vous publiez vos offres avec le publieur, sans rien payer. Un contact est obligatoire dans l’offre (e-mail, WhatsApp ou lien) : les candidats vous écrivent directement par là. Les candidatures ne sont pas reçues dans votre espace Facilité et le tri et les filtres des candidatures ne sont pas disponibles : ils s’ouvrent avec Essentiel ou Pro.",
  },
  {
    question: "Que se passe-t-il quand je choisis une formule ?",
    reponse:
      "Votre demande est transmise à l’équipe Facilité. Vous êtes prévenu dans l’application dès que la formule est activée. Tant qu’elle n’est pas activée, vous gardez la formule Gratuit : rien n’est facturé sans votre accord.",
  },
  {
    question: "Que se passe-t-il après l’envoi de ma demande d’accréditation ?",
    reponse:
      "Votre demande est en cours de revue par notre équipe et vous êtes notifié dès qu’elle est validée. Si elle est refusée, le motif s’affiche dans votre espace et vous pouvez déposer une nouvelle demande.",
  },
];

/** Texte du prix d'une formule : « 0 FCFA » ou « 15 000 FCFA ». */
export function libellePrix(formule) {
  return `${Number(formule.prixFcfa).toLocaleString("fr-FR")} FCFA`;
}
