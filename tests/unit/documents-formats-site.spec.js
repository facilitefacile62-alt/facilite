const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Formats de documents du site (28/12/2026) : une seule liste, la même que celle des routes serveur et de l'application (PDF, Word, JPEG, PNG, WebP).
 * Le HEIC de l'iPhone et l'AVIF sont dits refusés AVANT l'envoi, avec la marche à suivre.
 */
const formats = () => import("../../src/lib/documents/formats.js");
const lire = (p) => fs.readFileSync(path.join(__dirname, "../..", p), "utf8");

// Liste lue dans le CODE du serveur (validation.js s'appuie sur zod : on ne l'importe pas ici, on lit sa liste de types autorisés).
const typesAutorisesParLeServeur = () => {
  const source = lire("src/lib/validation.js");
  const bloc = /ALLOWED_MIME_TYPES = new Set\(\[([\s\S]*?)\]\);/.exec(source);
  if (!bloc) throw new Error("liste ALLOWED_MIME_TYPES introuvable");
  return new Set([...bloc[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]));
};

const MIME_PAR_EXTENSION = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

test.describe("liste commune", () => {
  test("chaque format proposé par le site est accepté par le serveur, et le serveur n'accepte rien d'autre que du texte brut en plus", async () => {
    const { EXTENSIONS_DOCUMENT } = await formats();
    const ALLOWED_MIME_TYPES = typesAutorisesParLeServeur();
    for (const e of EXTENSIONS_DOCUMENT) expect(ALLOWED_MIME_TYPES.has(MIME_PAR_EXTENSION[e]), e).toBe(true);
    const couverts = new Set(EXTENSIONS_DOCUMENT.map((e) => MIME_PAR_EXTENSION[e]));
    const enPlus = [...ALLOWED_MIME_TYPES].filter((m) => !couverts.has(m));
    expect(enPlus).toEqual(["text/plain"]);
  });

  test("les champs fichier du profil utilisent cette liste : plus d'AVIF dans le sélecteur, PDF et Word seulement pour l'import d'un document", () => {
    const page = lire("src/app/profil/page.js");
    expect(page).toContain("accept={accepter(EXTENSIONS_DOCUMENT)}");
    expect(page).toContain("accept={accepter(EXTENSIONS_WORD_PDF)}");
    expect(page).not.toMatch(/accept="[^"]*avif/i);
    expect(page).toMatch(/controlerFormat\(file\.name, file\.type\);/);
    expect(page).toMatch(/controlerFormat\(file\.name, file\.type, EXTENSIONS_WORD_PDF\);/);
  });
});

test.describe("contrôle avant envoi", () => {
  test("les formats de la liste passent, quelle que soit la casse ou le type annoncé par le navigateur", async () => {
    const { controlerFormat } = await formats();
    for (const [nom, mime, ext] of [
      ["CV.PDF", "application/pdf", "pdf"],
      ["lettre.docx", "", "docx"],
      ["Photo.JPG", "image/jpeg", "jpg"],
      ["scan.png", "application/octet-stream", "png"],
      ["img.webp", "image/webp", "webp"],
    ]) expect(controlerFormat(nom, mime)).toEqual({ ok: true, extension: ext });
  });

  test("HEIC et HEIF : refusés avec la marche à suivre (galerie de l'iPhone ou application)", async () => {
    const { controlerFormat, MESSAGE_HEIC } = await formats();
    for (const [nom, mime] of [["IMG_0001.HEIC", "image/heic"], ["photo.heif", "image/heif"], ["sans-type.heic", ""]]) {
      expect(controlerFormat(nom, mime)).toEqual({ ok: false, message: MESSAGE_HEIC });
    }
    expect(MESSAGE_HEIC).toMatch(/JPEG/);
    expect(MESSAGE_HEIC).toMatch(/application/);
  });

  test("AVIF, texte, archive, sans extension : refusés avec la liste des formats acceptés, sans jamais recopier le nom du fichier", async () => {
    const { controlerFormat, LIBELLE_FORMATS } = await formats();
    for (const [nom, mime] of [["a.avif", "image/avif"], ["notes.txt", "text/plain"], ["a.zip", "application/zip"], ["Mon CV", ""], ["", ""]]) {
      const r = controlerFormat(nom, mime);
      expect(r.ok, nom).toBe(false);
      expect(r.message).toContain(LIBELLE_FORMATS);
      if (nom) expect(r.message).not.toContain(nom);
    }
  });

  test("champ « PDF ou Word » : une photo y est refusée avec la liste propre à ce champ", async () => {
    const { controlerFormat, EXTENSIONS_WORD_PDF } = await formats();
    expect(controlerFormat("cv.pdf", "application/pdf", EXTENSIONS_WORD_PDF).ok).toBe(true);
    const r = controlerFormat("photo.jpg", "image/jpeg", EXTENSIONS_WORD_PDF);
    expect(r.ok).toBe(false);
    expect(r.message).toBe("Ce format de fichier n'est pas accepté. Formats acceptés : PDF, DOC, DOCX.");
  });

  test("accepter() produit un attribut accept valide", async () => {
    const { accepter, EXTENSIONS_WORD_PDF } = await formats();
    expect(accepter(EXTENSIONS_WORD_PDF)).toBe(".pdf,.doc,.docx");
  });
});
