const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Photos HEIC de l'iPhone (28/12/2026) : le site, son stockage et ses analyses ne lisent que PDF, Word, JPEG, PNG et WebP. Une photo HEIC est donc
 * convertie en JPEG sur le téléphone AVANT tout envoi, et un HEIC non converti n'est jamais stocké. Tout tourne sur des DOUBLURES (aucun compte, aucune
 * écriture) ; la conversion elle-même (expo-image-manipulator) ne se prouve que sur un vrai iPhone.
 */
const flux = () => require("../../mobile/src/lib/importDocumentFlux");
const logique = () => require("../../mobile/src/lib/importDocumentLogique");
const lire = (p) => fs.readFileSync(path.join(__dirname, "../..", p), "utf8");

const USER = "11111111-1111-4111-8111-111111111111";
const UUID = "22222222-2222-4222-8222-222222222222";

const un = (name, mimeType, size = 2048) => async () => ({ canceled: false, assets: [{ uri: `file:///cache/${name}`, name, mimeType, size }] });
const doublureConversion = () => {
  const appels = [];
  const convertir = async (f) => {
    appels.push(f.name);
    return { uri: "file:///cache/converti.jpg", name: logique().nomEnJpeg(f.name), size: null, mimeType: "image/jpeg" };
  };
  return { convertir, appels };
};

test.describe("détection et nom", () => {
  test("estPhotoHeic : d'après le type OU la fin du nom, HEIC et HEIF seulement", () => {
    const { estPhotoHeic } = logique();
    expect(estPhotoHeic("IMG_0001.HEIC", "image/heic")).toBe(true);
    expect(estPhotoHeic("photo.heif", "image/heif")).toBe(true);
    expect(estPhotoHeic("photo.HEIC", "application/octet-stream")).toBe(true); // le téléphone ne donne pas toujours le type
    expect(estPhotoHeic("sans-type.heic", null)).toBe(true);
    expect(estPhotoHeic("IMG_0002.HEIC", "image/jpeg")).toBe(false); // contenu déjà JPEG : rien à convertir
    for (const [nom, mime] of [["cv.pdf", "application/pdf"], ["a.jpg", "image/jpeg"], ["a.png", "image/png"], ["a.webp", "image/webp"], ["a.docx", ""], [null, null]]) {
      expect(estPhotoHeic(nom, mime), String(nom)).toBe(false);
    }
  });

  test("nomEnJpeg : l'extension change, le reste du nom est gardé ; sans nom, « photo.jpg »", () => {
    const { nomEnJpeg } = logique();
    expect(nomEnJpeg("IMG_0001.HEIC")).toBe("IMG_0001.jpg");
    expect(nomEnJpeg("Ma photo (1).heif")).toBe("Ma photo (1).jpg");
    expect(nomEnJpeg("déjà.jpg.heic")).toBe("déjà.jpg.jpg");
    expect(nomEnJpeg("")).toBe("photo.jpg");
    expect(nomEnJpeg(null)).toBe("photo.jpg");
    expect(nomEnJpeg(".heic")).toBe("photo.jpg");
  });
});

test.describe("choix d'un fichier : conversion avant tout envoi", () => {
  test("un HEIC est converti : le fichier rendu est un JPEG (nom .jpg, type image/jpeg), la conversion est appelée une seule fois", async () => {
    const { choisirDansFichiers } = flux();
    const { convertir, appels } = doublureConversion();
    const f = await choisirDansFichiers(un("IMG_0001.HEIC", "image/heic"), { convertir });
    expect(appels).toEqual(["IMG_0001.HEIC"]);
    expect(f).toMatchObject({ name: "IMG_0001.jpg", mimeType: "image/jpeg", uri: "file:///cache/converti.jpg" });
  });

  test("ni un JPEG, ni un PDF, ni un Word ne sont touchés : la conversion n'est pas appelée", async () => {
    const { choisirDansFichiers } = flux();
    const { convertir, appels } = doublureConversion();
    for (const [nom, mime] of [["a.jpg", "image/jpeg"], ["cv.pdf", "application/pdf"], ["lettre.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"], ["a.png", "image/png"]]) {
      expect((await choisirDansFichiers(un(nom, mime), { convertir })).name).toBe(nom);
    }
    expect(appels).toEqual([]);
  });

  test("les écrans qui n'acceptent que PDF ou JPEG/PNG acceptent désormais une photo HEIC (une fois convertie en JPEG)", async () => {
    const { choisirDansFichiers } = flux();
    const { convertir } = doublureConversion();
    const options = { extensions: ["pdf", "png", "jpg", "jpeg"], libelle: "PDF ou photo", convertir };
    expect((await choisirDansFichiers(un("photo.HEIC", "image/heic"), options)).name).toBe("photo.jpg");
    // sans conversion, le même HEIC reste refusé par ces écrans (comportement d'avant)
    await expect(choisirDansFichiers(un("photo.HEIC", "image/heic"), { extensions: options.extensions, libelle: options.libelle })).rejects.toMatchObject({ code: "selection-type" });
  });

  test("une conversion qui échoue arrête le choix avec la cause (jamais d'envoi du HEIC tel quel)", async () => {
    const { choisirDansFichiers } = flux();
    const { ErreurImport } = logique();
    const convertir = async () => {
      throw new ErreurImport("selection", "selection-heic", "cette photo (format HEIC) n'a pas pu être convertie en JPEG.");
    };
    await expect(choisirDansFichiers(un("a.heic", "image/heic"), { convertir })).rejects.toMatchObject({ code: "selection-heic" });
  });

  test("le contrôle de taille s'applique AVANT la conversion (un fichier de 11 Mo n'est même pas converti)", async () => {
    const { choisirDansFichiers } = flux();
    const { convertir, appels } = doublureConversion();
    await expect(choisirDansFichiers(un("grosse.heic", "image/heic", 11 * 1024 * 1024), { convertir })).rejects.toMatchObject({ code: "selection-taille" });
    expect(appels).toEqual([]);
  });

  test("sans convertisseur, rien ne change pour les autres appelants (le HEIC est rendu tel quel)", async () => {
    const { choisirDansFichiers } = flux();
    expect((await choisirDansFichiers(un("photo.heic", "image/heic"))).name).toBe("photo.heic");
  });
});

test.describe("envoi : un HEIC non converti ne part jamais au stockage", () => {
  const deps = (appels) => ({
    verifierDoublon: async () => void appels.push("doublon"),
    lireOctets: async () => (appels.push("lecture"), new Uint8Array([1, 2, 3])),
    envoyer: async (chemin, _o, type) => void appels.push(`envoi:${chemin}:${type}`),
    trouverLigne: async () => null,
    enregistrer: async (p) => ({ id: "r1", ...p }),
    uuid: () => UUID,
  });

  test("HEIC non converti : refusé dès le début, avec un message clair, sans rien lire ni envoyer", async () => {
    const { importerFichier } = flux();
    const { nouvelEtatImport } = logique();
    const appels = [];
    await expect(importerFichier(USER, { uri: "file:///a.heic", name: "a.heic", mimeType: "image/heic", size: 100 }, nouvelEtatImport(), deps(appels))).rejects.toMatchObject({ etape: "selection", code: "selection-heic" });
    expect(appels).toEqual([]);
  });

  test("le même fichier une fois converti part sous la clé <compte>/<uuid>.jpg avec le type image/jpeg", async () => {
    const { importerFichier } = flux();
    const { nouvelEtatImport } = logique();
    const appels = [];
    const doc = await importerFichier(USER, { uri: "file:///converti.jpg", name: "a.jpg", mimeType: "image/jpeg", size: null }, nouvelEtatImport(), deps(appels));
    expect(appels).toContain(`envoi:${USER}/${UUID}.jpg:image/jpeg`);
    expect(doc.titre).toBe("a.jpg");
  });
});

test.describe("branchement dans l'application", () => {
  test("le convertisseur utilise la bibliothèque déjà installée, convertit en JPEG, a un délai, ne supprime rien", () => {
    const src = lire("mobile/src/lib/convertirPhoto.ts");
    expect(src).toContain("expo-image-manipulator");
    expect(src).toContain("SaveFormat.JPEG");
    expect(src).toMatch(/avecDelai\(/);
    expect(src).not.toMatch(/deleteAsync|unlink|remove\(/);
    expect(lire("mobile/package.json")).toContain('"expo-image-manipulator"');
  });

  test("chaque écran qui reçoit un fichier depuis « Fichiers » et accepte des photos branche la conversion", () => {
    for (const f of [
      "mobile/src/app/chat/[id].tsx",
      "mobile/src/app/marketplace/mes-voyages.tsx",
      "mobile/src/app/marketplace/vendre/livreur.tsx",
      "mobile/src/app/mon-profil/scanner-document.tsx",
      "mobile/src/components/RemplissageRapide.tsx",
      "mobile/src/lib/envoiEmail.ts",
      "mobile/src/lib/documents.ts",
    ]) {
      const src = lire(f);
      expect(src, f).toContain("convertirHeicEnJpeg");
      expect(src, f).toMatch(/convertir: convertirHeicEnJpeg/);
    }
    // la candidature n'accepte que PDF et Word : aucune photo, donc aucune conversion à brancher
    expect(lire("mobile/src/lib/candidature.ts")).not.toContain("convertirHeicEnJpeg");
  });

  test("la photo de la galerie (documents) est aussi convertie si elle arrive en HEIC", () => {
    const src = lire("mobile/src/lib/documents.ts");
    expect(src).toMatch(/if \(estPhotoHeic\(fichier\.name, fichier\.mimeType\)\) \{\s*fichier = await convertirHeicEnJpeg\(fichier\);/);
  });
});

test.describe("accord avec le serveur et le site", () => {
  test("les formats acceptés par l'application (hors HEIC, converti) sont exactement ceux que le serveur accepte, texte brut en plus", () => {
    const source = lire("src/lib/validation.js");
    const bloc = /ALLOWED_MIME_TYPES = new Set\(\[([\s\S]*?)\]\);/.exec(source);
    const serveur = new Set([...bloc[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]));
    serveur.delete("text/plain");
    const { EXTENSIONS_ACCEPTEES } = logique();
    const MIME = { pdf: "application/pdf", doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };
    const app = new Set(EXTENSIONS_ACCEPTEES.filter((e) => e !== "heic" && e !== "heif").map((e) => MIME[e]));
    expect([...app].sort()).toEqual([...serveur].sort());
    // le HEIC n'est accepté que pour être converti
    expect(EXTENSIONS_ACCEPTEES).toEqual(expect.arrayContaining(["heic", "heif"]));
  });
});
