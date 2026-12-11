const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Décision du 11/12/2026 : quand le site tourne dans l'application (WebView iPhone ET Android), il cache tout solde de jetons et tout lien d'achat, et le
 * SERVEUR refuse toute dépense ou tout achat de jetons venu de l'application. La reconnaissance côté serveur repose sur src/lib/marqueurApp.js (sans
 * « use client »), ré-exportée par src/lib/contextePlay.js pour ne rien changer aux composants.
 */
const racine = path.join(__dirname, "../..");
const lire = (p) => fs.readFileSync(path.join(racine, p), "utf8").replace(/\r\n/g, "\n");
const marqueur = () => import("../../src/lib/marqueurApp.js");

const UA_APP_IOS = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 FaciliteApp/ios";
const UA_APP_ANDROID = "Mozilla/5.0 (Linux; Android 14; SM-A546B) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36 FaciliteApp/android";
const UA_CHROME = "Mozilla/5.0 (Linux; Android 14; SM-A546B) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36";
const UA_SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1";

const requete = (entetes) => ({ headers: new Headers(entetes) });

test.describe("reconnaissance de l'application côté serveur", () => {
  test("la WebView de l'application (iPhone et Android) est reconnue par son identité", async () => {
    const { requeteVientDeLApp } = await marqueur();
    expect(requeteVientDeLApp(requete({ "user-agent": UA_APP_IOS }))).toBe(true);
    expect(requeteVientDeLApp(requete({ "user-agent": UA_APP_ANDROID }))).toBe(true);
  });

  test("le cookie app_embed=1 suffit, même si l'identité est celle d'un navigateur", async () => {
    const { requeteVientDeLApp } = await marqueur();
    expect(requeteVientDeLApp(requete({ "user-agent": UA_SAFARI, cookie: "a=b; app_embed=1" }))).toBe(true);
    expect(requeteVientDeLApp(requete({ cookie: "app_embed=1" }))).toBe(true);
  });

  test("un navigateur ordinaire n'est JAMAIS pris pour l'application (aucun faux refus sur le web)", async () => {
    const { requeteVientDeLApp } = await marqueur();
    expect(requeteVientDeLApp(requete({ "user-agent": UA_CHROME }))).toBe(false);
    expect(requeteVientDeLApp(requete({ "user-agent": UA_SAFARI }))).toBe(false);
    expect(requeteVientDeLApp(requete({ "user-agent": UA_CHROME, cookie: "sb-token=x; app_embed=0" }))).toBe(false);
    expect(requeteVientDeLApp(requete({ cookie: "app_embed=10" }))).toBe(false);
    expect(requeteVientDeLApp(requete({ cookie: "xapp_embed=1" }))).toBe(false);
    expect(requeteVientDeLApp(requete({}))).toBe(false);
  });

  test("une requête sans en-têtes lisibles retombe sur « pas l'application »", async () => {
    const { requeteVientDeLApp } = await marqueur();
    expect(requeteVientDeLApp(null)).toBe(false);
    expect(requeteVientDeLApp(undefined)).toBe(false);
    expect(requeteVientDeLApp({})).toBe(false);
    expect(requeteVientDeLApp({ headers: {} })).toBe(false);
    expect(requeteVientDeLApp({ headers: { get: () => { throw new Error("illisible"); } } })).toBe(false);
  });

  test("le module serveur n'a ni « use client » ni accès au navigateur", () => {
    const m = lire("src/lib/marqueurApp.js");
    expect(m).not.toMatch(/^\s*["']use client["']/m);
    expect(/\b(?:window|document|navigator|sessionStorage|localStorage)\./.test(m.replace(/\/\/.*$/gm, ""))).toBe(false);
  });

  test("contextePlay ré-exporte les deux fonctions : les composants et tests existants n'ont rien à changer", async () => {
    const c = lire("src/lib/contextePlay.js");
    expect(c).toContain('from "./marqueurApp.js"');
    expect(c).toMatch(/export \{ agentUtilisateurEstApp, cookieEstApp \}/);
    // plus de seconde copie des expressions régulières
    expect((c.match(/FaciliteApp\\\/\(\?:ios\|android\)/g) || []).length).toBe(0);
    const viaContexte = await import("../../src/lib/contextePlay.js");
    const direct = await marqueur();
    expect(viaContexte.agentUtilisateurEstApp).toBe(direct.agentUtilisateurEstApp);
    expect(viaContexte.cookieEstApp).toBe(direct.cookieEstApp);
  });
});

test.describe("le serveur refuse les achats et dépenses de jetons venus de l'application", () => {
  const refuseAvantAuth = (source, fonction) => {
    const debut = source.indexOf(`export async function ${fonction}(`);
    expect(debut).toBeGreaterThan(-1);
    const corps = source.slice(debut);
    const refus = corps.indexOf("requeteVientDeLApp(req)");
    const auth = corps.indexOf("requireUser(req)");
    expect(refus).toBeGreaterThan(-1);
    expect(auth).toBeGreaterThan(-1);
    // Le refus passe AVANT toute lecture de la session, de la base ou d'Orange.
    expect(refus).toBeLessThan(auth);
    expect(corps.slice(refus, auth)).toContain("status: 403");
    expect(corps.slice(refus, auth)).toContain("MESSAGE_INDISPONIBLE_APP");
  };

  test("jetons-checkout : achat (POST) et suivi (GET) refusés depuis l'application", () => {
    const r = lire("src/app/api/pay/jetons-checkout/route.js");
    expect(r).toContain('from "@/lib/marqueurApp"');
    refuseAvantAuth(r, "POST");
    refuseAvantAuth(r, "GET");
  });

  test("la nouvelle route /api/premium/activer refuse l'application avant tout, puis appelle la fonction SQL avec le jeton de la personne", () => {
    const r = lire("src/app/api/premium/activer/route.js");
    refuseAvantAuth(r, "POST");
    expect(r).toContain('rpc("activer_premium_marketplace"');
    expect(r).toContain("Authorization: `Bearer ${token}`");
    expect(r).toContain("checkRateLimit(user.id)");
    // Aucun client « service_role » : la fonction SQL vérifie elle-même que la boutique appartient à la personne.
    expect(r).not.toContain("getSupabaseAdmin");
  });

  test("le message renvoyé à l'application est neutre : aucune allusion à un autre moyen d'acheter", async () => {
    const { MESSAGE_INDISPONIBLE_APP } = await marqueur();
    expect(MESSAGE_INDISPONIBLE_APP).toBe("Cette fonction n'est pas disponible sur cet appareil.");
    expect(MESSAGE_INDISPONIBLE_APP).not.toMatch(/site|web|navigateur|ffacilite|ailleurs|jeton|acheter|payer/i);
  });

  test("la dépense de jetons côté site passe par la route, plus par un appel direct à la base", () => {
    const m = lire("src/lib/marketplaceData.js");
    const debut = m.indexOf("export async function activerPremiumMarketplace");
    const corps = m.slice(debut, m.indexOf("\n}\n", debut));
    expect(corps).toContain('fetch("/api/premium/activer"');
    expect(corps).not.toContain('supabase.rpc("activer_premium_marketplace"');
    // Aucun autre appel direct à cette fonction SQL depuis le navigateur.
    const autres = ["src/app/premium/PremiumClient.jsx", "src/app/marketplace/MarketplaceClient.jsx"].map(lire).join("\n");
    expect(autres).not.toContain('rpc("activer_premium_marketplace"');
  });
});

test.describe("le site cache solde et liens d'achat de jetons dans l'application", () => {
  test("Marketplace : onglet « Premium Locaux » (solde + « Acheter des jetons ») absent, chargement du solde sauté, lien ?tab=premium ramené sur « annonces »", () => {
    const c = lire("src/app/marketplace/MarketplaceClient.jsx");
    expect(c).toContain('import { estDansAppPlay } from "@/lib/contextePlay";');
    expect(c).toMatch(/const dansApp = useSyncExternalStore\(/);
    // bouton de l'onglet
    expect(c).toMatch(/\{!dansApp && \(\s*<button\s+type="button"\s+onClick=\{\(\) => setOngletVendeur\("premium"\)\}/);
    // vue (solde + lien d'achat)
    expect(c).toContain('{ongletVendeur === "premium" && !dansApp && (');
    // chargement du solde
    expect(c).toContain('if (!choisie || ongletVendeur !== "premium" || dansApp) return;');
    expect(c).toContain("}, [choisie, ongletVendeur, dansApp]);");
    // retour à « annonces » si l'onglet mémorisé ou l'adresse demande « premium »
    expect(c).toMatch(/if \(dansApp && ongletVendeur === "premium"\) queueMicrotask\(\(\) => setOngletVendeur\("annonces"\)\);/);
  });

  test("Marketplace : le solde et le lien d'achat ne sont rendus que dans la vue gardée par « !dansApp »", () => {
    const c = lire("src/app/marketplace/MarketplaceClient.jsx");
    const vue = c.indexOf('{ongletVendeur === "premium" && !dansApp && (');
    const fin = c.indexOf("{/* VUE 4 : ABONNÉS */}");
    expect(vue).toBeGreaterThan(-1);
    expect(fin).toBeGreaterThan(vue);
    // Aucune autre occurrence de ces textes en dehors de la vue gardée.
    for (const texte of ["Solde de jetons", "Acheter des jetons", "Gérer mes jetons", 'href="/premium"']) {
      const toutes = [...c.matchAll(new RegExp(texte.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"))].map((m) => m.index);
      expect(toutes.length).toBeGreaterThan(0);
      for (const i of toutes) {
        expect(i).toBeGreaterThan(vue);
        expect(i).toBeLessThan(fin);
      }
    }
  });

  test("/premium : dans l'application, ni solde ni taux ne sont chargés, et le sous-titre « Jetons rechargeables » n'est pas affiché", () => {
    const p = lire("src/app/premium/PremiumClient.jsx");
    expect(p).toContain("if (!user?.id || dansAppPlay) {");
    expect(p).toContain("}, [user, dansAppPlay]);");
    expect(p).toMatch(/\{!dansAppPlay && \(\s*<p className="[^"]*">\s*Jetons rechargeables/);
    expect(p).toContain("Indisponible dans l&apos;application");
  });
});
