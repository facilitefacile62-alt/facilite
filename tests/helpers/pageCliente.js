// Monte une page « use client » RÉELLE du site dans un vrai Chromium, sans serveur ni base : les fichiers du dépôt sont transpilés avec
// TypeScript, la connexion et les lectures Supabase sont remplacées, et l'API du site est simulée par le test. Aucune requête ne sort du
// navigateur (tout le reste est coupé). Sert aux tests des écrans de paiement et aux captures d'écran.
const fs = require("fs");
const path = require("path");
const ts = require("typescript");

const RACINE = path.join(__dirname, "../..");
const ORIGINE = "http://facilite.test";

// Modules remplacés : la connexion et les données viennent de window.__etat (voir monterPage).
const REMPLACEMENTS = {
  "@/context/AuthContext": `const auth = window.__etat.auth; exports.useAuth = () => auth;`,
  "@/lib/marketplaceData": `
    const d = window.__etat.donnees;
    exports.chargerMesBoutiques = async () => d.boutiques;
    exports.obtenirTauxJetons = async () => d.taux;
    exports.obtenirSoldeJetons = async () => d.solde;
    exports.obtenirPremiumActif = async () => d.premium;
    exports.activerPremiumMarketplace = async () => {
      d.premium = { date_expiration: new Date(Date.now() + 31536000000).toISOString() };
      d.solde -= d.taux.jetons_requis_premium_an;
    };`,
  "@/lib/formationCvData": `
    exports.obtenirMonInscriptionFormationCv = async () => window.__etat.inscription;
    exports.obtenirModulesFormationCv = async () => window.__etat.modules || [];
    exports.obtenirMaProgressionFormationCv = async () => window.__etat.progression || [];`,
  // Les navigations sont notées dans window.__navigations et l'adresse change, sans recharger la page.
  "next/navigation": `
    const aller = (mode) => (url) => {
      (window.__navigations = window.__navigations || []).push([mode, url]);
      window.history[mode === "replace" ? "replaceState" : "pushState"](null, "", url);
    };
    const routeur = { replace: aller("replace"), push: aller("push") };
    exports.useRouter = () => routeur;`,
  "next/link": `
    const React = require("react");
    exports.__esModule = true;
    exports.default = function Link(props) { return React.createElement("a", props); };`,
};

const EXTENSIONS = ["", ".js", ".jsx", "/index.js", "/index.jsx"];

function resoudre(spec, depuis) {
  if (spec in REMPLACEMENTS) return { id: spec, source: REMPLACEMENTS[spec] };
  if (spec.startsWith("@/") || spec.startsWith(".")) {
    const base = spec.startsWith("@/") ? path.join(RACINE, "src", spec.slice(2)) : path.resolve(path.dirname(depuis), spec);
    const fichier = EXTENSIONS.map((e) => base + e).find((f) => fs.existsSync(f) && fs.statSync(f).isFile());
    if (!fichier) throw new Error("Module introuvable : " + spec);
    return { id: path.relative(RACINE, fichier).replace(/\\/g, "/"), fichier };
  }
  const fichier = require.resolve(spec, { paths: [path.dirname(depuis)] });
  return { id: path.relative(RACINE, fichier).replace(/\\/g, "/"), fichier };
}

function codeDe(fichier) {
  const source = fs.readFileSync(fichier, "utf8");
  if (fichier.includes("node_modules")) return source;
  return ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
    fileName: fichier,
  }).outputText;
}

const paquets = new Map();

/** Un seul script contenant la page et toutes ses dépendances. */
function construirePaquet(page) {
  if (paquets.has(page)) return paquets.get(page);
  const modules = new Map();
  const depart = path.join(RACINE, "entree.js");
  const ajouter = (id, code, fichier) => {
    if (modules.has(id)) return;
    const deps = {};
    modules.set(id, { code, deps });
    for (const [, spec] of code.matchAll(/\brequire\(\s*["']([^"']+)["']\s*\)/g)) {
      let cible;
      try {
        cible = resoudre(spec, fichier);
      } catch (erreur) {
        if (fichier.includes("node_modules")) continue; // « require » cité dans un message d'une bibliothèque
        throw erreur;
      }
      deps[spec] = cible.id;
      ajouter(cible.id, cible.source ?? codeDe(cible.fichier), cible.fichier ?? depart);
    }
  };
  ajouter(
    "entree",
    `const React = require("react");
     const { createRoot } = require("react-dom/client");
     const Page = require(${JSON.stringify(page)}).default;
     createRoot(document.getElementById("racine")).render(React.createElement(Page, { orangeActif: true }));`,
    depart
  );
  const corps = [...modules]
    .map(([id, m]) => `${JSON.stringify(id)}: [function (module, exports, require) {\n${m.code}\n}, ${JSON.stringify(m.deps)}]`)
    .join(",\n");
  const paquet = `var process = { env: { NODE_ENV: "production" } };
var __M = {${corps}};
var __C = {};
function __r(id) {
  if (__C[id]) return __C[id].exports;
  var m = (__C[id] = { exports: {} });
  var deps = __M[id][1];
  __M[id][0].call(m.exports, m, m.exports, function (spec) {
    if (!(spec in deps)) throw new Error("Module absent : " + spec);
    return __r(deps[spec]);
  });
  return m.exports;
}
__r("entree");`;
  paquets.set(page, paquet);
  return paquet;
}

/**
 * Ouvre `chemin` (ex. « /premium?statut=succes&commande=C1 ») avec la page `page` (ex. « @/app/premium/PremiumClient »).
 * `etat` : { auth, donnees, inscription } ; `api(url, corps)` renvoie { status?, json } pour chaque appel à /api/.
 * `css` : feuille de style à injecter (captures d'écran) ; `externes` : préfixes d'adresses à laisser passer (icônes, pour les captures).
 */
async function monterPage(contexte, { page: module_, chemin, etat, api, css = "", tete = "", externes = [], horloge = true }) {
  const page = await contexte.newPage();
  const appels = [];
  const erreurs = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
  if (horloge) await page.clock.install();
  await page.route("**/*", async (route) => {
    const adresse = route.request().url();
    const u = new URL(adresse);
    if (u.origin === ORIGINE) {
      if (u.pathname === "/paquet.js") return route.fulfill({ contentType: "application/javascript; charset=utf-8", body: construirePaquet(module_) });
      if (u.pathname.startsWith("/api/")) {
        const demande = route.request();
        appels.push({ methode: demande.method(), chemin: u.pathname + u.search });
        const reponse = await api(u, demande.method());
        return route.fulfill({ status: reponse.status ?? 200, contentType: "application/json", body: JSON.stringify(reponse.json) });
      }
      return route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${tete}<style>${css}</style></head>
<body><div id="racine"></div><script>window.__etat = ${JSON.stringify(etat)};</script><script src="/paquet.js"></script></body></html>`,
      });
    }
    if (u.hostname === "sugu.orange-sonatel.com") return route.fulfill({ status: 204 }); // « ouverture de Max it » : la page reste là
    if (externes.some((p) => adresse.startsWith(p))) return route.continue();
    return route.abort();
  });
  await page.goto(ORIGINE + chemin);
  return { page, appels, erreurs };
}

module.exports = { monterPage, ORIGINE };
