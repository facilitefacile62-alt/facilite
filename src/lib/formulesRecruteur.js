// Contenu de la page publique « Devenir recruteur » (/devenir-recruteur) : étapes, formules, tableau comparatif, questions.
//
// FORMULES ET PRIX : fixés par l'utilisateur le 07/12/2026 d'après la grille qu'il a montrée (Découverte / Gold / Premium / Business) :
// essai gratuit, 30 000 FCFA, 50 000 FCFA, sur devis. Ce sont des prix PAR ANNONCE (nombre d'annonces et durée de publication ci-dessous),
// pas un abonnement mensuel. Pour changer un prix, un nom ou une ligne : modifier ce fichier seulement.
//
// VÉRITÉ DES LIGNES : aucun système de facturation n'est branché (onglet « Tarification » de l'administration) et rien dans le code ne limite
// le nombre d'annonces, ne mesure une durée de formule ni ne réserve la CVthèque à une formule. Chaque ligne du comparatif porte donc
// `disponible` : true quand la plateforme fait réellement la chose aujourd'hui (candidatures, CVthèque, alerte e-mail, logo), false quand
// elle ne la fait pas encore — la page affiche alors la pastille « Bientôt » au lieu de la promettre. Passer `disponible` à true seulement
// une fois la fonction livrée. Les lignes « conditions » (nombre d'annonces, durée) sont des termes de la formule, pas des fonctions.
// Le paiement en ligne n'est pas ouvert : les boutons des formules payantes mènent à la page Contact.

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
    accroche: "Pour essayer Facilité",
    prixFcfa: 0,
    prixTexte: "Essai gratuit",
    uniteTexte: "1 annonce · 7 jours",
    recommandee: false,
    action: { type: "inscription", libelle: "Commencer l’essai gratuit", libelleConnecte: "Accéder à mon espace recruteur" },
  },
  {
    id: "gold",
    nom: "Gold",
    accroche: "Pour une annonce de 30 jours",
    prixFcfa: 30000,
    uniteTexte: "par annonce · 30 jours",
    recommandee: false,
    action: { type: "contact", libelle: "Choisir cette offre" },
  },
  {
    id: "premium",
    nom: "Premium",
    accroche: "Toutes les options",
    prixFcfa: 50000,
    uniteTexte: "par annonce · 30 jours",
    recommandee: true,
    action: { type: "contact", libelle: "Choisir cette offre" },
  },
  {
    id: "business",
    nom: "Business",
    accroche: "Pour recruter en volume",
    prixFcfa: null,
    uniteTexte: "selon votre besoin",
    recommandee: false,
    action: { type: "contact", libelle: "Nous contacter" },
  },
];

// Tableau comparatif. `valeurs[idFormule]` : false = non inclus (ligne barrée), true = inclus, texte = inclus avec une précision.
// `disponible` : voir l'en-tête (false → pastille « Bientôt » sur les formules qui l'incluent).
export const LIGNES_FORMULES = [
  { id: "annonces", libelle: "Nombre d’annonces", disponible: true, valeurSeule: true, valeurs: { decouverte: "1 annonce", gold: "1 annonce", premium: "1 annonce", business: "Illimité" } },
  { id: "duree", libelle: "Durée de publication", disponible: true, valeurs: { decouverte: "7 jours", gold: "30 jours", premium: "30 jours", business: "30 jours" } },
  { id: "vedette", libelle: "Annonce en vedette", disponible: false, valeurs: { decouverte: false, gold: true, premium: "Tête de liste + vedette", business: "Tête de liste + vedette" } },
  { id: "remontee", libelle: "Remontée de l’annonce", disponible: false, valeurs: { decouverte: false, gold: "toutes les 48 h", premium: "toutes les 24 h", business: "toutes les 24 h" } },
  { id: "candidatures", libelle: "Gestion des candidatures", disponible: true, valeurs: { decouverte: false, gold: true, premium: true, business: true } },
  { id: "cvtheque", libelle: "Accès à la CVthèque", disponible: true, valeurs: { decouverte: false, gold: false, premium: true, business: true } },
  { id: "alerte", libelle: "Alerte par e-mail des candidatures reçues", disponible: true, valeurs: { decouverte: false, gold: true, premium: true, business: true } },
  { id: "logo", libelle: "Logo de l’entreprise", disponible: true, valeurs: { decouverte: false, gold: true, premium: true, business: true } },
  { id: "prioritaire", libelle: "Validation prioritaire", disponible: false, valeurs: { decouverte: false, gold: true, premium: true, business: true } },
  { id: "linkedin", libelle: "Promotion sur LinkedIn", disponible: false, valeurs: { decouverte: false, gold: false, premium: true, business: true } },
  { id: "accompagnement", libelle: "Accompagnement dédié", disponible: false, valeurs: { decouverte: false, gold: false, premium: true, business: true } },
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
    question: "Combien ça coûte, et comment payer ?",
    reponse:
      "L’essai Découverte est gratuit (1 annonce pendant 7 jours). Une annonce Gold coûte 30 000 FCFA et une annonce Premium 50 000 FCFA, pour 30 jours ; Business se fait sur devis. Le paiement en ligne n’est pas encore ouvert : pour choisir une formule payante, contactez l’équipe Facilité.",
  },
  {
    question: "Que signifie « Bientôt » ?",
    reponse:
      "Ces options font partie de la formule mais ne sont pas encore disponibles sur la plateforme. Nous les affichons pour que vous sachiez ce qui est prévu, sans vous les promettre comme déjà actives.",
  },
  {
    question: "Que se passe-t-il après l’envoi de ma demande d’accréditation ?",
    reponse:
      "Votre demande est en cours de revue par notre équipe et vous êtes notifié dès qu’elle est validée. Si elle est refusée, le motif s’affiche dans votre espace et vous pouvez déposer une nouvelle demande.",
  },
];

/** Texte du prix d'une formule : « Essai gratuit », « 30 000 FCFA » ou « Sur devis ». */
export function libellePrix(formule) {
  if (formule.prixTexte) return formule.prixTexte;
  if (formule.prixFcfa === null || formule.prixFcfa === undefined) return "Sur devis";
  return `${Number(formule.prixFcfa).toLocaleString("fr-FR")} FCFA`;
}
