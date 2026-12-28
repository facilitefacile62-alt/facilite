const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Import d'un document (28/12/2026) : nom de stockage propre, types acceptés, annulation du sélecteur, délais par étape, reprise à l'étape qui a
 * échoué, aucune suppression. Tout tourne sur des DOUBLURES : aucun compte réel, aucune écriture en base ni dans le stockage.
 */
const flux = () => require("../../mobile/src/lib/importDocumentFlux");
const logique = () => require("../../mobile/src/lib/importDocumentLogique");

const USER = "11111111-1111-4111-8111-111111111111";
const UUID = "22222222-2222-4222-8222-222222222222";
const OCTETS = new Uint8Array([1, 2, 3, 4]);
const jamais = () => new Promise(() => {});

function doublures(surcharge = {}) {
  const appels = [];
  const lignes = new Map();
  const signaux = [];
  const deps = {
    verifierDoublon: async () => void appels.push("doublon"),
    lireOctets: async (_uri, signal) => (signaux.push(signal), appels.push("lecture"), OCTETS),
    envoyer: async (chemin, _octets, type) => void appels.push(`envoi:${chemin}:${type}`),
    trouverLigne: async (chemin) => (appels.push("trouver"), lignes.get(chemin) ?? null),
    enregistrer: async (p) => {
      appels.push("enregistrer");
      const doc = { id: "r1", ...p };
      lignes.set(p.chemin, doc);
      return doc;
    },
    uuid: () => UUID,
    delais: { liste: 60, lecture: 60, envoi: 60, enregistrement: 60 },
    ...surcharge,
  };
  return { deps, appels, lignes, signaux };
}
const pdf = (nom = "CV.pdf", extra = {}) => ({ uri: "file:///cache/x", name: nom, size: 4, mimeType: "application/pdf", ...extra });
const echec = (p) => p.then(() => null, (e) => e);

test.describe("nom de stockage : <id>/<uuid>.<extension>, jamais le nom d'origine", () => {
  test("accents, espaces, parenthèses, apostrophes : la clé reste propre, le nom d'origine part seulement dans la base", async () => {
    const { importerFichier } = flux();
    const { nouvelEtatImport } = logique();
    for (const nom of ["Mon CV d'été (1) – Éloïse.PDF", "CV (1).pdf", "re\u0301sume\u0301 final #2 [v3].pdf", "a/b\\c..pdf", "  espace .pdf"]) {
      const { deps, appels, lignes } = doublures();
      const etat = nouvelEtatImport();
      const doc = await importerFichier(USER, pdf(nom), etat, deps);
      expect(etat.chemin).toBe(`${USER}/${UUID}.pdf`);
      expect(etat.chemin).toMatch(/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.[a-z0-9]{1,5}$/);
      expect(appels.find((a) => a.startsWith("envoi:"))).toBe(`envoi:${USER}/${UUID}.pdf:application/pdf`);
      expect(doc.titre).toBe(nom); // le nom d'origine n'est conservé que comme titre
      expect(lignes.get(etat.chemin).chemin).toBe(`${USER}/${UUID}.pdf`);
    }
  });

  test("extension propre : le type du téléphone d'abord, puis la fin du nom ; jamais d'espace ni de nom entier", () => {
    const { extensionPropre } = logique();
    expect(extensionPropre("CV (1).pdf", "application/pdf")).toBe("pdf");
    expect(extensionPropre("Mon CV", "application/pdf")).toBe("pdf"); // pas de point dans le nom
    expect(extensionPropre("Mon CV (1)", null)).toBe(""); // pas d'extension : jamais « mon cv (1) »
    expect(extensionPropre("IMG_0001.HEIC", "image/jpeg")).toBe("jpg"); // contenu déjà JPEG
    expect(extensionPropre("photo.HEIC", "image/heic")).toBe("heic");
    expect(extensionPropre("lettre.DOCX", "application/octet-stream")).toBe("docx");
    expect(extensionPropre("x.doc", "application/msword; charset=binary")).toBe("doc");
    expect(extensionPropre("fichier.très-long-suffixe", null)).toBe("");
    expect(extensionPropre(null, undefined)).toBe("");
  });

  test("UUID version 4 valide à partir de 16 octets ; clé refusée si l'identifiant, l'UUID ou l'extension sont mal formés", () => {
    const { uuidDepuisOctets, cheminStockage } = logique();
    const u = uuidDepuisOctets(new Uint8Array(16).fill(255));
    expect(u).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(uuidDepuisOctets([])).toMatch(/^[0-9a-f-]{36}$/);
    expect(cheminStockage(USER, UUID, "pdf")).toBe(`${USER}/${UUID}.pdf`);
    expect(() => cheminStockage("pas-un-id", UUID, "pdf")).toThrow();
    expect(() => cheminStockage(USER, "x", "pdf")).toThrow();
    expect(() => cheminStockage(USER, UUID, "pdf ")).toThrow();
    expect(() => cheminStockage(USER, UUID, "../x")).toThrow();
  });
});

test.describe("types de fichiers acceptés : PDF, Word, photos ; le reste est refusé AVANT tout envoi", () => {
  test("acceptés", () => {
    const { verifierTypeFichier } = logique();
    for (const [nom, mime, ext, type] of [
      ["a.pdf", "application/pdf", "pdf", "application/pdf"],
      ["a.jpeg", "image/jpeg", "jpg", "image/jpeg"],
      ["a.png", "", "png", "image/png"],
      ["a.heic", "image/heic", "heic", "image/heic"],
      ["a.doc", "application/msword", "doc", "application/msword"],
      ["a.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
    ]) {
      expect(verifierTypeFichier(nom, mime)).toEqual({ extension: ext, contentType: type });
    }
  });

  test("refusés : exécutable, texte, sans extension ni type — aucune dépendance n'est appelée", async () => {
    const { importerFichier } = flux();
    const { nouvelEtatImport, messageImport } = logique();
    for (const f of [pdf("virus.exe", { mimeType: "application/x-msdownload" }), pdf("notes.txt", { mimeType: "text/plain" }), pdf("sans-extension", { mimeType: "" })]) {
      const { deps, appels } = doublures();
      const e = await echec(importerFichier(USER, f, nouvelEtatImport(), deps));
      expect(e.code).toBe("selection-type");
      expect(messageImport(e)).toContain("PDF, Word ou photo");
      expect(appels).toEqual([]);
    }
  });
});

test.describe("sélecteur de fichiers : annulation, repli sur tous les types, contrôle de l'extension", () => {
  test("fermé par la personne : null, ce n'est pas une erreur (deux formes)", async () => {
    const { choisirDansFichiers } = flux();
    expect(await choisirDansFichiers(async () => ({ canceled: true, assets: null }))).toBeNull();
    expect(await choisirDansFichiers(async () => ({ canceled: false, assets: [] }))).toBeNull();
  });

  test("liste de types d'abord (PDF, images, Word) ; si iOS la refuse, nouvel essai avec « tous les types »", async () => {
    const { choisirDansFichiers } = flux();
    const essais = [];
    const f = await choisirDansFichiers(async (types) => {
      essais.push(types);
      if (Array.isArray(types)) throw new Error("Invalid UTI");
      return { canceled: false, assets: [pdf("a.pdf")] };
    });
    expect(f.name).toBe("a.pdf");
    expect(essais).toHaveLength(2);
    expect(essais[0]).toEqual(expect.arrayContaining(["application/pdf", "image/jpeg", "image/png", "image/heic", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"]));
    expect(essais[1]).toBe("*/*");
  });

  test("repli sur « tous les types » : l'extension est contrôlée par nous, et la taille aussi", async () => {
    const { choisirDansFichiers } = flux();
    const tous = (a) => async () => ({ canceled: false, assets: [a] });
    const e1 = await echec(choisirDansFichiers(tous(pdf("film.mp4", { mimeType: "video/mp4" }))));
    expect(e1.code).toBe("selection-type");
    const e2 = await echec(choisirDansFichiers(tous(pdf("gros.pdf", { size: 11 * 1024 * 1024 }))));
    expect(e2.code).toBe("selection-taille");
    expect((await choisirDansFichiers(tous(pdf("ok.pdf", { size: 10 * 1024 * 1024 })))).name).toBe("ok.pdf");
  });

  test("si le deuxième essai échoue aussi, l'erreur remonte (classée « sélection » par l'appelant) : jamais d'attente muette", async () => {
    const { choisirDansFichiers } = flux();
    const e = await echec(choisirDansFichiers(async () => { throw new Error("PickingInProgressException"); }));
    expect(e.message).toContain("PickingInProgress");
    const { classerErreur } = logique();
    expect(classerErreur(e, "selection").code).toBe("selection-occupee");
  });
});

test.describe("délais : chaque étape finit par une erreur claire", () => {
  test("lecture qui ne répond jamais (fichier iCloud non téléchargé) : erreur « lecture », lecture ANNULÉE, rien n'est envoyé, message iCloud / Fichiers", async () => {
    const { importerFichier } = flux();
    const { nouvelEtatImport, messageImport } = logique();
    const { deps, appels, signaux } = doublures({ lireOctets: (_u, signal) => (signaux.push(signal), jamais()) });
    const e = await echec(importerFichier(USER, pdf(), nouvelEtatImport(), deps));
    expect(e.code).toBe("lecture-delai");
    expect(messageImport(e)).toMatch(/iCloud/);
    expect(messageImport(e)).toMatch(/application Fichiers/);
    expect(signaux[0].aborted).toBe(true);
    expect(appels.some((a) => a.startsWith("envoi"))).toBe(false);
  });

  test("délai de lecture : 45 s ; au pire 175 s en tout", () => {
    const { DELAIS_IMPORT_MS } = logique();
    expect(DELAIS_IMPORT_MS.lecture).toBe(45_000);
    expect(Object.values(DELAIS_IMPORT_MS).reduce((a, b) => a + b, 0)).toBe(175_000);
  });

  test("liste, envoi et enregistrement qui ne répondent jamais : erreurs « liste-delai », « envoi-delai », « enregistrement-delai »", async () => {
    const { importerFichier } = flux();
    const { nouvelEtatImport } = logique();
    for (const [surcharge, code] of [
      [{ verifierDoublon: jamais }, "liste-delai"],
      [{ envoyer: jamais }, "envoi-delai"],
      [{ trouverLigne: jamais }, "enregistrement-delai"],
      [{ enregistrer: jamais }, "enregistrement-delai"],
    ]) {
      const { deps } = doublures(surcharge);
      expect((await echec(importerFichier(USER, pdf(), nouvelEtatImport(), deps))).code).toBe(code);
    }
  });

  test("fichier vide ou trop lourd après lecture : erreurs claires", async () => {
    const { importerFichier } = flux();
    const { nouvelEtatImport } = logique();
    const vide = doublures({ lireOctets: async () => new Uint8Array(0) });
    expect((await echec(importerFichier(USER, pdf(), nouvelEtatImport(), vide.deps))).code).toBe("lecture-vide");
    const gros = doublures({ lireOctets: async () => ({ length: 11 * 1024 * 1024 }) });
    expect((await echec(importerFichier(USER, pdf(), nouvelEtatImport(), gros.deps))).code).toBe("lecture-taille");
  });
});

test.describe("reprise : « Réessayer » repart de l'étape qui a échoué", () => {
  test("enregistrement refusé après l'envoi : au 2e essai, le fichier n'est PAS renvoyé et la clé est la même ; aucune suppression", async () => {
    const { importerFichier } = flux();
    const { nouvelEtatImport, messageImport } = logique();
    let refuser = true;
    const { deps, appels } = doublures({
      enregistrer: async (p) => {
        appels.push("enregistrer");
        if (refuser) throw new Error("new row violates row-level security policy for table resumes");
        return { id: "r1", ...p };
      },
    });
    const etat = nouvelEtatImport();
    const e = await echec(importerFichier(USER, pdf(), etat, deps));
    expect(e.code).toBe("enregistrement-droits");
    expect(messageImport(e)).toMatch(/\(Code : enregistrement-droits · cause : new row violates/);
    expect(etat).toEqual({ chemin: `${USER}/${UUID}.pdf`, envoye: true });

    refuser = false;
    const doc = await importerFichier(USER, pdf(), etat, deps);
    expect(doc.chemin).toBe(`${USER}/${UUID}.pdf`);
    expect(appels.filter((a) => a.startsWith("envoi:"))).toHaveLength(1);
    expect(appels.filter((a) => a === "lecture")).toHaveLength(1);
    expect(appels.some((a) => /supprim|remove|delete/i.test(a))).toBe(false);
  });

  test("envoi en délai : le 2e essai réutilise la même clé (le premier envoi tardif écrase le même objet, pas de deuxième fichier)", async () => {
    const { importerFichier } = flux();
    const { nouvelEtatImport } = logique();
    let n = 0;
    const cles = new Set();
    const { deps } = doublures({
      uuid: () => `22222222-2222-4222-8222-22222222222${++n}`,
      envoyer: async (chemin) => {
        cles.add(chemin);
        if (cles.size === 1 && n === 1 && !deps.deja) {
          deps.deja = true;
          return jamais();
        }
      },
    });
    const etat = nouvelEtatImport();
    expect((await echec(importerFichier(USER, pdf(), etat, deps))).code).toBe("envoi-delai");
    expect(etat.envoye).toBe(false);
    await importerFichier(USER, pdf(), etat, deps);
    expect(cles.size).toBe(1);
    expect(n).toBe(1); // UUID tiré une seule fois
  });

  test("ligne déjà créée par un enregistrement lent : le 2e essai la renvoie, sans doublon", async () => {
    const { importerFichier } = flux();
    const { nouvelEtatImport } = logique();
    const { deps, appels, lignes } = doublures();
    const etat = { chemin: `${USER}/${UUID}.pdf`, envoye: true };
    lignes.set(etat.chemin, { id: "deja-la" });
    expect((await importerFichier(USER, pdf(), etat, deps)).id).toBe("deja-la");
    expect(appels).not.toContain("enregistrer");
    expect(nouvelEtatImport()).toEqual({ chemin: null, envoye: false });
  });

  test("les étapes sont annoncées dans l'ordre pour l'affichage", async () => {
    const { importerFichier } = flux();
    const { nouvelEtatImport, LIBELLE_ETAPE } = logique();
    const vues = [];
    const { deps } = doublures({ surEtape: (e) => vues.push(e) });
    await importerFichier(USER, pdf(), nouvelEtatImport(), deps);
    expect(vues).toEqual(["liste", "lecture", "envoi", "enregistrement"]);
    for (const e of vues) expect(LIBELLE_ETAPE[e]).toMatch(/…$/);
  });
});

test("aucune suppression de fichier dans le déroulé de l'import (code, hors commentaires)", () => {
  const lire = (p) => fs.readFileSync(path.join(__dirname, "../..", p), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const code = lire("mobile/src/lib/importDocumentFlux.ts");
  expect(code).not.toMatch(/\.remove\(|supprim|delete|\.rm\(|unlink/i);
  const docs = lire("mobile/src/lib/documents.ts");
  const importDocs = docs.slice(docs.indexOf("export async function importerFichierDocument"), docs.indexOf("export async function ajouterDocument"));
  expect(importDocs).not.toMatch(/\.remove\(|delete_own_resume|\.delete\(/);
});
