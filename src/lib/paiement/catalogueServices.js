// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
//  CATALOGUE DES SERVICES FSTORE : PRIX PROVISOIRES — LE SEUL FICHIER À MODIFIER POUR CHANGER UN PRIX OU UN DÉLAI.
//
//  • Les prix sont en FCFA (XOF), entiers. Ils sont lus ICI, côté serveur : le navigateur envoie seulement l'identifiant du service,
//    jamais un montant. Le montant enregistré dans la commande est celui de ce fichier au moment de la commande, puis il ne change plus.
//  • Les prix ci-dessous sont PROVISOIRES (à remplacer par les vrais prix du propriétaire). Rien n'est payable tant que
//    l'interrupteur PAIEMENT_FSTORE_ACTIF n'est pas ouvert dans Vercel.
//  • « delai » est le délai de livraison annoncé à la personne (texte libre). Tous ces services sont livrés à la main par un administrateur.
//  • Ajouter un service : une nouvelle ligne ci-dessous, avec un identifiant unique en minuscules (lettres, chiffres, tirets).
// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════

// FRAIS DE PAIEMENT, PAR MOYEN DE PAIEMENT. Valeurs de DÉPART : l'administrateur les change ensuite sans redéployer (table paiement_reglages_frais,
// page /admin/commandes-fstore) ; ce sont aussi les valeurs utilisées tant que la table n'existe pas.
//   mode « inclus »  : le client paie le prix du catalogue, les frais restent à notre charge ;
//   mode « ajoutes » : le client paie prix + frais et nous recevons le prix ENTIER. Le fournisseur prélevant son pourcentage sur le TOTAL encaissé,
//                      total = prix ÷ (1 − pourcentage), arrondi au franc supérieur (pour recevoir au moins le prix, jamais un franc de moins).
export const FRAIS_PAR_DEFAUT = Object.freeze({
  "orange-direct": Object.freeze({ mode: "inclus", pourcentage: 0 }),
  saspay: Object.freeze({ mode: "ajoutes", pourcentage: 5.25 }),
});
export const REGLE_FRAIS_NEUTRE = Object.freeze({ mode: "inclus", pourcentage: 0 });
export const POURCENTAGE_FRAIS_MAX = 20;

/** Règle valide : mode connu et pourcentage entre 0 et 20 avec au plus deux décimales. */
export function reglageFraisValide(regle) {
  if (!regle || (regle.mode !== "inclus" && regle.mode !== "ajoutes")) return false;
  const p = Number(regle.pourcentage);
  return Number.isFinite(p) && p >= 0 && p <= POURCENTAGE_FRAIS_MAX && Math.abs(p * 100 - Math.round(p * 100)) < 1e-9;
}

/** La règle de frais de ce moyen de paiement (réglages lus en base, sinon valeurs de départ, sinon « inclus »). Une règle invalide est ignorée. */
export function regleDeFrais(reglages, fournisseurId) {
  const lue = reglages?.[fournisseurId];
  if (reglageFraisValide(lue)) return { mode: lue.mode, pourcentage: Number(lue.pourcentage) };
  const depart = FRAIS_PAR_DEFAUT[fournisseurId];
  return depart ? { ...depart } : { ...REGLE_FRAIS_NEUTRE };
}

export const CATEGORIES = Object.freeze([
  { id: "cv", libelle: "CV" },
  { id: "lettres", libelle: "Lettres de motivation" },
  { id: "demandes", libelle: "Demandes" },
  { id: "traduction", libelle: "Traduction" },
]);

// champs : précisions que la personne peut ajouter (clé → longueur maximale). Tout le reste est ignoré.
const NOTE = { note: 400 };

export const CATALOGUE_SERVICES = Object.freeze([
  { id: "cv-canadien", categorie: "cv", libelle: "CV canadien", description: "Un CV au format canadien, rédigé et mis en page pour vous.", prixXof: 3000, delai: "sous 24 heures", champs: { poste: 100, ...NOTE } },
  { id: "cv-professionnel", categorie: "cv", libelle: "CV professionnel", description: "Un CV professionnel moderne, adapté au poste que vous visez.", prixXof: 2500, delai: "sous 24 heures", champs: { poste: 100, ...NOTE } },
  { id: "cv-classique", categorie: "cv", libelle: "CV classique", description: "Un CV classique, sobre et clair.", prixXof: 2000, delai: "sous 24 heures", champs: { poste: 100, ...NOTE } },
  { id: "lettre-motivation-emploi", categorie: "lettres", libelle: "Lettre de motivation (emploi)", description: "Une lettre de motivation pour répondre à une offre d'emploi.", prixXof: 1500, delai: "sous 24 heures", champs: { poste: 100, entreprise: 100, ...NOTE } },
  { id: "lettre-motivation-stage", categorie: "lettres", libelle: "Lettre de motivation (stage)", description: "Une lettre de motivation pour obtenir un stage.", prixXof: 1500, delai: "sous 24 heures", champs: { poste: 100, entreprise: 100, ...NOTE } },
  { id: "lettre-motivation-spontanee", categorie: "lettres", libelle: "Lettre de motivation (candidature spontanée)", description: "Une lettre pour vous présenter à une entreprise qui n'a pas publié d'offre.", prixXof: 1500, delai: "sous 24 heures", champs: { poste: 100, entreprise: 100, ...NOTE } },
  { id: "demande-offre-emploi", categorie: "demandes", libelle: "Demande d'offre d'emploi", description: "Une demande d'emploi écrite dans les règles.", prixXof: 1000, delai: "sous 24 heures", champs: { destinataire: 100, ...NOTE } },
  { id: "demande-manuscrite", categorie: "demandes", libelle: "Demande manuscrite", description: "Une demande rédigée à la main, prête à être remise.", prixXof: 1000, delai: "sous 48 heures", champs: { destinataire: 100, ...NOTE } },
  { id: "traduction-document", categorie: "traduction", libelle: "Traduction de document", description: "Traduction de tout type de document (jusqu'à 2 pages). Au-delà, contactez-nous.", prixXof: 5000, delai: "sous 48 heures", champs: { langues: 60, ...NOTE } },
]);

const IDENTIFIANT = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const PRIX_MIN_XOF = 100;
const PRIX_MAX_XOF = 500000;

/** Le service de cet identifiant, ou null (identifiant inconnu : jamais de prix par défaut). */
export function trouverService(id, catalogue = CATALOGUE_SERVICES) {
  if (typeof id !== "string" || !IDENTIFIANT.test(id)) return null;
  return catalogue.find((service) => service.id === id) ?? null;
}

/** Services regroupés par catégorie, dans l'ordre des catégories (catégories vides omises). */
export function servicesParCategorie(catalogue = CATALOGUE_SERVICES, categories = CATEGORIES) {
  return categories.map((categorie) => ({ ...categorie, services: catalogue.filter((s) => s.categorie === categorie.id) })).filter((c) => c.services.length > 0);
}

/**
 * Montants d'une commande, calculés côté serveur à partir du prix du catalogue et de la règle de frais du moyen de paiement.
 * Retourne { montantXof, fraisXof, totalXof, devise }. Frais inclus : total = prix. Frais ajoutés : voir FRAIS_PAR_DEFAUT.
 * Lève une erreur si le prix du catalogue ou la règle est invalide (jamais de commande à un montant douteux).
 */
export function calculerMontants(service, regle = REGLE_FRAIS_NEUTRE) {
  const prix = service?.prixXof;
  if (!Number.isInteger(prix) || prix < PRIX_MIN_XOF || prix > PRIX_MAX_XOF) throw new Error("Prix du catalogue invalide.");
  if (!reglageFraisValide(regle)) throw new Error("Règle de frais invalide.");
  let fraisXof = 0;
  if (regle.mode === "ajoutes" && Number(regle.pourcentage) > 0) {
    const centiemes = Math.round(Number(regle.pourcentage) * 100); // 5,25 % → 525 (calcul en entiers : pas d'arrondi flottant)
    fraisXof = Math.ceil((prix * 10000) / (10000 - centiemes)) - prix;
  }
  return { montantXof: prix, fraisXof, totalXof: prix + fraisXof, devise: "XOF" };
}

// Texte libre venant du navigateur : on garde les champs prévus pour ce service, en texte, sans caractères de contrôle ni caractères
// hors du plan de base (émoji), espaces réduits, longueur coupée. Tout le reste est ignoré. Résultat toujours < 2 000 octets (limite de la base).
const CONTROLE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B-\u200F\u2028-\u202E\u2066-\u2069\uFEFF]/g;
const HORS_PLAN_DE_BASE = /[\u{10000}-\u{10FFFF}]/gu;

export function nettoyerDetails(service, brut) {
  const resultat = {};
  if (!service || !brut || typeof brut !== "object" || Array.isArray(brut)) return resultat;
  for (const [cle, longueurMax] of Object.entries(service.champs ?? {})) {
    const valeur = brut[cle];
    if (typeof valeur !== "string") continue;
    const propre = valeur
      .replace(HORS_PLAN_DE_BASE, "")
      .replace(CONTROLE, "")
      .replace(/[<>]/g, "")
      .replace(/[ \t]+/g, " ")
      .replace(/\s*\n\s*/g, "\n")
      .trim()
      .slice(0, longueurMax)
      .trim();
    if (propre) resultat[cle] = propre;
  }
  return resultat;
}

/** Contrôle du catalogue lui-même (utilisé par les tests) : retourne la liste des défauts, vide si tout est en ordre. */
export function defautsDuCatalogue(catalogue = CATALOGUE_SERVICES, categories = CATEGORIES) {
  const defauts = [];
  const vus = new Set();
  const idsCategories = new Set(categories.map((c) => c.id));
  for (const service of catalogue) {
    if (!IDENTIFIANT.test(service.id ?? "")) defauts.push(`identifiant invalide : ${service.id}`);
    if (vus.has(service.id)) defauts.push(`identifiant en double : ${service.id}`);
    vus.add(service.id);
    if (!idsCategories.has(service.categorie)) defauts.push(`catégorie inconnue : ${service.id}`);
    if (!service.libelle || service.libelle.length < 2 || service.libelle.length > 120) defauts.push(`libellé invalide : ${service.id}`);
    if (!Number.isInteger(service.prixXof) || service.prixXof < PRIX_MIN_XOF || service.prixXof > PRIX_MAX_XOF) defauts.push(`prix invalide : ${service.id}`);
    if (!service.delai) defauts.push(`délai absent : ${service.id}`);
  }
  return defauts;
}
