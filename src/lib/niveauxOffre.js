// Niveaux d'études demandés par une OFFRE (plusieurs cases + précision libre). Liste unique du site et du serveur : la contrainte SQL de la migration
// 20261229120000 et la copie de l'application (mobile/src/lib/niveauxOffre.ts) doivent porter les mêmes codes ; des tests le vérifient.
//
// `ancien` / `code` : valeurs écrites dans les colonnes d'origine (min_education_level, min_education_level_code) quand le recruteur coche des cases,
// pour que ce qui les lit déjà (avertissement avant candidature, score, assistant) continue de fonctionner.
export const NIVEAUX_OFFRE = [
  { valeur: "AUCUN", libelle: "Aucun niveau requis", ancien: "Aucun", code: "AUCUN" },
  { valeur: "CEP", libelle: "CEP", ancien: "CFEE", code: "CFEE" },
  { valeur: "BFEM", libelle: "BFEM", ancien: "BFEM", code: "BFEM" },
  { valeur: "BAC", libelle: "Bac", ancien: "BAC", code: "BAC" },
  { valeur: "BAC2", libelle: "Bac+2 (BTS, DUT, DTS)", ancien: "BAC+2", code: "L2" },
  { valeur: "BAC3", libelle: "Bac+3 (Licence)", ancien: "Licence", code: "LICENCE" },
  { valeur: "BAC4", libelle: "Bac+4", ancien: "BAC+4", code: "M1" },
  { valeur: "BAC5", libelle: "Bac+5 (Master, Ingénieur)", ancien: "Master", code: "MASTER" },
  { valeur: "DOCTORAT", libelle: "Doctorat", ancien: "Doctorat", code: "DOCTORAT" },
  { valeur: "PRO", libelle: "Formation professionnelle (CAP, BEP, certificats)", ancien: "CAP", code: "CAP" },
  { valeur: "AUTRE", libelle: "Autre (précision libre)", ancien: null, code: null },
];

export const LONGUEUR_PRECISION = 300;

const VALEURS = NIVEAUX_OFFRE.map((n) => n.valeur);
// Du moins exigeant au plus exigeant : le plancher d'une offre est le premier niveau coché dans cet ordre.
const PLANCHER = ["AUCUN", "CEP", "PRO", "BFEM", "BAC", "BAC2", "BAC3", "BAC4", "BAC5", "DOCTORAT"];

// Code du référentiel niveaux_etudes (anciennes offres) -> valeur de cette liste.
const DEPUIS_REFERENTIEL = {
  AUCUN: "AUCUN", CI: "CEP", CP: "CEP", CE1: "CEP", CE2: "CEP", CM1: "CEP", CM2: "CEP", CFEE: "CEP", BFEM: "BFEM", BAC: "BAC", BT: "BAC",
  L2: "BAC2", BTS: "BAC2", DUT: "BAC2", LICENCE: "BAC3", M1: "BAC4", MAITRISE: "BAC4", MASTER: "BAC5", DOCTORAT: "DOCTORAT", CAP: "PRO", BEP: "PRO",
};

const liste = (v) => (Array.isArray(v) ? v : []);
const niveau = (valeur) => NIVEAUX_OFFRE.find((n) => n.valeur === valeur);

export function nettoyerPrecision(texte) {
  return String(texte ?? "").replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim();
}

/** Coche ou décoche une case. « Aucun niveau requis » et les diplômes s'excluent ; « Autre » se combine avec tout. */
export function basculerNiveau(coches, valeur) {
  const actuels = liste(coches);
  if (actuels.includes(valeur)) return actuels.filter((v) => v !== valeur);
  if (valeur === "AUTRE") return [...actuels, valeur];
  const autres = valeur === "AUCUN" ? actuels.filter((v) => v === "AUTRE") : actuels.filter((v) => v !== "AUCUN");
  return [...autres, valeur].sort((a, b) => VALEURS.indexOf(a) - VALEURS.indexOf(b));
}

/** Message d'erreur en français, ou null. Les valeurs inconnues et les textes trop longs sont refusés (la base les refuse aussi). */
export function erreurNiveaux(coches, precision) {
  const actuels = liste(coches);
  if (actuels.some((v) => !VALEURS.includes(v))) return "Niveau d'études inconnu.";
  const texte = nettoyerPrecision(precision);
  if (actuels.includes("AUTRE") && !texte) return "Précisez le niveau demandé dans le champ « Autre ».";
  if (actuels.includes("AUTRE") && texte.length > LONGUEUR_PRECISION) return `La précision dépasse ${LONGUEUR_PRECISION} caractères.`;
  return null;
}

/**
 * Champs à ajouter à l'enregistrement d'une offre, à étaler APRÈS les autres champs.
 * Rien de coché et rien avant : objet vide, l'ancien niveau reste tel quel (anciennes offres).
 */
export function champsNiveaux(saisie, offreAvant = null) {
  const coches = [...new Set(liste(saisie?.education_levels).filter((v) => VALEURS.includes(v)))];
  if (coches.length === 0) {
    if (liste(offreAvant?.education_levels).length === 0) return {};
    return { education_levels: [], education_other: null, min_education_level: "Aucun", min_education_level_code: null };
  }
  const bas = niveau(PLANCHER.find((v) => coches.includes(v)));
  return {
    education_levels: coches,
    education_other: coches.includes("AUTRE") ? nettoyerPrecision(saisie.education_other).slice(0, LONGUEUR_PRECISION) || null : null,
    min_education_level: bas ? bas.ancien : "Aucun",
    min_education_level_code: bas ? bas.code : null,
  };
}

/** Texte affiché pour une offre : les cases puis la précision ; sinon l'ancien niveau comme avant ; sinon "". */
export function texteNiveaux(offre) {
  const coches = liste(offre?.education_levels);
  if (coches.length > 0) {
    const libelles = coches.filter((v) => v !== "AUTRE").map((v) => niveau(v)?.libelle).filter(Boolean).join(" · ");
    const precision = coches.includes("AUTRE") ? nettoyerPrecision(offre.education_other) : "";
    return [libelles, precision].filter(Boolean).join(" — ");
  }
  const ancien = offre?.min_education_level;
  return ancien && ancien !== "Aucun" ? ancien : "";
}

/** Filtre candidat. Une offre sans niveau reconnu (ou « Autre » seul, ou « Aucun niveau requis ») n'est jamais écartée. */
export function correspondAuFiltre(offre, choisi) {
  if (!choisi) return true;
  let niveaux = liste(offre?.education_levels).filter((v) => v !== "AUTRE");
  if (liste(offre?.education_levels).length === 0) {
    const ancien = DEPUIS_REFERENTIEL[offre?.min_education_level_code];
    niveaux = ancien ? [ancien] : [];
  }
  return niveaux.length === 0 || niveaux.includes("AUCUN") || niveaux.includes(choisi);
}
