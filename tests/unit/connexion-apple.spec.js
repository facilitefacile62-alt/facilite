const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Site (connexion et inscription) — 06/12/2026, demande de l'utilisateur : « il faut intégrer Continuer avec Apple ».
 * Ces tests relisent les sources ; le comportement a été vérifié dans un navigateur contre le vrai Supabase (fournisseur Apple activé mais sans clé secrète :
 * le bouton affiche « pas encore disponible » au lieu d'une page JSON brute).
 */
const racine = path.join(__dirname, "../..");
const lire = (p) => fs.readFileSync(path.join(racine, p), "utf8").replace(/\r\n/g, "\n");

test("connexion et inscription : un bouton « Continuer avec Apple » noir, juste sous Google, qui passe par la même route /auth/callback", () => {
  for (const [page, gestionnaire] of [["src/app/login/page.js", "handleOAuthLogin"], ["src/app/register/page.js", "handleOAuthSignUp"]]) {
    const c = lire(page);
    const iGoogle = c.indexOf("Continuer avec Google");
    const iApple = c.indexOf("Continuer avec Apple");
    expect(iGoogle, page).toBeGreaterThan(0);
    expect(iApple, page).toBeGreaterThan(iGoogle);
    expect(c).toContain(`onClick={() => ${gestionnaire}("apple")}`);
    expect(c).toContain('<i className="fa-brands fa-apple');
    expect(c).toContain("bg-black");
    // Google garde son chemin inchangé : même appel, même retour /auth/callback
    expect(c).toContain("redirectTo");
    expect(c).toContain("/auth/callback?next=");
  }
});

test("inscription : Google et Apple sont EN HAUT de la carte (avant onglets et formulaire), comme sur la connexion — visibles sans défiler", () => {
  const c = lire("src/app/register/page.js");
  const iGoogle = c.indexOf("Continuer avec Google");
  const iApple = c.indexOf("Continuer avec Apple");
  const iOnglets = c.indexOf('aria-label="Méthode d\'inscription"');
  const iFormulaire = c.indexOf("<form onSubmit={handleSubmit}");
  const iSubmit = c.indexOf("Créer mon compte");
  for (const i of [iGoogle, iApple, iOnglets, iFormulaire, iSubmit]) expect(i).toBeGreaterThan(0);
  expect(iGoogle).toBeLessThan(iOnglets);
  expect(iApple).toBeLessThan(iOnglets);
  expect(iApple).toBeLessThan(iFormulaire);
  expect(iApple).toBeLessThan(iSubmit);
  // une seule occurrence de chaque bouton (pas de doublon laissé en bas du formulaire)
  expect(c.split("Continuer avec Google").length - 1).toBe(1);
  expect(c.split("Continuer avec Apple").length - 1).toBe(1);
  // l'erreur d'Apple/Google s'affiche juste sous les boutons du haut, pas sous « Créer mon compte » hors de l'écran
  expect(c).toContain("setErreurOauth(");
  expect(c.indexOf("{erreurOauth && (")).toBeGreaterThan(iApple);
  expect(c.indexOf("{erreurOauth && (")).toBeLessThan(iOnglets);
});

test("Apple : l'adresse est préparée SANS partir, vérifiée, puis suivie — jamais de page JSON brute si le fournisseur est mal réglé côté Supabase", () => {
  for (const page of ["src/app/login/page.js", "src/app/register/page.js"]) {
    const c = lire(page);
    expect(c).toContain('import { autorisationOauthPossible } from "@/lib/autorisationOauth";');
    expect(c).toContain('if (provider === "apple") {');
    expect(c).toContain("skipBrowserRedirect: true");
    expect(c).toContain("(await autorisationOauthPossible(data.url)) === false");
    expect(c).toContain("pas encore disponible. Utilisez Google ou votre e-mail.");
    expect(c).toContain("window.location.assign(data.url)");
    // l'ordre : on vérifie AVANT de naviguer
    expect(c.indexOf("autorisationOauthPossible(data.url)")).toBeLessThan(c.indexOf("window.location.assign(data.url)"));
  }
  const h = lire("src/lib/autorisationOauth.js");
  expect(h).toContain('fetch(urlAutorisation, { redirect: "manual" })');
  expect(h).toContain('reponse.type === "opaqueredirect"');
  expect(h).toContain("return false;"); // erreur 4xx lisible = mal réglé
  expect(h).toContain("return null;"); // on ne sait pas = on laisse la connexion suivre son cours
});

test("interrupteur : le bouton « Continuer avec Apple » du site est CACHÉ tant que NEXT_PUBLIC_APPLE_WEB_ACTIF n'est pas « true » (connexion et inscription)", () => {
  const interrupteur = lire("src/lib/appleWeb.js");
  expect(interrupteur).toContain('export const APPLE_WEB_ACTIF = process.env.NEXT_PUBLIC_APPLE_WEB_ACTIF === "true";');
  for (const page of ["src/app/login/page.js", "src/app/register/page.js"]) {
    const c = lire(page);
    expect(c, page).toContain('import { APPLE_WEB_ACTIF } from "@/lib/appleWeb";');
    const i = c.indexOf("{APPLE_WEB_ACTIF && (");
    expect(i, page).toBeGreaterThan(-1);
    // le bouton Apple est DANS la condition, et rien d'autre n'affiche le texte Apple en dehors
    const fin = c.indexOf("</button>", i);
    expect(c.slice(i, fin)).toContain("Continuer avec Apple");
    expect(c.split("Continuer avec Apple").length - 1, page).toBe(1);
  }
});

test("interrupteur : éteint par défaut (aucune valeur dans .env.example ne l'allume) et l'app iPhone ne le lit pas", () => {
  const exemple = lire(".env.example");
  expect(exemple).not.toMatch(/NEXT_PUBLIC_APPLE_WEB_ACTIF\s*=\s*true/);
  expect(fs.existsSync(path.join(racine, "mobile/src/lib/appleWeb.js"))).toBe(false);
});
