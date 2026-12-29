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

/** Texte du menu fermé : « Bac, Bac+2 », puis « 3 niveaux choisis » au-delà de deux. Vide si rien n'est coché. */
export function resumeNiveaux(coches) {
  const choisis = NIVEAUX_OFFRE.filter((n) => liste(coches).includes(n.valeur));
  if (choisis.length > 2) return `${choisis.length} niveaux choisis`;
  return choisis.map((n) => n.libelle.replace(/ \(.*\)$/, "")).join(", ");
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

// Anciennes offres : lecture du texte libre au moment du filtre, sans rien écrire en base. Le plus spécifique d'abord : chaque motif reconnu est retiré
// du texte pour ne pas être compté deux fois (« brevet de technicien supérieur » n'est ni un brevet ni un brevet de technicien).
const MOTIFS = [
  [/bac ?\+ ?8|doctorat|\bph\.? ?d\b|medecine/g, "DOCTORAT"],
  [/bac ?\+ ?4|master ?1|\bm1\b|^maitrise$/g, "BAC4"],
  [/bac ?\+ ?5|master ?2|\bm2\b|\bmaster\b|ingenieur/g, "BAC5"],
  [/brevet de technicien superieur|\bbts\b|\bdut\b|\bdts\b|\bdeug\b|bac ?\+ ?2|licence ?2|\bl2\b/g, "BAC2"],
  [/bac ?\+ ?3|\blicence\b(?! ?[12])|\bbachelor\b|\bl3\b/g, "BAC3"],
  [/brevet de technicien|\bbt\b/g, "BAC"],
  [/\bbac(calaureat)?\b(?! ?\+)/g, "BAC"],
  [/\bbfem\b|\bbepc\b|\bbrevet\b/g, "BFEM"],
  [/formation professionnelle|\bcap\b|\bbep\b/g, "PRO"],
  [/\bcfee\b|\bcm2\b|\bcep\b|primaire/g, "CEP"],
];
// Tout ce qui nuance, élargit ou détourne le niveau : l'offre reste alors visible dans tous les filtres.
const NUANCES = /\b(ou|a|et|entre|minimum|mini|min|maximum|plus|moins|partir|equivalent|souhaite|apprecie|ideal|idealement|preferable|tous|toutes|aucun|sans|selon|permis|langue)\b|\/ ?\d|\+ ?$|>/;

function lireTexte(texte) {
  const brut = String(texte ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  // Formulation exacte de nombreuses offres (décision du 29/12/2026) : formation professionnelle.
  if (/^professionnel ?\/ ?technique$/.test(brut)) return { niveau: "PRO", ambigu: false };
  let reste = brut;
  const trouves = new Set();
  for (const [motif, valeur] of MOTIFS) {
    reste = reste.replace(motif, () => {
      trouves.add(valeur);
      return " ";
    });
  }
  const ambigu = trouves.size > 1 || (trouves.size === 1 && NUANCES.test(reste));
  return { niveau: trouves.size === 1 && !ambigu ? [...trouves][0] : null, ambigu };
}

/** Niveau d'une offre sans cases cochées, ou null quand on ne peut pas trancher. */
function niveauAncien(offre) {
  const lu = lireTexte(offre?.min_education_level);
  // Un texte ambigu l'emporte sur le code enregistré (« Bac+2 à Bac+5 » avait été codé Bac+2).
  if (lu.ambigu) return null;
  return DEPUIS_REFERENTIEL[offre?.min_education_level_code] ?? lu.niveau;
}

/** Filtre candidat. Une offre au niveau incertain (ou « Autre » seul, ou « Aucun niveau requis ») n'est jamais écartée. */
export function correspondAuFiltre(offre, choisi) {
  if (!choisi) return true;
  let niveaux = liste(offre?.education_levels).filter((v) => v !== "AUTRE");
  if (liste(offre?.education_levels).length === 0) {
    const ancien = niveauAncien(offre);
    niveaux = ancien ? [ancien] : [];
  }
  return niveaux.length === 0 || niveaux.includes("AUCUN") || niveaux.includes(choisi);
}
