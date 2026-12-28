const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Documents du site (audit du 28/12/2026) : extension propre, nom de stockage nettoyé dans les routes de candidature, erreurs d'envoi et
 * d'enregistrement DITES au lieu d'être avalées. Doublures seulement : aucune base, aucun stockage.
 */
const lib = () => import("../../src/lib/documents/stockage.js");
const lire = (p) => fs.readFileSync(path.join(__dirname, "../..", p), "utf8").replace(/\r\n/g, "\n");

test.describe("extension : jamais le nom entier", () => {
  test("le type du fichier d'abord, puis la fin du nom ; vide si on ne sait pas", async () => {
    const { extensionSure } = await lib();
    expect(extensionSure("CV (1).pdf", "application/pdf")).toBe("pdf");
    expect(extensionSure("Mon CV", "application/pdf")).toBe("pdf"); // nom sans point : l'ancien code donnait « mon cv »
    expect(extensionSure("Mon CV (1)", "")).toBe("");
    expect(extensionSure("IMG_0001.HEIC", "image/jpeg")).toBe("jpg");
    expect(extensionSure("Lettre.DOCX", "application/octet-stream")).toBe("docx");
    expect(extensionSure("a.doc", "application/msword; charset=binary")).toBe("doc");
    expect(extensionSure("archive.tres-long-suffixe", undefined)).toBe("");
    expect(extensionSure(null, null)).toBe("");
  });

  test("l'ancienne méthode se trompait vraiment sur un nom sans point (preuve de l'écart)", () => {
    const ancienne = (nom) => nom.split(".").pop().toLowerCase();
    expect(ancienne("Mon CV")).toBe("mon cv");
  });
});

test.describe("nom pour une clé de stockage", () => {
  test("accents, espaces, parenthèses, apostrophes, barres : une clé propre, extension gardée, 80 caractères au plus", async () => {
    const { nomPourCle } = await lib();
    for (const nom of ["Mon CV d'été (1) – Éloïse.PDF", "CV (1).pdf", "re\u0301sume\u0301 final #2 [v3].pdf", "a/b\\c..pdf", "  espace .pdf", "日本語.pdf"]) {
      const propre = nomPourCle(nom);
      expect(propre).toMatch(/^[A-Za-z0-9][A-Za-z0-9._-]*$/);
      expect(propre.length).toBeLessThanOrEqual(80);
    }
    expect(nomPourCle("Éloïse CV (1).pdf")).toBe("Eloise_CV_1_.pdf");
    expect(nomPourCle("x".repeat(200) + ".pdf").endsWith(".pdf")).toBe(true);
    expect(nomPourCle("x".repeat(200) + ".pdf").length).toBe(80);
    expect(nomPourCle("")).toBe("fichier");
    expect(nomPourCle(null)).toBe("fichier");
  });
});

test.describe("messages d'erreur : la cause, sans donnée personnelle", () => {
  test("cause courte : e-mail, identifiant et adresse retirés, 80 caractères", async () => {
    const { causeCourte } = await lib();
    const c = causeCourte(new Error("Échec pour awa.kebe@gmail.com sur 6f1c2d3e-1111-4222-8333-444455556666 (https://exemple.supabase.co/x) " + "x".repeat(200)));
    expect(c.length).toBeLessThanOrEqual(80);
    for (const interdit of ["awa.kebe", "gmail", "6f1c2d3e", "supabase.co"]) expect(c).not.toContain(interdit);
  });

  test("envoi au stockage : la cause est dite et la copie de secours est expliquée", async () => {
    const { messageEnvoiFichierEchoue } = await lib();
    const m = messageEnvoiFichierEchoue({ message: "The object exceeded the maximum allowed size" });
    expect(m).toContain("n'a pas pu être envoyé au stockage");
    expect(m).toContain("cause : The object exceeded the maximum allowed size");
    expect(m).toContain("copie de secours");
  });

  test("enregistrement : quota, session, autre cause", async () => {
    const { messageEnregistrementEchoue } = await lib();
    expect(messageEnregistrementEchoue({ message: "Quota atteint : plus de 5 documents importés" })).toMatch(/Limite atteinte/);
    expect(messageEnregistrementEchoue({ message: "JWT expired" })).toMatch(/session a expiré/);
    expect(messageEnregistrementEchoue({ message: "boum" })).toContain("(cause : boum)");
    expect(messageEnregistrementEchoue(null)).toContain("(cause : inconnue)");
  });
});

test.describe("câblage dans le site", () => {
  test("les routes de candidature nettoient le nom d'origine dans la clé de stockage ; le nom reste dans le titre et l'e-mail", () => {
    const postuler = lire("src/app/api/postuler/route.js");
    expect(postuler).toContain("${user.id}/cvs/${timestamp}_${nomPourCle(cvFile.name)}");
    expect(postuler).not.toContain("${user.id}/cvs/${timestamp}_${cvFile.name}");
    expect(postuler).toContain("title: cvFile.name");
    const envoi = lire("src/app/api/send-application/route.js");
    expect(envoi).toContain("${user.id}/cvs/${Date.now()}_${nomPourCle(file.name)}");
    expect(envoi).not.toContain("${user.id}/cvs/${Date.now()}_${file.name}");
  });

  test("profil et importer-cv : plus de « split('.').pop() » pour l'extension", () => {
    const profil = lire("src/app/profil/page.js");
    const importer = lire("src/app/importer-cv/page.js");
    expect(profil).not.toContain("file.name.split('.').pop()");
    expect(importer).not.toContain('file.name.split(".").pop()');
    expect(profil.match(/extensionSure\(file\.name, file\.type\)/g)).toHaveLength(2);
    expect(importer).toContain("extensionSure(file.name, file.type)");
  });

  test("profil : l'échec d'envoi et l'échec d'enregistrement sont dits ; plus de faux document affiché après un échec", () => {
    const profil = lire("src/app/profil/page.js");
    expect(profil).toContain("triggerToast(messageEnvoiFichierEchoue(uploadError)");
    expect(profil).toContain("const { data: insertedDoc, error: insertError } = await supabase");
    expect(profil).toMatch(/if \(insertError\) \{[\s\S]*messageEnregistrementEchoue\(insertError\)[\s\S]*return;\s*\}/);
    // La limite de 5 documents du site (trigger) et la route de classification ne changent pas.
    expect(profil).toContain('fetch("/api/documents/classify"');
  });
});

test.describe("suppression d'un document : un échec est dit, la liste n'est pas modifiée", () => {
  test("handleDeleteDocument lit l'erreur de delete_own_resume et sort AVANT de toucher à la liste affichée", () => {
    const profil = lire("src/app/profil/page.js");
    const debut = profil.indexOf("const handleDeleteDocument");
    const fin = profil.indexOf("// Téléversement & Enregistrement du fichier CV");
    const corps = profil.slice(debut, fin);
    expect(corps).toContain('const { data: filePath, error: deleteError } = await supabase.rpc("delete_own_resume"');
    expect(corps).toContain("if (deleteError) throw deleteError;");
    // L'erreur est levée AVANT la mise à jour de la liste locale (sinon le document disparaît de l'écran alors qu'il existe encore).
    expect(corps.indexOf("if (deleteError) throw deleteError;")).toBeLessThan(corps.indexOf("setUserDocuments(updatedDocs)"));
    expect(corps).toContain("il est toujours dans votre liste");
  });

  test("l'ancienne version ignorait l'erreur (preuve de l'écart)", () => {
    const ancienne = 'const { data: filePath } = await supabase.rpc("delete_own_resume", { resume_id: docId });';
    expect(lire("src/app/profil/page.js")).not.toContain(ancienne);
  });
});
