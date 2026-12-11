const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Marqueur « FaciliteApp/<plateforme> » (décision du 11/12/2026) : la WebView de l'application (iPhone ET Android) se signale au site par son identité
 * (user-agent) ; le site ne montre alors JAMAIS une fenêtre de paiement de bien numérique (CV de /creer-cv, Premium, formation), quel que soit l'interrupteur
 * de l'application. Avant, seule la TWA de Google Play (referrer « android-app:// ») était détectée : la WebView Expo ne l'était pas.
 */
const contexte = () => import("../../src/lib/contextePlay.js");
const logiqueApp = () => import("../../mobile/src/lib/biensNumeriquesLogique.ts");
const lire = (p) => fs.readFileSync(path.join(__dirname, "../..", p), "utf8");

const UA_CHROME_ANDROID = "Mozilla/5.0 (Linux; Android 14; SM-A546B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const UA_SAFARI_IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";

/** Simule le navigateur : window, navigator, document, sessionStorage. */
async function dans(contextes, f) {
  const sauvegarde = { window: globalThis.window, navigator: globalThis.navigator, document: globalThis.document };
  const stockage = new Map();
  globalThis.window = {
    sessionStorage: { getItem: (k) => (stockage.has(k) ? stockage.get(k) : null), setItem: (k, v) => stockage.set(k, String(v)) },
    location: { href: contextes.href || "https://ffacilite.com/creer-cv" },
  };
  Object.defineProperty(globalThis, "navigator", { value: { userAgent: contextes.agent || "" }, configurable: true });
  globalThis.document = { referrer: contextes.referrer || "", cookie: contextes.cookie || "" };
  try {
    return await f(stockage);
  } finally {
    for (const [k, v] of Object.entries(sauvegarde)) {
      if (v === undefined) delete globalThis[k];
      else Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
    }
  }
}

test.describe("marqueur de l'application Facilité : côté application", () => {
  test("l'identité de la WebView porte FaciliteApp/ios sur iPhone ET FaciliteApp/android sur Android, rien sur le web", async () => {
    const { marqueurAgentUtilisateur, MARQUEUR_APP, MARQUEUR_APP_IOS, MARQUEUR_APP_ANDROID } = await logiqueApp();
    expect(MARQUEUR_APP_IOS).toBe("FaciliteApp/ios");
    expect(MARQUEUR_APP_ANDROID).toBe("FaciliteApp/android");
    expect(marqueurAgentUtilisateur("ios")).toBe(MARQUEUR_APP_IOS);
    expect(marqueurAgentUtilisateur("android")).toBe(MARQUEUR_APP_ANDROID);
    expect(marqueurAgentUtilisateur("web")).toBeUndefined();
    expect(MARQUEUR_APP_IOS.startsWith(MARQUEUR_APP) && MARQUEUR_APP_ANDROID.startsWith(MARQUEUR_APP)).toBe(true);
  });

  test("la WebView des pages du site pose ce marqueur sur chaque page (applicationNameForUserAgent)", () => {
    const w = lire("mobile/src/app/web/[cle].tsx");
    expect(w).toContain("applicationNameForUserAgent={agentUtilisateurApp}");
    expect(lire("mobile/src/lib/biensNumeriques.ts")).toContain("export const agentUtilisateurApp = marqueurAgentUtilisateur(Platform.OS);");
  });
});

test.describe("marqueur de l'application Facilité : côté site", () => {
  test("fonctions pures : l'identité de l'application est reconnue, un navigateur ordinaire jamais", async () => {
    const { agentUtilisateurEstApp, cookieEstApp } = await contexte();
    expect(agentUtilisateurEstApp(`${UA_CHROME_ANDROID} FaciliteApp/android`)).toBe(true);
    expect(agentUtilisateurEstApp(`${UA_SAFARI_IPHONE} FaciliteApp/ios`)).toBe(true);
    expect(agentUtilisateurEstApp(`${UA_CHROME_ANDROID} faciliteapp/ANDROID`)).toBe(true);
    for (const ua of [UA_CHROME_ANDROID, UA_SAFARI_IPHONE, "", undefined, null, "FaciliteAppX/ios", "MaFaciliteApp/ios", "FaciliteApp/windows", "FaciliteApp/"]) {
      expect(agentUtilisateurEstApp(ua), String(ua)).toBe(false);
    }
    expect(cookieEstApp("a=1; app_embed=1; b=2")).toBe(true);
    expect(cookieEstApp("app_embed=1")).toBe(true);
    for (const c of ["", undefined, "app_embed=0", "xapp_embed=1", "app_embed=10", "autre=app_embed=1x"]) {
      expect(cookieEstApp(c), String(c)).toBe(false);
    }
  });

  test("estDansAppPlay : vrai dans la WebView de l'application (iPhone ET Android), sans rien écrire dans le stockage", async () => {
    const { estDansAppPlay } = await contexte();
    await dans({ agent: `${UA_CHROME_ANDROID} FaciliteApp/android` }, (stockage) => {
      expect(estDansAppPlay()).toBe(true);
      expect(stockage.size).toBe(0);
    });
    await dans({ agent: `${UA_SAFARI_IPHONE} FaciliteApp/ios` }, () => expect(estDansAppPlay()).toBe(true));
    await dans({ agent: UA_CHROME_ANDROID, cookie: "app_embed=1" }, () => expect(estDansAppPlay()).toBe(true)); // cookie de l'application seul
  });

  test("estDansAppPlay : la TWA de Google Play reste détectée (referrer android-app:// ou ?source=play)", async () => {
    const { estDansAppPlay } = await contexte();
    await dans({ agent: UA_CHROME_ANDROID, referrer: "android-app://com.ffacilite.app/" }, () => expect(estDansAppPlay()).toBe(true));
    await dans({ agent: UA_CHROME_ANDROID, href: "https://ffacilite.com/creer-cv?source=play" }, () => expect(estDansAppPlay()).toBe(true));
  });

  test("estDansAppPlay : un navigateur ordinaire (Chrome Android, Safari iPhone, ordinateur) voit TOUJOURS les paiements du site : aucune vente perdue", async () => {
    const { estDansAppPlay } = await contexte();
    for (const agent of [UA_CHROME_ANDROID, UA_SAFARI_IPHONE, "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36", ""]) {
      await dans({ agent }, () => expect(estDansAppPlay(), agent).toBe(false));
    }
    expect(estDansAppPlay()).toBe(false); // sans window (rendu serveur) : faux
  });

  test("les trois fenêtres de paiement de bien numérique du site passent par cette détection : /creer-cv (CV), Premium, formation", () => {
    for (const f of ["src/components/PricingModal.js", "src/app/premium/PremiumClient.jsx", "src/app/formation-redaction-cv/FormationRedactionCvClient.jsx"]) {
      const t = lire(f);
      expect(t, f).toContain('import { estDansAppPlay } from "@/lib/contextePlay";');
      expect(t, f).toContain("() => estDansAppPlay(),");
    }
    // Le CV de /creer-cv n'est payé QUE par PricingModal, jamais par un appel direct à /api/pay/checkout depuis la page elle-même.
    expect(lire("src/app/creer-cv/page.js")).not.toContain("api/pay/");
    // Dans l'application : message neutre, aucun prix, aucun moyen de payer, aucun lien.
    const modale = lire("src/components/PricingModal.js");
    const bloc = modale.slice(modale.indexOf("if (dansAppPlay) {"), modale.indexOf("return (", modale.indexOf("if (dansAppPlay) {") + 40));
    expect(bloc).toContain("Indisponible dans l&apos;application");
    expect(bloc).not.toMatch(/FCFA|Wave|Orange|MAXIT|href=|\bsite\b|navigateur|ailleurs/i);
  });
});
