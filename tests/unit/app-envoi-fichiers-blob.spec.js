const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * App Android : « Unsupported FormDataPart implementation » à l'envoi d'une candidature.
 * Le fetch d'Expo SDK 57 n'accepte dans un FormData qu'une chaîne ou une Blob, jamais { uri, name, type }.
 */
const lire = (p) => fs.readFileSync(path.join(__dirname, "../..", p), "utf8").replace(/\r\n/g, "\n");

/** Charge fichierFormData.ts (types retirés) pour l'exécuter avec le FormData et la Blob de Node. */
function charger() {
  const src = lire("mobile/src/lib/fichierFormData.ts")
    .replace(/export type [^\n]*\n/, "")
    .replace("export async function", "async function")
    .replace(/formData: FormData, champ: string, f: FichierAjoutable/, "formData, champ, f")
    .replace(/, signal\?: AbortSignal/, ", signal")
    .replace("): Promise<void>", ")");
  return new Function(`${src}; return ajouterFichier;`)();
}

test.describe("Envois de fichiers de l'app (Expo SDK 57)", () => {
  for (const fichier of ["candidature.ts", "envoiEmail.ts", "scanDocument.ts"]) {
    test(`${fichier} n'ajoute plus de partie { uri, name, type }`, () => {
      const src = lire(`mobile/src/lib/${fichier}`);
      expect(src).not.toMatch(/append\([^)]*\{\s*uri/);
      expect(src).not.toContain("as unknown as Blob");
      expect(src).toContain("ajouterFichier(");
    });
  }

  test("le fichier part en Blob avec son nom et son type, même si la lecture ne donne pas de type", async () => {
    const octets = new Uint8Array([37, 80, 68, 70]);
    const vus = [];
    globalThis.fetch = async (uri) => { vus.push(uri); return { blob: async () => new Blob([octets]) }; };
    const formData = new FormData();
    await charger()(formData, "cvFiles", { uri: "file:///cache/cv.pdf", nom: "Mon CV.pdf", type: "application/pdf" });
    const part = formData.get("cvFiles");
    expect(vus).toEqual(["file:///cache/cv.pdf"]);
    expect(part).toBeInstanceOf(Blob);
    expect(part.name).toBe("Mon CV.pdf");
    expect(part.type).toBe("application/pdf");
    expect(Array.from(new Uint8Array(await part.arrayBuffer()))).toEqual([37, 80, 68, 70]);
  });

  test("deux fichiers : deux parties, dans l'ordre", async () => {
    globalThis.fetch = async (uri) => ({ blob: async () => new Blob([uri]) });
    const formData = new FormData();
    const ajouter = charger();
    await ajouter(formData, "cvFiles", { uri: "a", nom: "cv.pdf", type: "application/pdf" });
    await ajouter(formData, "cvFiles", { uri: "b", nom: "lettre.pdf", type: "application/pdf" });
    expect(formData.getAll("cvFiles").map((p) => p.name)).toEqual(["cv.pdf", "lettre.pdf"]);
  });
});
