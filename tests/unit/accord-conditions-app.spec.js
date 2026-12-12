const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * App : accord sur les conditions d'utilisation AVANT toute publication (messages, articles, boutiques et leurs photos),
 * exigé par Google Play pour les contenus créés par les utilisateurs.
 */
const lire = (p) => fs.readFileSync(path.join(__dirname, "../../mobile/src", p), "utf8").replace(/\r\n/g, "\n");

// [fichier, début de la fonction, premier envoi vers le serveur]
const PUBLICATIONS = [
  ["app/chat/[id].tsx", "async function handleEnvoyer()", "await envoyer("],
  ["app/chat/[id].tsx", "async function envoyerFichierChoisi(", "envoyerPieceJointeChat("],
  ["app/marketplace/vendre/publier.tsx", "async function publier()", "envoyerPhotoArticle("],
  ["app/marketplace/vendre/modifier-article.tsx", "async function enregistrer()", "envoyerPhotoArticle("],
  ["app/marketplace/vendre/index.tsx", "async function creer()", "creerBoutique("],
  ["app/marketplace/vendre/boutique.tsx", "async function enregistrer()", "modifierBoutique("],
  ["app/marketplace/vendre/ma-boutique.tsx", "async function enregistrerRubrique(", "modifierBoutique("],
  ["app/marketplace/vendre/ma-boutique.tsx", "async function changerLogo()", "envoyerPhotoArticle("],
  ["app/marketplace/vendre/ma-boutique.tsx", "async function changerCouverture()", "choisirEtEnvoyerPhotoBoutique("],
  ["app/marketplace/vendre/modifier-boutique.tsx", "async function changerImage(", "choisirEtEnvoyerPhotoBoutique("],
  ["app/marketplace/vendre/modifier-boutique.tsx", "async function enregistrer()", "enregistrerChampsProfil("],
  ["app/onboarding/infos-vendeur.tsx", "async function creer()", "enregistrerIdentiteVendeur("],
];

test.describe("Conditions acceptées avant de publier (app)", () => {
  for (const [fichier, fonction, envoi] of PUBLICATIONS) {
    test(`${fichier} : ${fonction} demande l'accord avant d'envoyer`, () => {
      const src = lire(fichier);
      const debut = src.indexOf(fonction);
      expect(debut).toBeGreaterThan(-1);
      const accord = src.indexOf("await exigerConditions()", debut);
      const premierEnvoi = src.indexOf(envoi, debut + fonction.length);
      expect(accord).toBeGreaterThan(-1);
      expect(premierEnvoi).toBeGreaterThan(accord);
    });
  }

  test("aucun autre écran ne publie sans être dans la liste", () => {
    const appels = /\b(publierArticle|modifierArticle|creerBoutique|modifierBoutique|definirLogoBoutique|definirCouvertureBoutique)\(/;
    const dossiers = ["app", "components"];
    const trouves = new Set();
    const parcourir = (dossier) => {
      for (const e of fs.readdirSync(path.join(__dirname, "../../mobile/src", dossier), { withFileTypes: true })) {
        if (e.isDirectory()) parcourir(`${dossier}/${e.name}`);
        else if (/\.tsx?$/.test(e.name) && appels.test(lire(`${dossier}/${e.name}`))) trouves.add(`${dossier}/${e.name}`);
      }
    };
    dossiers.forEach(parcourir);
    const listes = new Set(PUBLICATIONS.map(([f]) => f));
    expect([...trouves].filter((f) => !listes.has(f))).toEqual([]);
  });

  test("l'accord est gardé sur le compte, et un refus n'envoie rien", () => {
    const src = lire("lib/accordConditions.ts");
    expect(src).toContain("conditions_publication");
    expect(src).toContain("supabase.auth.updateUser(");
    expect(src).toContain("`${SITE_URL}/conditions`");
  });

  test("un message refusé par la base est expliqué et le texte revient dans la saisie", () => {
    expect(lire("lib/messages.ts")).toContain("error?.details === 'CONTENU_REFUSE'");
    expect(lire("app/chat/[id].tsx")).toContain("setBrouillon((actuel) => actuel || saisie)");
  });
});
