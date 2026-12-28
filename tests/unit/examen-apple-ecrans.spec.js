const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Préparation de l'examen Apple (28/12/2026) : version boutiques de l'iPhone.
 *  - aucun écran livré n'annonce une fonction « qui arrive » ;
 *  - aucun bouton ne mène à un écran retiré du paquet ;
 *  - aucun texte « Wave » visible, aucun paiement de bien numérique sur iPhone.
 */
const racine = path.join(__dirname, "../..");
const lire = (p) => fs.readFileSync(path.join(racine, p), "utf8").replace(/\r\n/g, "\n");
const retrait = () => require("../../mobile/retrait-boutique.js");
const sansCommentaires = (code) =>
  code
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((l) => !l.trim().startsWith("//"))
    .join("\n");

function fichiersLivres() {
  const { motifEcran, ECRANS_RETIRES, motifComposant } = retrait();
  const sortie = [];
  const marche = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) marche(p);
      else if (/\.tsx$/.test(e.name)) {
        if (ECRANS_RETIRES.some((r) => motifEcran(r).test(p)) || motifComposant.test(p)) continue;
        sortie.push(path.relative(racine, p).replace(/\\/g, "/"));
      }
    }
  };
  marche(path.join(racine, "mobile/src/app"));
  marche(path.join(racine, "mobile/src/components"));
  return sortie;
}

test.describe("Examen Apple : aucune fonction annoncée « bientôt » dans la version boutiques", () => {
  test("l'écran des rubriques « arrive dans une prochaine mise à jour » est retiré du paquet et ses liens ramènent à l'accueil", () => {
    expect(retrait().ECRANS_RETIRES).toContain("marketplace/rubrique/[cle]");
    const masques = lire("mobile/src/lib/ecransMasquesLogique.ts");
    expect(masques).toContain("'/marketplace/rubrique'");
    // Aucun bouton de l'application n'y mène.
    for (const f of fichiersLivres()) expect(lire(f), f).not.toMatch(/marketplace\/rubrique/);
  });

  test("aucun texte « bientôt / prochaine mise à jour » dans les écrans livrés, sauf l'assistant vocal fermé par l'interrupteur de la version boutiques", () => {
    const INTERDIT = /arrive bientôt|arrive dans une prochaine mise à jour|Bientôt disponible|bientôt disponible|prochaine mise à jour/;
    const trouves = fichiersLivres().filter((f) => INTERDIT.test(sansCommentaires(lire(f))));
    // Seules exceptions vérifiées : l'entrée « Assistant vocal » du bouton « + » (interrupteur feat_voice_assistant fermé d'office) et un commentaire du code HTML de la carte.
    expect(trouves.sort()).toEqual(["mobile/src/components/BoutonFlottantFacilite.tsx"]);
    const flottant = lire("mobile/src/components/BoutonFlottantFacilite.tsx");
    expect(flottant).toMatch(/Assistant vocal[^\n]*interrupteur: 'feat_voice_assistant'/);
    expect(lire("mobile/src/lib/featureFlagsLogique.ts")).toMatch(/RETIRES_BOUTIQUE[\s\S]*'feat_voice_assistant'/);
  });

  test("la ligne à interrupteur n'a plus de mode « Bientôt disponible »", () => {
    const c = sansCommentaires(lire("mobile/src/components/LigneMenu.tsx"));
    expect(c).not.toMatch(/bientot|Bientôt/);
  });

  test("« Mettre à jour avec un de mes CV » (qui mène au scanner retiré) n'est pas montré dans la version boutiques", () => {
    const c = lire("mobile/src/components/EcranRubriqueCv.tsx");
    expect(c).toContain("scanOuvert || !versionBoutique() ? (");
    expect(c).toContain("apparaîtront ici dès que vous aurez créé votre CV sur ffacilite.com");
    // Le scanner est bien retiré du paquet : sans ce garde-fou le bouton mènerait nulle part.
    expect(retrait().ECRANS_RETIRES).toContain("mon-profil/scanner-document");
  });
});

test.describe("Examen Apple : aucun paiement ni marque de paiement visible sur iPhone", () => {
  test("l'achat de bien numérique est refusé sur iOS quel que soit l'interrupteur", () => {
    const { achatNumeriqueAutorise, marqueurAgentUtilisateur } = require("../../mobile/src/lib/biensNumeriquesLogique");
    expect(achatNumeriqueAutorise("ios", true)).toBe(false);
    expect(achatNumeriqueAutorise("ios", false)).toBe(false);
    expect(achatNumeriqueAutorise("android", false)).toBe(false);
    expect(marqueurAgentUtilisateur("ios")).toBe("FaciliteApp/ios");
  });

  test("les interrupteurs de paiement sont fermés d'office dans la version boutiques, même pour un administrateur", () => {
    const f = require("../../mobile/src/lib/featureFlagsLogique");
    for (const id of ["feat_paiements_application", "nav_marketplace_livreur", "feat_marketplace_commandes", "feat_scanner_document", "feat_voice_assistant"]) {
      expect(f.RETIRES_BOUTIQUE, id).toContain(id);
    }
  });

  test("les écrans de paiement et de commande sont retirés du paquet", () => {
    for (const e of ["mon-profil/achat-cv-apercu", "mon-profil/achat-cv-payer", "marketplace/vendre/facturation", "marketplace/commandes", "marketplace/vendre/livreur"]) {
      expect(retrait().ECRANS_RETIRES, e).toContain(e);
    }
  });

  test("plus aucun texte « Wave » visible dans le menu ni dans les catégories de boutique", () => {
    const menu = lire("mobile/src/app/menu.tsx");
    expect(menu).not.toMatch(/sous: '[^']*Wave/);
    const cat = lire("mobile/src/lib/boutiqueCategories.ts");
    expect(cat).toContain("{ id: 'point_wave', label: \"Point de transfert d'argent\" }");
    // Aucun libellé visible ne contient « Wave » ou « Orange Money » dans les écrans livrés.
    // PaiementQr.tsx (QR Orange) n'est utilisé que par achat-cv-payer.tsx, écran RETIRÉ du paquet : il n'est pas livré (vérifié aussi dans le vrai paquet iPhone).
    const seulementParEcranRetire = (f) => f.endsWith("components/PaiementQr.tsx");
    const importeurs = fichiersLivres().filter((f) => /PaiementQr/.test(lire(f)) && !f.endsWith("components/PaiementQr.tsx"));
    expect(importeurs).toEqual([]);
    for (const f of fichiersLivres().filter((x) => !seulementParEcranRetire(x))) {
      const code = sansCommentaires(lire(f));
      expect(code, f).not.toMatch(/>[^<>{}]*\b(Wave|Orange Money)\b[^<>{}]*</);
    }
  });
});
