const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Avant la soumission à l'App Store (règle 2.1 « application complète ») : aucun écran visible n'annonce une fonction « qui arrive bientôt » et aucun lien ne mène
 * à une page inexistante. Les écrans fermés par un interrupteur serveur (Extracteur, assistant vocal, livreurs) ne sont pas visibles et ne sont pas listés ici.
 */
const lire = (p) => fs.readFileSync(path.join(__dirname, "../..", p), "utf8").replace(/\r\n/g, "\n");
const INTERDIT = /arrive bientôt|arrive dans une prochaine mise à jour|Bientôt disponible|prochaine mise à jour|changement bientôt|Cette page arrive/i;

const ECRANS_VISIBLES = [
  "mobile/src/components/EcranConnexion.tsx",
  "mobile/src/components/EcranConnexionRefonte.tsx",
  "mobile/src/app/mon-profil/confidentialite.tsx",
  "mobile/src/app/(tabs)/messages.tsx",
  "mobile/src/app/marketplace/messages.tsx",
  "mobile/src/app/marketplace/reglages.tsx",
  "mobile/src/app/aide-video.tsx",
  "mobile/src/components/EcranInformationsCompte.tsx",
];

test.describe("aucun « bientôt » dans les écrans visibles", () => {
  for (const f of ECRANS_VISIBLES) {
    test(f, () => {
      const code = lire(f)
        .split("\n")
        .filter((l) => !l.trim().startsWith("//") && !l.trim().startsWith("*") && !l.trim().startsWith("/*") && !l.trim().startsWith("{/*"))
        .join("\n");
      expect(code).not.toMatch(INTERDIT);
    });
  }

  test("les pieds de page de connexion ne proposent plus « Mentions légales » (aucune page de ce nom sur le site) mais gardent CGU et Confidentialité", () => {
    for (const f of ["mobile/src/components/EcranConnexion.tsx", "mobile/src/components/EcranConnexionRefonte.tsx"]) {
      const c = lire(f);
      expect(c, f).not.toContain(">Mentions légales<");
      expect(c, f).toContain("ouvrir('/conditions')");
      expect(c, f).toContain("ouvrir('/politique-de-confidentialite')");
      expect(c, f).not.toMatch(/import \{ Alert,/);
    }
    expect(lire("mobile/src/app/mon-profil/confidentialite.tsx")).not.toContain(">Mentions légales<");
  });

  test("les pages du site que l'application ouvre existent", () => {
    for (const d of ["conditions", "politique-de-confidentialite", "confidentialite", "conditions-utilisation", "suppression-compte"]) {
      expect(fs.existsSync(path.join(__dirname, "../../src/app", d, "page.js")), d).toBe(true);
    }
  });

  test("les filtres de messages sont tous câblés : plus de puce qui annonce qu'elle arrive", () => {
    const m = lire("mobile/src/app/(tabs)/messages.tsx");
    expect(m).not.toContain("cablee: false");
    expect(m).toContain("onPress={() => setPuceActive(puce.id)}");
  });
});
