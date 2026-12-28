const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Documents (audit du 28/12/2026) : liste, ouvrir, télécharger, supprimer, joindre à une candidature ou à un e-mail.
 * Chaque opération a un délai maximum, une phrase claire en français et la vraie cause courte (sans donnée personnelle).
 * Tout tourne sur des DOUBLURES : aucun compte réel, aucune écriture en production.
 */
const lire = (p) => fs.readFileSync(path.join(__dirname, "../..", p), "utf8").replace(/\r\n/g, "\n");
const sansCommentaires = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const op = () => require("../../mobile/src/lib/documentsOperationsLogique");
const flux = () => require("../../mobile/src/lib/importDocumentFlux");
const jamais = () => new Promise(() => {});
const echec = (p) => p.then(() => null, (e) => e);

test.describe("délais : plus jamais d'attente sans fin", () => {
  test("une opération qui ne répond jamais finit par « <opération>-delai » avec la phrase de son opération", async () => {
    const { avecDelaiDocument, ErreurDocument } = op();
    const cas = [
      ["liste", "La liste de vos documents n'a pas pu être chargée : "],
      ["ouverture", "Le document n'a pas pu être ouvert : "],
      ["telechargement", "Le document n'a pas pu être téléchargé : "],
      ["suppression", "Le document n'a pas pu être supprimé : "],
      ["candidature", "La candidature n'a pas pu être envoyée : "],
      ["piece-jointe", "Le fichier n'a pas pu être joint : "],
    ];
    for (const [operation, debut] of cas) {
      const e = await echec(avecDelaiDocument(jamais(), 40, operation));
      expect(e).toBeInstanceOf(ErreurDocument);
      expect(e.code).toBe(`${operation}-delai`);
      expect(e.message.startsWith(debut)).toBe(true);
      expect(e.message).toContain(`(Code : ${operation}-delai)`);
    }
  });

  test("les délais existent pour chaque opération et la candidature a le plus long (2 min)", () => {
    const { DELAIS_OPERATION_MS } = op();
    expect(Object.keys(DELAIS_OPERATION_MS).sort()).toEqual(["analyse", "candidature", "liste", "ouverture", "piece-jointe", "suppression", "telechargement"]);
    for (const v of Object.values(DELAIS_OPERATION_MS)) expect(v).toBeGreaterThan(0);
    expect(DELAIS_OPERATION_MS.candidature).toBe(120_000);
    expect(DELAIS_OPERATION_MS["piece-jointe"]).toBe(45_000);
    expect(DELAIS_OPERATION_MS.analyse).toBe(90_000);
    expect(DELAIS_OPERATION_MS.liste).toBeLessThanOrEqual(30_000);
  });

  test("avecAnnulation : à l'échéance le signal est ANNULÉ (la lecture s'arrête) et l'erreur est « délai »", async () => {
    const { avecAnnulation } = op();
    let signalVu;
    const e = await echec(avecAnnulation(40, "piece-jointe", (signal) => ((signalVu = signal), jamais())));
    expect(e.code).toBe("piece-jointe-delai");
    expect(e.message).toMatch(/iCloud/);
    expect(e.message).toMatch(/application Fichiers/);
    expect(signalVu.aborted).toBe(true);
  });

  test("un travail qui finit à temps rend son résultat, sans annulation ; une erreur est classée", async () => {
    const { avecAnnulation } = op();
    let signalVu;
    expect(await avecAnnulation(500, "liste", (s) => ((signalVu = s), Promise.resolve(42)))).toBe(42);
    expect(signalVu.aborted).toBe(false);
    const e = await echec(avecAnnulation(500, "liste", () => Promise.reject(new Error("Network request failed"))));
    expect(e.code).toBe("liste-reseau");
    const e2 = await echec(avecAnnulation(500, "liste", () => { throw new Error("boum synchrone"); }));
    expect(e2.code).toBe("liste-inconnue");
  });

  test("un travail qui échoue APRÈS l'échéance n'écrase pas l'erreur « délai » (pas de double résultat)", async () => {
    const { avecAnnulation } = op();
    const e = await echec(avecAnnulation(30, "suppression", () => new Promise((_, rej) => setTimeout(() => rej(new Error("tard")), 80))));
    expect(e.code).toBe("suppression-delai");
    await new Promise((r) => setTimeout(r, 120)); // laisse le rejet tardif passer : aucune exception non gérée
  });
});

test.describe("la vraie cause, courte, sans donnée personnelle", () => {
  test("réseau, session, fichier absent, droits, taille, serveur, inconnu : chacun a son code et sa phrase, jamais le texte brut seul", () => {
    const { classerErreurDocument } = op();
    const cas = [
      ["Network request failed", "reseau", /pas de connexion internet/],
      ["JWT expired", "session", /session a expiré/],
      ["Object not found", "introuvable", /n'existe plus sur nos serveurs/],
      ["new row violates row-level security policy", "droits", /n'est pas autorisé/],
      ["The object exceeded the maximum allowed size", "taille", /trop volumineux/],
      ["502 Bad Gateway", "serveur", /ne répond pas pour le moment/],
      ["Lecture du fichier impossible.", "lecture", /n'a pas pu être lu/],
      ["quelque chose d'imprévu", "inconnue", /erreur inattendue/],
    ];
    for (const operation of ["liste", "ouverture", "telechargement", "suppression", "candidature", "piece-jointe"]) {
      for (const [brut, suffixe, motif] of cas) {
        const e = classerErreurDocument(new Error(brut), operation);
        expect(e.code).toBe(`${operation}-${suffixe}`);
        expect(e.message).toMatch(motif);
        expect(e.message).toMatch(/\(Code : [a-z-]+ · cause : [^)]+\)/);
        expect(e.raison).not.toContain(brut);
      }
    }
  });

  test("la cause affichée tient en 80 caractères et ne contient ni e-mail, ni identifiant, ni chemin, ni adresse", () => {
    const { classerErreurDocument } = op();
    const e = classerErreurDocument(
      new Error("Échec pour awa.kebe@gmail.com sur 6f1c2d3e-1111-4222-8333-444455556666/cvs/1734500000000_CV_Awa.pdf https://exemple.supabase.co/storage/v1/object/resumes/x " + "x".repeat(200)),
      "ouverture"
    );
    expect(e.detail.length).toBeLessThanOrEqual(80);
    for (const interdit of ["awa.kebe", "gmail", "6f1c2d3e", "1734500000000", "supabase.co", "/cvs/"]) expect(e.message).not.toContain(interdit);
  });

  test("erreur du sélecteur de fichiers (ErreurImport) : son code et sa phrase sont repris tels quels", () => {
    const { classerErreurDocument } = op();
    const { ErreurImport } = require("../../mobile/src/lib/importDocumentLogique");
    const e = classerErreurDocument(new ErreurImport("selection", "selection-type", "ce type de fichier n'est pas accepté ici (PDF ou Word).", "extension .png"), "piece-jointe");
    expect(e.code).toBe("selection-type");
    expect(e.message).toBe("Le fichier n'a pas pu être joint : ce type de fichier n'est pas accepté ici (PDF ou Word).\n\n(Code : selection-type · cause : extension .png)");
  });

  test("réponse d'erreur de la route du site : le message français du serveur est gardé, avec le code HTTP", () => {
    const { erreurServeurCandidature } = op();
    const a = erreurServeurCandidature(422, { success: false, error: "Vous avez déjà postulé à cette offre." });
    expect(a.code).toBe("candidature-serveur");
    expect(a.message).toContain("Vous avez déjà postulé à cette offre");
    expect(a.message).toContain("cause : HTTP 422");
    const b = erreurServeurCandidature(400, { error: { message: "CV manquant." } });
    expect(b.message).toContain("CV manquant");
    const c = erreurServeurCandidature(500, null);
    expect(c.message).toContain("Une erreur est survenue lors de l'envoi");
    expect(c.message).toContain("HTTP 500");
  });
});

test.describe("sélecteur de fichiers d'une candidature : PDF ou Word seulement, contrôlé par l'application", () => {
  const options = { types: ["application/pdf"], extensions: ["pdf", "doc", "docx"], libelle: "PDF ou Word" };
  const un = (name, mimeType, size = 1000) => async () => ({ canceled: false, assets: [{ uri: "file:///x", name, mimeType, size }] });

  test("PDF et Word passent ; une photo est refusée avec « selection-type » ; annulation = null", async () => {
    const { choisirDansFichiers } = flux();
    expect((await choisirDansFichiers(un("CV (1).pdf", "application/pdf"), options)).name).toBe("CV (1).pdf");
    expect((await choisirDansFichiers(un("lettre.docx", ""), options)).name).toBe("lettre.docx");
    const e = await echec(choisirDansFichiers(un("photo.png", "image/png"), options));
    expect(e.code).toBe("selection-type");
    expect(e.message).toMatch(/PDF ou Word/);
    expect(await choisirDansFichiers(async () => ({ canceled: true }), options)).toBeNull();
  });

  test("si iOS refuse la liste, repli sur « tous les types » MAIS l'extension reste contrôlée", async () => {
    const { choisirDansFichiers } = flux();
    const essais = [];
    const ouvrir = async (types) => {
      essais.push(types);
      if (Array.isArray(types)) throw new Error("Invalid UTI");
      return { canceled: false, assets: [{ uri: "file:///x", name: "film.pdf.exe", mimeType: "application/x-msdownload", size: 10 }] };
    };
    const e = await echec(choisirDansFichiers(ouvrir, options));
    expect(essais).toEqual([options.types, "*/*"]);
    expect(e.code).toBe("selection-type");
  });

  test("sans option, le comportement de l'import du profil ne change pas (PDF, Word, photos)", async () => {
    const { choisirDansFichiers } = flux();
    expect((await choisirDansFichiers(un("photo.heic", "image/heic"))).name).toBe("photo.heic");
  });
});

test.describe("câblage dans l'application", () => {
  test("Profil : liste bornée + Réessayer, ouverture/téléchargement/suppression bornés avec la vraie cause, un seul geste à la fois", () => {
    const src = lire("mobile/src/app/(tabs)/profil.tsx");
    expect(src).toContain("chargerMesDocumentsBorne(userId)");
    expect(src).not.toMatch(/\bchargerMesDocuments\(userId\)/);
    expect(src).toContain("setTentative((n) => n + 1)");
    expect(src).toContain("}, [userId, tentative])");
    expect(src).toContain("classerErreurDocument(e, 'liste').message");
    expect(src).toContain("t('Réessayer')");
    expect(src).toContain("urlSigneeDocument(d.chemin, operation)");
    expect(src).not.toMatch(/\burlDocument\(d\.chemin\)/);
    expect(src).toContain("if (actionRef.current) return;");
    expect(src).toContain("classerErreurDocument(e, 'suppression').message");
    expect(src).not.toMatch(/Alert\.alert\('Suppression impossible', e\.message\)/);
    expect(src).not.toMatch(/Linking\.openURL\(url\)\.catch\(\(\) => Alert/); // plus d'alerte vague : l'erreur est classée avec un code
  });

  test("documents.ts : la suppression est bornée, l'URL signée dit pourquoi elle échoue, la liste a sa version bornée", () => {
    const src = lire("mobile/src/lib/documents.ts");
    expect(src).toMatch(/export function supprimerDocument\(id: string\): Promise<void> \{\s*return avecDelaiDocument\(supprimerDocumentSansDelai\(id\), DELAIS_OPERATION_MS\.suppression, 'suppression'\)/);
    expect(src).toContain("export async function urlSigneeDocument(");
    expect(src).toContain("-sans-fichier");
    expect(src).toContain("export function chargerMesDocumentsBorne(");
    expect(src).toContain("DELAIS_OPERATION_MS[operation]");
  });

  test("visionneuse : cercle de chargement, erreurs de la WebView et de l'image, délai de 30 s, Réessayer, téléchargement sans erreur avalée", () => {
    const src = lire("mobile/src/app/document.tsx");
    for (const motif of ["onError=", "onHttpError=", "onLoad={() => setCharge(true)}", "DELAI_AFFICHAGE_MS = 30_000", "ouverture-delai", "Réessayer", "Ouvrir dans le navigateur", "<ActivityIndicator"]) {
      expect(src).toContain(motif);
    }
    expect(src).not.toContain("Linking.openURL(lien).catch(() => {})");
    expect(src).toContain("Alert.alert(\n        'Téléchargement impossible'");
  });

  test("aperçu : une signature qui échoue ne laisse pas de promesse rejetée sans traitement", () => {
    const src = lire("mobile/src/components/ApercuDocument.tsx");
    expect(src).toMatch(/urlDocument\(document\.chemin\)[\s\S]*\.catch\(\(\) => \{\}\)/);
  });

  test("candidature : sélecteur durci, lecture 45 s annulable, envoi 2 min annulable, erreurs classées ; plus de lecture ni d'envoi sans délai", () => {
    const src = sansCommentaires(lire("mobile/src/lib/candidature.ts"));
    expect(src).toContain("choisirDansFichiers(");
    expect(src).toContain("extensions: ['pdf', 'doc', 'docx']");
    expect(src).toMatch(/avecAnnulation\(DELAIS_OPERATION_MS\['piece-jointe'\], 'piece-jointe', \(signal\) => ajouterFichier\(formData, 'cvFiles', f, signal\)\)/);
    expect(src).toMatch(/avecAnnulation\(DELAIS_OPERATION_MS\.candidature, 'candidature', async \(signal\) => \{[\s\S]*fetch\([^)]*\/api\/postuler[\s\S]*signal,/);
    expect(src).toContain("throw erreurServeurCandidature(reponse.status, resultat)");
    expect(src).not.toContain("getDocumentAsync({\n    type: [");
  });

  test("e-mail : mêmes garanties (sélecteur durci, lecture annulable, envoi borné, message du serveur gardé avec son code)", () => {
    const src = sansCommentaires(lire("mobile/src/lib/envoiEmail.ts"));
    expect(src).toContain("choisirDansFichiers(");
    expect(src).toMatch(/avecAnnulation\(DELAIS_OPERATION_MS\['piece-jointe'\], 'piece-jointe', \(signal\) => ajouterFichier\(formData, 'pieces', f, signal\)\)/);
    expect(src).toMatch(/avecAnnulation\(DELAIS_OPERATION_MS\.candidature, 'candidature', async \(signal\) => \{[\s\S]*\/api\/envoyer-email[\s\S]*signal,/);
    expect(src).toContain("L'e-mail n'a pas pu être envoyé :");
  });

  test("fichierFormData : la lecture accepte un signal d'annulation ; messagerie : lecture et envoi bornés", () => {
    expect(lire("mobile/src/lib/fichierFormData.ts")).toContain("signal?: AbortSignal");
    const chat = sansCommentaires(lire("mobile/src/lib/chatAttachments.ts"));
    expect(chat).toContain("avecAnnulation(DELAIS_OPERATION_MS['piece-jointe'], 'piece-jointe'");
    expect(chat).toContain("avecAnnulation(DELAIS_OPERATION_MS.candidature, 'piece-jointe'");
    expect(chat).not.toMatch(/await fetch\(uri\);/);
  });

  test("les écrans de candidature et d'e-mail affichent e.message, qui est déjà la phrase finale avec le code", () => {
    expect(lire("mobile/src/components/CandidatureRapide.tsx")).toContain("setErreur(e instanceof Error ? e.message");
    expect(lire("mobile/src/components/EcrireEmailPage.tsx")).toContain("setErreur(e instanceof Error ? e.message");
  });
});
