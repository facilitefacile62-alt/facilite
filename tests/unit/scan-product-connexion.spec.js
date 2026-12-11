const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Décision du 11/12/2026 : /api/marketplace/scan-product EXIGE une connexion (chaque analyse d'image coûte un appel IA payant). Un visiteur sans compte ne
 * pouvait pas être compté par le quota de 3 par jour et par compte, et les deux recherches par photo des acheteurs (barre du Header, carte des boutiques)
 * n'envoyaient jamais le jeton, même pour un compte connecté. La fonction reste fermée (interrupteur feat_marketplace_ia) : ce correctif ne la rouvre pas.
 */
const racine = path.join(__dirname, "../..");
const lire = (p) => fs.readFileSync(path.join(racine, p), "utf8").replace(/\r\n/g, "\n");
const lib = () => import("../../src/lib/recherchePhoto.js");

/** Faux fetch : mémorise l'appel et renvoie la réponse programmée. */
function fauxFetch(status, corps) {
  const appels = [];
  const fn = async (url, init) => {
    appels.push({ url, init });
    return {
      status,
      ok: status >= 200 && status < 300,
      json: async () => {
        if (corps === undefined) throw new Error("pas de JSON");
        return corps;
      },
    };
  };
  fn.appels = appels;
  return fn;
}
const photo = () => new Blob([new Uint8Array([1, 2, 3])], { type: "image/jpeg" });

test.describe("recherche par photo : le module partagé", () => {
  test("le message demandé est exact", async () => {
    const m = await lib();
    expect(m.MESSAGE_CONNEXION_RECHERCHE_PHOTO).toBe("Connectez-vous pour rechercher par photo");
  });

  test("visiteur (aucun jeton) : message de connexion et AUCUN appel réseau", async () => {
    const m = await lib();
    for (const jeton of [null, undefined, ""]) {
      const f = fauxFetch(200, { success: true });
      const r = await m.analyserPhotoRecherche(photo(), jeton, f);
      expect(r).toEqual({ statut: "connexion", message: "Connectez-vous pour rechercher par photo" });
      expect(f.appels.length).toBe(0);
    }
  });

  test("compte connecté : le jeton part dans l'en-tête Authorization, l'image dans le champ « image »", async () => {
    const m = await lib();
    const f = fauxFetch(200, { success: true, analyse_ia: true, data: { titre: "Sac" } });
    const r = await m.analyserPhotoRecherche(photo(), "jeton-de-test", f);
    expect(f.appels.length).toBe(1);
    expect(f.appels[0].url).toBe("/api/marketplace/scan-product");
    expect(f.appels[0].init.method).toBe("POST");
    expect(f.appels[0].init.headers.Authorization).toBe("Bearer jeton-de-test");
    expect(f.appels[0].init.body.get("image")).toBeTruthy();
    expect(r.statut).toBe("ok");
    expect(r.json.data.titre).toBe("Sac");
  });

  test("401 du serveur (session expirée) : même message de connexion", async () => {
    const m = await lib();
    const r = await m.analyserPhotoRecherche(photo(), "jeton-expire", fauxFetch(401, { error: "Session invalide ou expirée." }));
    expect(r).toEqual({ statut: "connexion", message: "Connectez-vous pour rechercher par photo" });
  });

  test("429 : le message de limite du serveur est repris ; sans message, un texte de repli", async () => {
    const m = await lib();
    const a = await m.analyserPhotoRecherche(photo(), "j", fauxFetch(429, { message: "Limite atteinte, revenez demain." }));
    expect(a).toEqual({ statut: "quota", message: "Limite atteinte, revenez demain." });
    const b = await m.analyserPhotoRecherche(photo(), "j", fauxFetch(429));
    expect(b.statut).toBe("quota");
    expect(b.message).toBe(m.MESSAGE_QUOTA_RECHERCHE_PHOTO);
  });

  test("IA en pause (403) ou erreur serveur : « ok » avec un json nul, comme avant (les écrans affichent « indisponible »)", async () => {
    const m = await lib();
    for (const status of [403, 500]) {
      const r = await m.analyserPhotoRecherche(photo(), "j", fauxFetch(status, { error: "x" }));
      expect(r).toEqual({ statut: "ok", json: null });
    }
  });
});

test.describe("scan-product : les trois appelants envoient le jeton", () => {
  test("la route exige la connexion avant tout appel IA et reste derrière l'interrupteur d'IA en pause", () => {
    const r = lire("src/app/api/marketplace/scan-product/route.js");
    expect(r).toContain("await requireUser(req)");
    expect(r).toContain("if (authError) return authError;");
    expect(r.indexOf("refuserSiIaEnPause(req)")).toBeGreaterThan(-1);
    expect(r.indexOf("refuserSiIaEnPause(req)")).toBeLessThan(r.indexOf("await requireUser(req)"));
    expect(r.indexOf("await requireUser(req)")).toBeLessThan(r.indexOf("analyserAvecGeminiVision(base64Image"));
  });

  for (const fichier of ["src/components/Header.jsx", "src/components/GlobeExplorateurBoutiques.jsx"]) {
    test(`${fichier} : passe par le module partagé, plus aucun appel direct sans jeton`, () => {
      const s = lire(fichier);
      expect(s).toContain('from "@/lib/recherchePhoto"');
      expect(s).toContain("analyserPhotoRecherche(file, sessionData?.session?.access_token)");
      expect(s).not.toContain('fetch("/api/marketplace/scan-product"');
      expect(s).toContain("MESSAGE_CONNEXION_RECHERCHE_PHOTO");
      // Le visiteur est prévenu avant l'ouverture du choix de photo (clic sur l'icône), et le clic est annulé.
      expect(s).toMatch(/e\.preventDefault\(\);\s*(afficherMessageRecherchePhoto|setMessageScan)\(MESSAGE_CONNEXION_RECHERCHE_PHOTO\)/);
    });
  }

  test("l'écran vendeur (MarketplaceClient) envoyait déjà le jeton : inchangé", () => {
    const s = lire("src/app/marketplace/MarketplaceClient.jsx");
    const i = s.indexOf('fetch("/api/marketplace/scan-product"');
    expect(i).toBeGreaterThan(-1);
    expect(s.slice(i, i + 200)).toContain("Authorization: `Bearer ${token}`");
  });

  test("seuls deux fichiers de src appellent scan-product par le réseau : l'écran vendeur et le module partagé (les deux recherches acheteur passent par lui)", () => {
    const trouves = [];
    const parcourir = (d) => {
      for (const e of fs.readdirSync(path.join(racine, d), { withFileTypes: true })) {
        const p = path.posix.join(d, e.name);
        if (e.isDirectory()) parcourir(p);
        else if (/\.(js|jsx|ts|tsx)$/.test(e.name) && /(fetch|fetchImpl)\(\s*"\/api\/marketplace\/scan-product"/.test(lire(p))) trouves.push(p);
      }
    };
    parcourir("src");
    expect(trouves.sort()).toEqual(["src/app/marketplace/MarketplaceClient.jsx", "src/lib/recherchePhoto.js"]);
  });

  test("l'interrupteur feat_marketplace_ia n'est pas touché par ce correctif (aucune migration ni UPDATE feature_flags)", () => {
    const route = lire("src/app/api/marketplace/scan-product/route.js");
    expect(route).not.toMatch(/feature_flags/);
    const lib = lire("src/lib/recherchePhoto.js");
    expect(lib).not.toMatch(/feature_flags|feat_marketplace_ia/);
  });
});
