const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Documents du chat, du livreur et du chauffeur (audit du 28/12/2026) : sélecteur de fichiers avec repli iPhone, extension sûre dans la clé de stockage,
 * lecture bornée dans le temps, cause d'échec dite en français. Doublures seulement.
 */
const lire = (p) => fs.readFileSync(path.join(__dirname, "../..", p), "utf8").replace(/\r\n/g, "\n");
const logique = () => require("../../mobile/src/lib/importDocumentLogique");

test("un nom sans point donne une vraie extension (l'ancien code écrivait « mon permis » dans la clé de stockage)", () => {
  const { extensionPropre } = logique();
  expect(extensionPropre("Mon permis", "application/pdf")).toBe("pdf");
  expect(extensionPropre("Permis (1)", "image/jpeg")).toMatch(/^jpe?g$/);
  const ancienne = (nom) => (nom.split(".").pop() || "bin").toLowerCase();
  expect(ancienne("Mon permis")).toBe("mon permis");
});

test("envoi des documents livreur et chauffeur : lecture 45 s annulable, envoi borné, cause claire (plus le message brut du stockage)", () => {
  for (const f of ["mobile/src/lib/livraison.ts", "mobile/src/lib/voyages.ts"]) {
    const src = lire(f);
    expect(src, f).toContain("avecAnnulation(DELAIS_OPERATION_MS['piece-jointe'], 'piece-jointe', async (signal) => (await fetch(uri, { signal })).blob())");
    expect(src, f).toContain("throw classerErreurDocument(error, 'piece-jointe');");
    expect(src, f).not.toContain("Envoi du document impossible : ${error.message}");
  }
});

test("chat, livreur, chauffeur : sélecteur avec repli « tous les types » et message clair ; plus de liste figée sans contrôle", () => {
  for (const f of ["mobile/src/app/chat/[id].tsx", "mobile/src/app/marketplace/vendre/livreur.tsx", "mobile/src/app/marketplace/mes-voyages.tsx"]) {
    const src = lire(f);
    expect(src, f).toContain("choisirDansFichiers((types) => DocumentPicker.getDocumentAsync({ type: types, copyToCacheDirectory: true })");
    expect(src, f).toContain("Fichier non");
    expect(src.split("DocumentPicker.getDocumentAsync").length - 1, f).toBe(1);
  }
  // livreur et chauffeur : PDF ou photo seulement (contrôlé aussi après le repli)
  for (const f of ["mobile/src/app/marketplace/vendre/livreur.tsx", "mobile/src/app/marketplace/mes-voyages.tsx"]) {
    expect(lire(f), f).toContain("extensions: EXTENSIONS_DOCUMENT");
    expect(lire(f), f).not.toContain(".split('.').pop()");
  }
});
