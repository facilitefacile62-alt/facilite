const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Décision du 11/12/2026 : l'import de CV lit d'abord le TEXTE d'un PDF en local ; la vision de Gemini (appel payant, dont le tarif double au 01/01/2027) ne sert
 * que pour les scans et les photos. Les DOCX n'ont jamais été envoyés à la vision : mammoth les lit déjà en local.
 */
const racine = path.join(__dirname, "../..");
const lire = (p) => fs.readFileSync(path.join(racine, p), "utf8").replace(/\r\n/g, "\n");
/**
 * documentParser.js importe mammoth (lecture des DOCX), dont la chaîne jszip fait échouer le chargeur de modules de Playwright (« Unexpected module status 3 »,
 * même piège que supabaseAdmin). On le remplace donc par une doublure : la lecture des DOCX n'est pas modifiée par ce changement, et ce test ne lit que des PDF.
 */
function parseur() {
  const id = require.resolve("mammoth");
  if (!require.cache[id]) require.cache[id] = { id, filename: id, loaded: true, exports: { extractRawText: async () => ({ value: "" }) } };
  return import("../../src/lib/documentParser.js");
}

/** PDF minimal fait main (xref calculé) : une page, une police standard, des lignes de texte ASCII, ou aucune (page « scannée » : un simple aplat). */
function fabriquerPdf(lignes) {
  const flux = lignes.length
    ? `BT /F1 11 Tf 40 780 Td 14 TL ${lignes.map((l) => `(${l}) Tj T*`).join(" ")} ET`
    : "0.8 g 40 40 500 700 re f";
  const objets = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${flux.length} >>\nstream\n${flux}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const decalages = [];
  objets.forEach((o, i) => {
    decalages.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objets.length + 1}\n0000000000 65535 f \n${decalages.map((d) => `${String(d).padStart(10, "0")} 00000 n \n`).join("")}`;
  pdf += `trailer\n<< /Size ${objets.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf, "latin1");
}

const CV_INVENTE = [
  "Aminata Diallo - Comptable",
  "Experience professionnelle",
  "2021-2024 Assistante comptable chez Societe Exemple a Dakar : saisie, rapprochements bancaires, declarations de TVA.",
  "2018-2021 Caissiere chez Commerce Exemple : encaissements, inventaires, accueil de la clientele.",
  "Formation : Licence en gestion, Universite Exemple. Competences : Excel, Sage, communication, rigueur.",
  "Langues : francais (courant), wolof (langue maternelle), anglais (intermediaire).",
];

test("seuil et décision : un texte de 200 caractères ou plus suffit, les espaces ne comptent pas", async () => {
  const { SEUIL_TEXTE_PDF_LOCAL, texteLocalSuffisant } = await parseur();
  expect(SEUIL_TEXTE_PDF_LOCAL).toBe(200);
  expect(texteLocalSuffisant("a".repeat(200))).toBe(true);
  expect(texteLocalSuffisant("a".repeat(199))).toBe(false);
  expect(texteLocalSuffisant(`${"a ".repeat(120)}`)).toBe(true); // 120 lettres + 119 espaces simples = 239 caractères utiles
  expect(texteLocalSuffisant(` ${" \n\t ".repeat(300)} `)).toBe(false); // que des blancs
  expect(texteLocalSuffisant("")).toBe(false);
  expect(texteLocalSuffisant(undefined)).toBe(false);
  expect(texteLocalSuffisant(12345)).toBe(false);
});

test("un PDF texte (CV inventé) est lu en local : le texte revient, sans aucun appel réseau", async () => {
  const { lireTextePdfSiSuffisant } = await parseur();
  const appelsReseau = [];
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = (...args) => {
    appelsReseau.push(String(args[0]));
    return Promise.reject(new Error("réseau interdit dans ce test"));
  };
  try {
    const texte = await lireTextePdfSiSuffisant(fabriquerPdf(CV_INVENTE));
    expect(texte).toContain("Aminata Diallo");
    expect(texte).toContain("Assistante comptable");
    expect(texte).toContain("Excel");
    expect(texte.trim().length).toBeGreaterThanOrEqual(200);
    expect(appelsReseau).toEqual([]);
  } finally {
    globalThis.fetch = fetchOriginal;
  }
});

test("un PDF scanné (aucun texte), un PDF à quelques mots (filigrane) et un fichier illisible renvoient \"\" : ils suivent le chemin vision puis OCR", async () => {
  const { lireTextePdfSiSuffisant } = await parseur();
  expect(await lireTextePdfSiSuffisant(fabriquerPdf([]))).toBe("");
  expect(await lireTextePdfSiSuffisant(fabriquerPdf(["Scanned with a phone", "page 1"]))).toBe("");
  expect(await lireTextePdfSiSuffisant(Buffer.from("ceci n'est pas un PDF"))).toBe("");
  expect(await lireTextePdfSiSuffisant(Buffer.alloc(0))).toBe("");
});

test("parse-document : la lecture locale précède la vision, qui n'est appelée que pour un scan ou une photo", async () => {
  const route = lire("src/app/api/parse-document/route.js");
  const iLocal = route.indexOf("lireTextePdfSiSuffisant(buffer)");
  const iVision = route.indexOf("await extractCvWithGeminiVision(");
  expect(iLocal).toBeGreaterThan(0);
  expect(iVision).toBeGreaterThan(iLocal);
  // La vision est protégée : jamais appelée quand le texte local est suffisant.
  expect(route).toContain('if (!texteLocal && (mimeType.startsWith("image/") || mimeType === "application/pdf")) {');
  // Seul un PDF passe par la lecture locale ; le texte local sert de documentText sans repasser par extractTextFromFile.
  expect(route).toContain('const texteLocal = mimeType === "application/pdf" ? await lireTextePdfSiSuffisant(buffer) : "";');
  expect(route).toContain("documentText = texteLocal || (await extractTextFromFile(buffer, filename, mimeType));");
  // Un seul appel à la vision dans la route, et jamais pour un DOCX.
  expect(route.split("extractCvWithGeminiVision(").length - 1).toBe(1);
  const bloc = route.slice(iLocal - 400, iVision + 200).replace(/\/\/.*$/gm, ""); // sans les commentaires
  expect(bloc).not.toMatch(/docx|wordprocessingml/i);
});

test("les autres appels à la vision ne reçoivent jamais de PDF ni de DOCX : photos seulement (affiches, e-mails, pièces d'identité, produits)", async () => {
  // extract-email refuse tout fichier qui n'est pas une image avant d'appeler Gemini.
  const email = lire("src/app/api/extract-email/route.js");
  expect(email).toContain('if (!file.type?.startsWith("image/")) {');
  // Le diagnostic de CV ne passe à la vision que les images ; un PDF suit la lecture de texte.
  const diag = lire("src/app/api/diagnostic-cv/route.js");
  expect(diag).toContain('const isImage = mimeType?.startsWith("image/");');
  expect(diag).toContain("if (isImage) {");
  expect(diag).toContain("extractTextFromFile(");
});
