const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/** Liste des documents du profil sur le site (01/01/2027) : on reconnaît le type sans ouvrir et le nom est entier. Noms inventés. */
const lire = (p) => fs.readFileSync(path.join(__dirname, "../..", p), "utf8").replace(/\r\n/g, "\n");
const doc = (title, file_url = null) => ({ title, file_url });

test("mêmes familles et étiquettes que l'application", async () => {
  const { familleDocument, etiquetteDocument, APPARENCE_DOCUMENT } = await import("../../src/lib/typeDocument.js");
  const cas = [
    [doc("Lettre.docx", "u/a.docx"), "word", "WORD"],
    [doc("Ancien.doc", "data:application/msword;base64,AAAA"), "word", "WORD"],
    [doc("CV.pdf", "u/a.pdf"), "pdf", "PDF"],
    [doc("CV sans extension", "u/a"), "pdf", "PDF"],
    [doc("Photo du site", "u/a.avif"), "photo", "PHOTO"],
    [doc("Comptes.xlsx", "u/a.xlsx"), "tableur", "TABLEUR"],
    [doc("Notes.txt", "u/a.txt"), "texte", "TEXTE"],
    [doc("Archive", "u/a.zip"), "autre", "ZIP"],
    [doc("CV créé sur le site"), "sans-fichier", "SANS FICHIER"],
  ];
  for (const [d, famille, etiquette] of cas) {
    expect([d.title, familleDocument(d), etiquetteDocument(d)]).toEqual([d.title, famille, etiquette]);
    expect(APPARENCE_DOCUMENT[famille].couleur).toMatch(/^#[0-9A-F]{6}$/);
  }
  expect(APPARENCE_DOCUMENT.word.lettres).toBe("W");
});

test("la liste montre l'icône et l'étiquette du type, et le nom sans le couper", () => {
  const src = lire("src/app/profil/page.js");
  const liste = src.slice(src.indexOf("{userDocuments.map((doc, idx) => ("), src.indexOf("Groupe de boutons d'action : Voir, Télécharger & Supprimer"));
  expect(liste).toContain("<IconeDocument doc={doc} />");
  expect(liste).toContain("<EtiquetteDocument doc={doc} />");
  expect(liste).toContain("text-gray-900 break-words");
  expect(liste).not.toContain("truncate");
  expect(liste).not.toContain("fa-file-pdf");
});
