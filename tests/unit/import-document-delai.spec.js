const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Import d'un document depuis le profil : l'écran « Envoi en cours… » ne doit JAMAIS tourner sans fin.
 * Délai maximum par étape, message clair « Le document n'a pas pu être importé : … », bouton Réessayer,
 * journal sans donnée personnelle, et sélecteur ouvert APRÈS la fermeture de la feuille sur iPhone.
 */
const racine = path.join(__dirname, "../..");
const lire = (p) => fs.readFileSync(path.join(racine, p), "utf8").replace(/\r\n/g, "\n");
const logique = () => require("../../mobile/src/lib/importDocumentLogique");

test.describe("Import de document : jamais d'attente infinie", () => {
  test("une opération qui ne répond jamais est interrompue par une erreur « délai » avec son étape", async () => {
    const { avecDelai, ErreurImport } = logique();
    const debut = Date.now();
    const erreur = await avecDelai(new Promise(() => {}), 60, "envoi").catch((e) => e);
    expect(erreur).toBeInstanceOf(ErreurImport);
    expect(erreur.etape).toBe("envoi");
    expect(erreur.code).toBe("envoi-delai");
    expect(Date.now() - debut).toBeLessThan(1500);
  });

  test("une opération rapide passe, une erreur d'origine est conservée", async () => {
    const { avecDelai } = logique();
    expect(await avecDelai(Promise.resolve(42), 1000, "lecture")).toBe(42);
    const e = await avecDelai(Promise.reject(new Error("boum")), 1000, "lecture").catch((x) => x);
    expect(e.message).toBe("boum");
  });

  test("les délais de chaque étape existent et totalisent moins de 3 minutes", () => {
    const { DELAIS_IMPORT_MS } = logique();
    expect(Object.keys(DELAIS_IMPORT_MS).sort()).toEqual(["enregistrement", "envoi", "lecture", "liste"]);
    const total = Object.values(DELAIS_IMPORT_MS).reduce((a, b) => a + b, 0);
    expect(total).toBeLessThan(180_000);
    for (const v of Object.values(DELAIS_IMPORT_MS)) expect(v).toBeGreaterThan(0);
  });

  test("les erreurs connues deviennent des phrases claires en français, toujours préfixées", () => {
    const { classerErreur, messageImport } = logique();
    const cas = [
      ["Network request failed", "envoi", /pas de connexion internet/],
      ["JWT expired", "envoi", /session a expiré/],
      ["new row violates row-level security policy", "envoi", /pas autorisé/],
      ["The object exceeded the maximum allowed size", "envoi", /trop volumineux/],
      ["mime type application/x is not supported", "envoi", /type de fichier n'est pas accepté/],
      ["Lecture du fichier impossible.", "lecture", /n'a pas pu être lu/],
      ["PickingInProgressException", "selection", /choix du fichier n'a pas pu s'ouvrir/],
      ["Fichier trop lourd : 10 Mo maximum.", "selection", /fichier trop lourd/],
      ["quelque chose d'imprévu", "enregistrement", /erreur inattendue/],
    ];
    for (const [brut, etape, attendu] of cas) {
      const e = classerErreur(new Error(brut), etape);
      const m = messageImport(e);
      expect(m.startsWith("Le document n'a pas pu être importé : ")).toBe(true);
      expect(m).toMatch(attendu);
      expect(m).toMatch(/\(Code : [a-z]+-[a-z]+\)/);
      // Jamais le texte technique brut de l'outil.
      if (!/lourd/.test(brut)) expect(m).not.toContain(brut);
    }
  });

  test("le journal ne contient AUCUNE donnée personnelle : ni nom de fichier, ni identifiant, ni e-mail, ni chemin", () => {
    const { classerErreur, entreeJournal, ajouterAuJournal } = logique();
    const brut = new Error(
      "Échec pour awa.kebe@gmail.com sur 6f1c2d3e-1111-4222-8333-444455556666/cvs/1734500000000.pdf (https://exemple.supabase.co/storage/v1/object/resumes/x) CV_Awa_Kebe.pdf"
    );
    const e = classerErreur(brut, "envoi");
    const entree = entreeJournal(e, brut, { type: "application/pdf", tailleOctets: 204800, dureeMs: 1234.6, plateforme: "ios 18.2" });
    const texte = JSON.stringify(entree);
    for (const interdit of ["awa.kebe", "gmail", "6f1c2d3e", "1734500000000", "supabase.co", "/cvs/"]) expect(texte).not.toContain(interdit);
    expect(Object.keys(entree).sort()).toEqual(["code", "date", "detail", "dureeMs", "etape", "plateforme", "tailleKo", "type"]);
    expect(entree.tailleKo).toBe(200);
    expect(entree.dureeMs).toBe(1235);
    expect(entree.type).toBe("application/pdf");
    // Un type MIME inventé ou contenant un nom est remplacé.
    expect(entreeJournal(e, brut, { type: "CV Awa.pdf" }).type).toBe("inconnu");
    // 20 entrées au plus, la plus récente d'abord.
    let j = [];
    for (let i = 0; i < 30; i++) j = ajouterAuJournal(j, { ...entree, dureeMs: i });
    expect(j).toHaveLength(20);
    expect(j[0].dureeMs).toBe(29);
  });
});

test.describe("Import de document : câblage dans l'application", () => {
  test("chaque étape de l'envoi est bornée par un délai", () => {
    const src = lire("mobile/src/lib/documents.ts");
    for (const etape of ["liste", "lecture", "envoi", "enregistrement"]) {
      expect(src).toMatch(new RegExp(`DELAIS_IMPORT_MS\\.${etape}`));
    }
    expect(src).toContain("avecDelai(fichierEnOctets(fichier.uri)");
    expect(src).toMatch(/avecDelai\(\s*supabase\.storage\.from\(BUCKET\)\.upload/);
    expect(src).toContain("lecteur.onabort");
    expect(src).toContain("verifierLimiteDocuments");
    expect(src).toMatch(/verifierLimiteDocuments[\s\S]*avecDelai\(chargerMesDocuments/);
  });

  test("le choix du fichier ne fait PAS tourner « Envoi en cours » : le voyant n'est allumé qu'après le choix", () => {
    const src = lire("mobile/src/components/FeuilleImportDocument.tsx");
    const iChoix = src.indexOf("await choisirFichierDocument(source)");
    const iOccupe = src.indexOf("setOccupe(true)");
    expect(iChoix).toBeGreaterThan(-1);
    expect(iOccupe).toBeGreaterThan(iChoix);
    expect(src.match(/setOccupe\(true\)/g)).toHaveLength(1);
    expect(src).toContain("finally {\n      setOccupe(false);");
  });

  test("sur iPhone, le sélecteur s'ouvre APRÈS la fermeture de la feuille (onDismiss + filet de sécurité)", () => {
    const src = lire("mobile/src/components/FeuilleImportDocument.tsx");
    expect(src).toContain("onDismiss={finDeFermeture}");
    expect(src).toContain("Platform.OS === 'ios'");
    expect(src).toContain("choixEnAttente");
    expect(src).toMatch(/setTimeout\(\(\) => \{[\s\S]*lancer\(s\)[\s\S]*700\)/);
  });

  test("une erreur affiche « Le document n'a pas pu être importé » avec Annuler et Réessayer, et est journalisée", () => {
    const src = lire("mobile/src/components/FeuilleImportDocument.tsx");
    expect(src).toContain("messageImport(erreur)");
    expect(src).toContain("text: 'Réessayer'");
    expect(src).toContain("text: 'Annuler'");
    expect(src).toContain("journaliserEchecImport(");
  });

  test("le journal reste sur le téléphone : aucun envoi réseau", () => {
    const src = lire("mobile/src/lib/journalImport.ts");
    expect(src).not.toMatch(/fetch\(|supabase|XMLHttpRequest|Sentry|Linking/);
    expect(src).toContain("AsyncStorage");
  });
});
