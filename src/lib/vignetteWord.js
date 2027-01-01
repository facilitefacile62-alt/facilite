// Début du texte d'un Word dans la liste des documents du profil (01/01/2027) : lu dans le navigateur, envoyé à personne. Le fichier vient du
// stockage de son propriétaire, comme pour l'ouvrir. Mêmes règles que l'application (mobile/src/lib/vignetteWordLogique.ts) ; ici, la
// liste n'affiche que deux lignes. Le résultat est gardé dans le navigateur pour ne pas retélécharger, et effacé à la déconnexion.

export const TAILLE_MAX_WORD = 2 * 1024 * 1024;
const TAILLE_MAX_XML = 4 * 1024 * 1024;
export const LIGNES_APERCU = 2;
const LONGUEUR_MAX_LIGNE = 160;
export const PREFIXE_APERCU = "apercu_word:";

const ENTITES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decoder(texte) {
  return texte.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (tout, e) => {
    if (e[0] !== "#") return ENTITES[e.toLowerCase()] ?? tout;
    const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });
}

/** Les premières lignes non vides d'un « word/document.xml » ; la copie de secours des zones de texte (mc:Fallback) est ignorée. */
export function premieresLignes(xml, max = LIGNES_APERCU) {
  const lignes = [];
  const pile = [];
  let repli = 0;
  let dansMorceau = false;
  let dansTexte = false;
  const ajouter = (texte) => {
    if (pile.length) pile[pile.length - 1] += texte;
  };
  const terminer = (paragraphe) => {
    for (const morceau of paragraphe.split("\n")) {
      const texte = morceau.replace(/\s+/g, " ").trim();
      if (texte && lignes.length < max) lignes.push(texte.slice(0, LONGUEUR_MAX_LIGNE));
    }
  };
  const balise = /<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)|</g;
  let trouve;
  while (lignes.length < max && (trouve = balise.exec(xml))) {
    const [, fin, nom, , seule, texte] = trouve;
    if (texte !== undefined) {
      if (dansTexte && !repli) ajouter(decoder(texte));
      continue;
    }
    if (!nom) continue;
    if (nom === "mc:Fallback") {
      if (!seule) repli += fin ? -1 : 1;
      continue;
    }
    if (repli > 0) continue;
    if (nom === "w:p") {
      if (fin) terminer(pile.pop() ?? "");
      else if (!seule) pile.push("");
    } else if (nom === "w:r") dansMorceau = !fin && !seule;
    else if (nom === "w:t") dansTexte = !fin && !seule;
    else if (dansMorceau && nom === "w:tab") ajouter(" ");
    else if (dansMorceau && (nom === "w:br" || nom === "w:cr")) ajouter("\n");
    else if (dansMorceau && nom === "w:noBreakHyphen") ajouter("-");
  }
  return lignes;
}

/** Les premières lignes d'un fichier .docx ; liste vide s'il est abîmé, protégé, piégé ou n'est pas un Word. */
export async function lignesDuWord(octets) {
  try {
    const { default: JSZip } = await import("jszip");
    const archive = await JSZip.loadAsync(octets);
    const entree = archive.file("word/document.xml");
    // Taille annoncée du texte décompressé : protège le navigateur d'un fichier piégé.
    if (!entree || (entree._data?.uncompressedSize ?? 0) > TAILLE_MAX_XML) return [];
    return premieresLignes(await entree.async("string"));
  } catch {
    return [];
  }
}

/**
 * Deux lignes pour un document : gardées, sinon lues. Le fichier n'est téléchargé que s'il est petit.
 * Jamais d'erreur : liste vide, et la ligne reste comme aujourd'hui.
 * « stockage » : le stockage des documents (list, download) ; « memoire » : le stockage du navigateur.
 */
export async function apercuDuDocument({ id, chemin }, { stockage, memoire }) {
  const cle = PREFIXE_APERCU + id;
  try {
    const gardees = memoire?.getItem(cle);
    if (gardees) return JSON.parse(gardees);
  } catch {
    // Mémoire du navigateur refusée ou illisible : on relit.
  }
  // Anciennes lignes (adresse complète, ou fichier écrit dans la base) : pas lues.
  if (!chemin || /^(https?:|data:)/.test(chemin)) return [];
  try {
    const coupe = chemin.lastIndexOf("/");
    const nom = chemin.slice(coupe + 1);
    const { data } = await stockage.list(chemin.slice(0, Math.max(coupe, 0)), { search: nom, limit: 10 });
    const taille = Number(data?.find((f) => f.name === nom)?.metadata?.size);
    if (!(taille > 0)) return []; // taille inconnue : rien n'est téléchargé, on réessaiera
    let lignes = [];
    if (taille <= TAILLE_MAX_WORD) {
      const { data: fichier, error } = await stockage.download(chemin);
      if (error || !fichier) return []; // coupure : rien n'est gardé
      lignes = await lignesDuWord(await fichier.arrayBuffer());
    }
    try {
      memoire?.setItem(cle, JSON.stringify(lignes));
    } catch {
      // Plus de place : on affiche sans garder.
    }
    return lignes;
  } catch {
    return [];
  }
}

/** À la déconnexion : efface les débuts de documents gardés dans ce navigateur. */
export function oublierApercusWord(memoire) {
  try {
    const cible = memoire ?? window.localStorage;
    for (const cle of Object.keys(cible)) if (cle.startsWith(PREFIXE_APERCU)) cible.removeItem(cle);
  } catch {
    // Mémoire du navigateur refusée : rien à effacer.
  }
}
