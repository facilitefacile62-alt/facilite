const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Version envoyée à Google Play et à l'App Store (EXPO_PUBLIC_VERSION_BOUTIQUE=1) : les fonctions du tableau « Cachées » sont
 * retirées AU BUILD. Aucun réglage du serveur, aucun rôle (administrateur compris) ne peut les rouvrir.
 */
const APP = path.join(__dirname, "../../mobile");
const lire = (p) => fs.readFileSync(path.join(APP, p), "utf8").replace(/\r\n/g, "\n");
const retrait = require("../../mobile/retrait-boutique.js");
const flags = () => import("../../mobile/src/lib/featureFlagsLogique.ts");
const ecrans = () => import("../../mobile/src/lib/ecransMasquesLogique.ts");

const avecBoutique = async (actif, fn) => {
  const avant = process.env.EXPO_PUBLIC_VERSION_BOUTIQUE;
  if (actif) process.env.EXPO_PUBLIC_VERSION_BOUTIQUE = "1";
  else delete process.env.EXPO_PUBLIC_VERSION_BOUTIQUE;
  try {
    return await fn();
  } finally {
    if (avant === undefined) delete process.env.EXPO_PUBLIC_VERSION_BOUTIQUE;
    else process.env.EXPO_PUBLIC_VERSION_BOUTIQUE = avant;
  }
};
// "src/app/(auth)/register" -> "/register" ; "marketplace/suivi/[id]" -> "/marketplace/suivi/abc"
const chemin = (fichier) => "/" + fichier.replace(/\([^)]*\)\//g, "").replace("[id]", "abc");

// Tous les interrupteurs ouverts pour tout le monde : le cas le plus favorable.
const toutOuvert = (PAR_DEFAUT) =>
  Object.fromEntries(Object.keys(PAR_DEFAUT).map((id) => [id, { enabled: true, roles: { user: true, recruiter: true, visitor: true } }]));

test.describe("Version boutiques : retrait au build", () => {
  test("sans la variable, rien ne change", async () => {
    const { fonctionnaliteAutorisee, RETIRES_BOUTIQUE, PAR_DEFAUT } = await flags();
    const { interrupteursEcran, interrupteursPageSite } = await ecrans();
    await avecBoutique(false, () => {
      for (const id of RETIRES_BOUTIQUE) expect(fonctionnaliteAutorisee(id, "admin", PAR_DEFAUT), id).toBe(true);
      expect(interrupteursEcran("/marketplace/commandes")).toEqual([]);
      expect(interrupteursEcran("/web/recruteur")).toEqual([]);
      expect(interrupteursPageSite("https://ffacilite.com/admin")).toEqual([]);
      const config = { resolver: { blockList: [] } };
      expect(retrait.appliquerRetrait(config, APP).resolver).toEqual({ blockList: [] });
    });
  });

  test("avec la variable, tout est fermé, même interrupteur ouvert et même pour l'administrateur", async () => {
    const { fonctionnaliteAutorisee, RETIRES_BOUTIQUE, PAR_DEFAUT } = await flags();
    await avecBoutique(true, () => {
      for (const role of ["admin", "recruiter", "user", "visitor"]) {
        for (const id of RETIRES_BOUTIQUE) expect(fonctionnaliteAutorisee(id, role, toutOuvert(PAR_DEFAUT)), `${id} (${role})`).toBe(false);
      }
      for (const id of ["nav_offres", "nav_messagerie", "nav_marketplace", "nav_plus_recrutement_spontane", "nav_plus_concours", "nav_plus_depots"]) {
        expect(fonctionnaliteAutorisee(id, "user", toutOuvert(PAR_DEFAUT)), id).toBe(true);
      }
    });
  });

  test("chaque écran retiré existe, et un lien direct vers lui ramène à l'accueil", async () => {
    const { interrupteursEcran } = await ecrans();
    const { RETIRES_BOUTIQUE } = await flags();
    await avecBoutique(true, () => {
      for (const ecran of retrait.ECRANS_RETIRES) {
        expect(fs.existsSync(path.join(APP, "src/app", `${ecran}.tsx`)), ecran).toBe(true);
        const requis = interrupteursEcran(chemin(ecran));
        expect(requis.some((id) => RETIRES_BOUTIQUE.includes(id)), `${ecran} : ${requis}`).toBe(true);
      }
      for (const garde of ["/", "/offres", "/offre/abc", "/messages", "/chat/abc", "/profil", "/marketplace", "/marketplace/abc", "/marketplace/vendre/publier", "/onboarding/document"]) {
        expect(interrupteursEcran(garde), garde).toEqual([]);
      }
    });
  });

  test("seules les pages du site qu'un bouton visible ouvre restent atteignables", async () => {
    const { interrupteursEcran, interrupteursPageSite, PAGES_WEB_BOUTIQUE } = await ecrans();
    const cles = [...lire("src/lib/webEcrans.ts").matchAll(/^ {2}'?([a-z-]+)'?: (?:protege\(|\{)/gm)].map((m) => m[1]);
    expect(cles.length).toBeGreaterThan(20);
    for (const cle of PAGES_WEB_BOUTIQUE) expect(cles, cle).toContain(cle);
    await avecBoutique(true, () => {
      for (const cle of cles) expect(interrupteursEcran(`/web/${cle}`).includes("app_hors_boutique"), cle).toBe(!PAGES_WEB_BOUTIQUE.includes(cle));
      for (const url of ["/creer-cv", "/importer-cv", "/admin", "/recruteur", "/register"]) {
        expect(interrupteursPageSite(`https://ffacilite.com${url}`), url).toContain("app_hors_boutique");
      }
      expect(interrupteursPageSite("https://ffacilite.com/faq")).toEqual([]);
    });

    // Un nouveau bouton vers une page du site doit être décidé : ajouté à la liste, ou retiré.
    const RETIREES_AVEC_LEUR_BOUTON = ["formations", "boite-a-idees", "importer-cv", "creer-cv", "modeles", "fonctionnalites"];
    const ouvertes = new Set();
    const parcourir = (dossier) => {
      for (const e of fs.readdirSync(path.join(APP, dossier), { withFileTypes: true })) {
        if (e.isDirectory()) parcourir(`${dossier}/${e.name}`);
        else if (/\.tsx?$/.test(e.name) && !/ecransMasquesLogique/.test(e.name)) {
          for (const m of lire(`${dossier}/${e.name}`).matchAll(/['"`]\/web\/([a-z][a-z-]+)/g)) ouvertes.add(m[1]);
        }
      }
    };
    parcourir("src");
    expect([...ouvertes].filter((c) => !PAGES_WEB_BOUTIQUE.includes(c) && !RETIREES_AVEC_LEUR_BOUTON.includes(c))).toEqual([]);
  });

  test("les motifs de Metro visent les écrans retirés et eux seuls", () => {
    const vise = (p) => retrait.ECRANS_RETIRES.some((e) => retrait.motifEcran(e).test(p));
    expect(vise("C:\\x\\mobile\\src\\app\\marketplace\\suivi\\[id].tsx")).toBe(true);
    expect(vise("/x/mobile/src/app/(auth)/register.tsx")).toBe(true);
    for (const garde of ["/x/mobile/src/app/marketplace/[id].tsx", "/x/mobile/src/app/marketplace/vendre/publier.tsx", "/x/mobile/src/app/onboarding/document.tsx"]) {
      expect(vise(garde), garde).toBe(false);
    }
  });

  test("chaque bloc remplacé n'a qu'un export par défaut (le composant vide convient)", () => {
    for (const bloc of retrait.COMPOSANTS_VIDES) {
      const src = lire(`src/components/${bloc}.tsx`);
      const exports_ = [...src.matchAll(/^export (?!type |interface )(\w+)/gm)].map((m) => m[1]);
      expect(exports_, bloc).toEqual(["default"]);
    }
  });

  test("la variable est posée sur les trois profils de build, et Metro applique le retrait", () => {
    const profils = JSON.parse(lire("eas.json")).build;
    for (const nom of ["preview", "testflight", "production"]) expect(profils[nom].env.EXPO_PUBLIC_VERSION_BOUTIQUE === "1", nom).toBe(true);
    expect(lire("metro.config.js")).toContain("appliquerRetrait(withNativeWind(");
    const profil = lire("src/app/(tabs)/profil.tsx");
    expect(profil).toContain("!achatsNumeriquesAutorises && modelesDocumentsOuverts");
    expect(profil).toMatch(/import \{[^}]*\buseFonctionnalite\b[^}]*\} from '@\/lib\/featureFlags';/);
  });
});
