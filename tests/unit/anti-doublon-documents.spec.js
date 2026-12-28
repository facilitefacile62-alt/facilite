const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");
const ts = require("typescript");

/**
 * Anti-doublon des documents importés (14/11/2026, choix « le même fichier deux fois ») : même nom (casse et espaces ignorés) et, quand les deux tailles sont connues, même taille.
 * La règle pure est exécutée ici ; l'application à l'import est vérifiée dans la source.
 */
const racine = path.join(__dirname, "../..");
const lire = (p) => fs.readFileSync(path.join(racine, p), "utf8").replace(/\r\n/g, "\n");
const charger = (rel) => {
  const code = ts.transpileModule(fs.readFileSync(path.join(racine, rel), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const module_ = { exports: {} };
  new Function("exports", "module", code)(module_.exports, module_);
  return module_.exports;
};

test("règle : même nom et même taille = doublon ; même nom mais taille différente = autre version", () => {
  const { documentDejaPresent } = charger("mobile/src/lib/doublonDocumentLogique.ts");
  const existants = [{ titre: "CV Moussa.pdf", taille: 120000 }, { titre: "Lettre.pdf", taille: null }];
  expect(documentDejaPresent({ nom: "CV Moussa.pdf", taille: 120000 }, existants)).toEqual(existants[0]);
  // casse et espaces en trop ignorés
  expect(documentDejaPresent({ nom: "  cv   moussa.PDF ", taille: 120000 }, existants)).toEqual(existants[0]);
  // même nom, autre taille : une nouvelle version du CV, pas un doublon
  expect(documentDejaPresent({ nom: "CV Moussa.pdf", taille: 98000 }, existants)).toBeNull();
  // ancien document sans taille connue : le nom seul décide
  expect(documentDejaPresent({ nom: "Lettre.pdf", taille: 50000 }, existants)).toEqual(existants[1]);
  // taille du nouveau fichier inconnue : le nom seul décide
  expect(documentDejaPresent({ nom: "CV Moussa.pdf", taille: null }, existants)).toEqual(existants[0]);
  // noms différents : jamais un doublon
  expect(documentDejaPresent({ nom: "CV Awa.pdf", taille: 120000 }, existants)).toBeNull();
});

test("règle : une photo prise à l'appareil (sans nom) n'est jamais un doublon ; liste vide ; valeurs absurdes", () => {
  const { documentDejaPresent, normaliserNomFichier } = charger("mobile/src/lib/doublonDocumentLogique.ts");
  expect(documentDejaPresent({ nom: null, taille: 1000 }, [{ titre: "document", taille: 1000 }])).toBeNull();
  expect(documentDejaPresent({ nom: "", taille: 1000 }, [{ titre: "", taille: 1000 }])).toBeNull();
  expect(documentDejaPresent({ nom: "a.pdf" }, [])).toBeNull();
  expect(documentDejaPresent({ nom: "a.pdf", taille: 0 }, [{ titre: "a.pdf", taille: 0 }])).not.toBeNull(); // tailles 0 = inconnues : le nom décide
  expect(normaliserNomFichier("  Mon   CV.PDF ")).toBe("mon cv.pdf");
});

test("import : le contrôle a lieu AVANT l'envoi du fichier, avec un message clair, et la taille est rangée pour les prochaines fois", () => {
  const d = lire("mobile/src/lib/documents.ts");
  const flux = lire("mobile/src/lib/importDocumentFlux.ts");
  expect(d).toContain("import { documentDejaPresent } from '@/lib/doublonDocumentLogique';");
  expect(d).toContain("const doublon = documentDejaPresent({ nom: f.name ?? '', taille: f.size }, await chargerMesDocuments(userId));");
  const iControle = flux.indexOf("deps.verifierDoublon(");
  const iEnvoi = flux.indexOf("deps.envoyer(");
  expect(iControle).toBeGreaterThan(0);
  expect(iEnvoi).toBeGreaterThan(iControle); // rien n'est envoyé si c'est un doublon
  expect(d).toContain("est déjà dans votre profil. Supprimez-le d'abord si vous voulez en importer une autre version.");
  expect(flux).toContain("if (fichier.name) await avecDelai(deps.verifierDoublon"); // pas de nom (photo prise à l'appareil) : pas de contrôle
  expect(flux).toContain("taille: typeof fichier.size === 'number' ? fichier.size : null");
  expect(d).toContain("size: taille");
  // la taille se lit avec content->>size : jamais tout le contenu (qui peut être un CV entier)
  expect(d).toContain("taille:content->>size");
  expect(d).not.toMatch(/\.select\('id, title, type, file_url, created_at, content/);
  // l'écran d'import affiche l'erreur : la limite de documents garde son titre « Ajout impossible » et son message ; un échec d'envoi dit « Le document n'a pas pu être importé » (voir import-document-delai.spec.js)
  const ecran = lire("mobile/src/components/FeuilleImportDocument.tsx");
  expect(ecran).toContain("Alert.alert('Ajout impossible'");
  expect(ecran).toContain("e instanceof Error ? e.message");
});
