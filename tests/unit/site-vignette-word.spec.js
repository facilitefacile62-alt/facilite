const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");
const JSZip = require("jszip");

/**
 * Deux lignes du début d'un Word sous son nom, dans la liste des documents du profil (01/01/2027). Tous les Word de ce fichier sont
 * INVENTÉS ; le stockage et la mémoire du navigateur sont des doublures : aucun compte réel, aucun document d'utilisateur, aucune requête.
 */
const lire = (p) => fs.readFileSync(path.join(__dirname, "../..", p), "utf8").replace(/\r\n/g, "\n");
const module_ = () => require("../../src/lib/vignetteWord");

const xmlDe = (corps) => `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="x"><w:body>${corps}</w:body></w:document>`;
const p = (t) => `<w:p><w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;

async function docx(fichiers) {
  const zip = new JSZip();
  for (const [nom, contenu] of Object.entries(fichiers)) zip.file(nom, contenu);
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}
const word = (corps) => docx({ "word/document.xml": xmlDe(corps) });

/** Doublure du stockage des documents : ce qui a été demandé. */
function stockage({ taille = 1000, octets, panne = false } = {}) {
  const appels = [];
  return {
    appels,
    list: async (dossier, options) => {
      appels.push(["list", dossier, options.search]);
      return { data: taille === null ? [] : [{ name: options.search, metadata: { size: taille } }] };
    },
    download: async (chemin) => {
      appels.push(["download", chemin]);
      if (panne) return { data: null, error: new Error("coupure") };
      return { data: new Blob([octets]), error: null };
    },
  };
}

/** Doublure de la mémoire du navigateur : ses clés se listent comme celles de localStorage. */
class Memoire {
  getItem(cle) {
    return Object.prototype.hasOwnProperty.call(this, cle) ? this[cle] : null;
  }
  setItem(cle, valeur) {
    this[cle] = String(valeur);
  }
  removeItem(cle) {
    delete this[cle];
  }
}

const doc = { id: "d1", chemin: "u1/cvs/1.docx" };

test.describe("Deux lignes du début d'un Word", () => {
  test("les premières lignes non vides, avec accents, sans doubler une zone de texte ni montrer un code de champ", () => {
    const { premieresLignes } = module_();
    const xml = xmlDe(
      "<w:p/>" +
        '<w:p><w:r><mc:AlternateContent><mc:Choice><w:drawing><w:txbxContent>' +
        p("PRÉNOM NOM (inventé)") +
        "</w:txbxContent></w:drawing></mc:Choice><mc:Fallback><w:txbxContent>" +
        p("PRÉNOM NOM (inventé)") +
        "</w:txbxContent></mc:Fallback></mc:AlternateContent></w:r></w:p>" +
        "<w:p><w:r><w:instrText>PAGE</w:instrText></w:r><w:r><w:t>Vente &amp;</w:t><w:tab/><w:t>accueil &#233;t&#xE9;</w:t></w:r></w:p>" +
        p("Troisième ligne")
    );
    expect(premieresLignes(xml)).toEqual(["PRÉNOM NOM (inventé)", "Vente & accueil été"]);
    expect(premieresLignes(xml, 10)).toHaveLength(3);
  });

  test("abîmé, sans texte, protégé ou piégé : aucune ligne", async () => {
    const { lignesDuWord } = module_();
    expect(await lignesDuWord(await word(p("Bonjour")))).toEqual(["Bonjour"]);
    expect(await lignesDuWord(await word("<w:p/>"))).toEqual([]);
    expect(await lignesDuWord(new Uint8Array([1, 2, 3]))).toEqual([]);
    expect(await lignesDuWord(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1]))).toEqual([]);
    expect(await lignesDuWord(await docx({ "autre.xml": "<a/>" }))).toEqual([]);
    expect(await lignesDuWord(await docx({ "word/document.xml": xmlDe(p("x") + " ".repeat(4 * 1024 * 1024)) }))).toEqual([]);
  });

  test("le fichier est téléchargé une seule fois, puis gardé", async () => {
    const { apercuDuDocument } = module_();
    const s = stockage({ octets: await word(p("Lettre inventée") + p("Dakar")) });
    const memoire = new Memoire();
    const outils = { stockage: s, memoire };
    expect(await apercuDuDocument(doc, outils)).toEqual(["Lettre inventée", "Dakar"]);
    expect(await apercuDuDocument(doc, outils)).toEqual(["Lettre inventée", "Dakar"]);
    expect(s.appels).toEqual([["list", "u1/cvs", "1.docx"], ["download", "u1/cvs/1.docx"]]);
  });

  test("trop gros : jamais téléchargé ; taille inconnue, coupure ou ancienne ligne : rien n'est gardé", async () => {
    const { apercuDuDocument } = module_();
    const gros = stockage({ taille: 3 * 1024 * 1024 });
    const memoire = new Memoire();
    expect(await apercuDuDocument(doc, { stockage: gros, memoire })).toEqual([]);
    expect(gros.appels.map((a) => a[0])).toEqual(["list"]);
    expect(memoire.getItem("apercu_word:d1")).toBe("[]");

    for (const s of [stockage({ taille: null }), stockage({ panne: true })]) {
      const vide = new Memoire();
      expect(await apercuDuDocument(doc, { stockage: s, memoire: vide })).toEqual([]);
      expect(Object.keys(vide)).toEqual([]);
    }
    for (const chemin of [null, "https://exemple.test/a.docx", "data:application/msword;base64,AAAA"]) {
      const s = stockage();
      expect(await apercuDuDocument({ id: "d2", chemin }, { stockage: s, memoire: new Memoire() })).toEqual([]);
      expect(s.appels).toEqual([]);
    }
  });

  test("à la déconnexion, seuls les débuts de documents sont effacés", () => {
    const { oublierApercusWord } = module_();
    const memoire = new Memoire();
    memoire.setItem("apercu_word:d1", '["a"]');
    memoire.setItem("autre", "x");
    memoire.setItem("apercu_word:d2", "[]");
    oublierApercusWord(memoire);
    expect(Object.keys(memoire)).toEqual(["autre"]);
  });

  test("branchement : la liste du propriétaire seulement, lu quand la ligne est visible, effacé à la déconnexion", () => {
    const page = lire("src/app/profil/page.js");
    expect(page).toContain("<ApercuTexteWord doc={doc} />");
    expect(page).toContain('.eq("user_id", userId)');
    const composant = lire("src/components/ApercuTexteWord.jsx");
    expect(composant).toContain('const estWord = familleDocument(doc) === "word";');
    expect(composant).toContain("if (!entrees.some((e) => e.isIntersecting)) return;");
    expect(composant).toContain('stockage: supabase.storage.from("resumes")');
    expect(lire("src/context/AuthContext.jsx")).toContain('if (event === "SIGNED_OUT") oublierApercusWord();');
    for (const code of [composant, lire("src/lib/vignetteWord.js")]) {
      expect(code).not.toMatch(/console\.|https?:\/\/|fetch\(|XMLHttpRequest|sendBeacon|Sentry/);
    }
  });
});
