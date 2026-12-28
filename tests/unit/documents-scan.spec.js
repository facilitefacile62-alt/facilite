const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Scan d'une pièce d'identité ou d'un CV (« Remplissage rapide », écran Scanner un document) — audit du 28/12/2026.
 * Avant : aucun délai, la cause d'un échec réduite à « Erreur réseau », sélecteur de fichiers sans repli sur iPhone, extension non contrôlée.
 * Doublures seulement : aucun réseau, aucun compte.
 */
const lire = (p) => fs.readFileSync(path.join(__dirname, "../..", p), "utf8").replace(/\r\n/g, "\n");
const op = () => require("../../mobile/src/lib/documentsOperationsLogique");
const jamais = () => new Promise(() => {});

test("l'opération « analyse » a un délai de 90 s et une phrase claire ; un blocage finit par « analyse-delai »", async () => {
  const { DELAIS_OPERATION_MS, avecAnnulation, ErreurDocument } = op();
  expect(DELAIS_OPERATION_MS.analyse).toBe(90_000);
  const e = await avecAnnulation(20, "analyse", () => jamais()).then(() => null, (x) => x);
  expect(e).toBeInstanceOf(ErreurDocument);
  expect(e.code).toBe("analyse-delai");
  expect(e.message).toContain("Le document n'a pas pu être analysé : ");
  expect(e.message).toContain("iCloud");
});

test("l'annulation arrive jusqu'à la lecture du fichier : le signal est transmis à ajouterFichier et à fetch", () => {
  const src = lire("mobile/src/lib/scanDocument.ts");
  expect(src).toContain("avecAnnulation(DELAIS_OPERATION_MS.analyse, 'analyse'");
  expect(src).toContain("await ajouterFichier(formData, 'file', { uri, nom: nomFichier, type }, signal);");
  expect(src).toContain("{ method: 'POST', headers, body: formData, signal }");
  // les deux fonctions publiques ne laissent plus passer une exception brute : la cause claire est renvoyée dans la même forme qu'avant
  expect(src).toContain("error: classerErreurDocument(e, 'analyse').message");
  expect(src).toContain("erreur: classerErreurDocument(e, 'analyse').message");
});

test("les deux écrans de scan utilisent le sélecteur avec repli « tous les types » et disent la vraie cause", () => {
  for (const f of ["mobile/src/app/mon-profil/scanner-document.tsx", "mobile/src/components/RemplissageRapide.tsx"]) {
    const src = lire(f);
    expect(src, f).toContain("choisirDansFichiers((types) => DocumentPicker.getDocumentAsync({ type: types, copyToCacheDirectory: true }))");
    expect(src, f).not.toContain("Erreur réseau pendant l'analyse");
    expect(src, f).toContain("e instanceof Error && e.message");
    // plus d'appel direct au sélecteur avec une liste figée
    expect(src.split("DocumentPicker.getDocumentAsync").length - 1, f).toBe(1);
  }
});

test("l'ancienne version se trompait (preuve de l'écart) : la liste figée refusée par iOS n'avait aucun repli", () => {
  const ancienne = "type: ['application/pdf', 'application/msword'";
  expect(lire("mobile/src/components/RemplissageRapide.tsx")).not.toContain(ancienne);
  expect(lire("mobile/src/app/mon-profil/scanner-document.tsx")).not.toContain("'application/pdf',\n        'application/msword'");
});
