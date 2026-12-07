const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Page publique « Devenir recruteur » — 06/12/2026, demande de l'utilisateur (modèles : Emploi Dakar, Job Senegal).
 * Ces tests relisent les sources ; l'affichage a été mesuré dans un navigateur (ordinateur 1280 px, téléphone 390 px, sans compte).
 */
const racine = path.join(__dirname, "../..");
const lire = (p) => fs.readFileSync(path.join(racine, p), "utf8").replace(/\r\n/g, "\n");

test("/devenir-recruteur est visible sans compte : route publique dans le proxy, page serveur avec canonique", () => {
  const proxy = lire("src/proxy.js");
  const bloc = proxy.slice(proxy.indexOf("const PUBLIC_BROWSABLE_ROUTES = ["), proxy.indexOf("// Comparaison par segment de chemin"));
  expect(bloc).toContain('"/devenir-recruteur"');
  const page = lire("src/app/devenir-recruteur/page.js");
  expect(page).toContain('canonicalMetadata("/devenir-recruteur")');
  expect(page).toContain("DevenirRecruteurClient");
  expect(page).not.toContain('"use client"'); // wrapper serveur : les métadonnées restent côté serveur
});

test("les boutons suivent l'état du visiteur : sans compte → inscription puis retour /recruteur, connecté → /recruteur ; grands comptes → /contact", () => {
  const c = lire("src/app/devenir-recruteur/DevenirRecruteurClient.jsx");
  expect(c).toContain('const { user } = useAuth();');
  expect(c).toContain('user ? "/recruteur" : "/register?redirect=%2Frecruteur"');
  expect(c).toContain('href="/login?redirect=%2Frecruteur"');
  expect(c).toContain('href="/contact"');
  expect(c).toContain('href="#formules"');
  expect(c).toContain('id="formules"');
  // l'aperçu de l'espace reprend la vraie liste des rubriques, pas une copie qui dériverait
  expect(c).toContain('import { ONGLETS_RECRUTEUR } from "@/components/RecruteurSidebar";');
  expect(c).toContain("ONGLETS_RECRUTEUR.map(");
});

test("la vue du recruteur non vérifié renvoie vers la présentation", () => {
  const p = lire("src/app/recruteur/page.js");
  expect(p).toContain('href="/devenir-recruteur"');
  expect(p.indexOf('href="/devenir-recruteur"')).toBeGreaterThan(p.indexOf("Accréditation entreprise requise"));
});

test("formules et prix fixés par l'utilisateur (07/12/2026) : Découverte essai gratuit, Gold 30 000, Premium 50 000, Business sur devis — et aucun paiement en ligne promis", () => {
  const f = lire("src/lib/formulesRecruteur.js");
  const prix = [...f.matchAll(/prixFcfa:\s*([^,\n]+),/g)].map((m) => m[1].trim());
  expect(prix).toEqual(["0", "30000", "50000", "null"]);
  for (const nom of ['nom: "Découverte"', 'nom: "Gold"', 'nom: "Premium"', 'nom: "Business"']) expect(f).toContain(nom);
  expect(f).toContain('prixTexte: "Essai gratuit"');
  expect(f).toContain('uniteTexte: "par annonce · 30 jours"');
  // l'administration confirme qu'aucune facturation n'existe : les boutons payants mènent à Contact, pas à un paiement
  expect(lire("src/app/admin/page.js")).toContain("Aucun système de facturation n'est encore branché sur la plateforme");
  const c = lire("src/app/devenir-recruteur/DevenirRecruteurClient.jsx");
  expect(c).toContain('href="/contact"');
  expect(f).toContain("Le paiement en ligne n’est pas encore ouvert");
  // texte visible seulement : les commentaires (qui expliquent pourquoi on n'écrit pas ces choses) sont écartés
  const sansCommentaires = (t) => t.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
  const texte = sansCommentaires(f) + sansCommentaires(c);
  for (const interdit of ["310 000", "5 fois", "TikTok", "Wave", "PayPal", "Visa", "Chèque", "Orange Money"]) expect(texte, interdit).not.toContain(interdit);
});

test("chaque ligne du comparatif dit la vérité : « disponible » seulement si la plateforme le fait, sinon pastille « Bientôt »", () => {
  const f = lire("src/lib/formulesRecruteur.js");
  // pas encore faites → disponible: false (la page affiche « Bientôt » au lieu de les promettre)
  for (const id of ["vedette", "remontee", "prioritaire", "linkedin", "accompagnement"]) expect(f, id).toMatch(new RegExp(`id: "${id}"[^\\n]*disponible: false`));
  // faites aujourd'hui → disponible: true
  for (const id of ["candidatures", "cvtheque", "alerte", "logo"]) expect(f, id).toMatch(new RegExp(`id: "${id}"[^\\n]*disponible: true`));
  const c = lire("src/app/devenir-recruteur/DevenirRecruteurClient.jsx");
  expect(c).toContain("!ligne.disponible");
  expect(c).toContain("Bientôt");
  expect(c).toContain("line-through"); // ligne non incluse = barrée
  // ce qui est annoncé « disponible » existe dans le code
  const p = lire("src/app/recruteur/page.js");
  expect(p).toContain("getSignedCvUrl(application.cv_url)"); // gestion des candidatures, CV du candidat
  expect(p).toContain('activeTab === "cvtheque"'); // CVthèque
  expect(p).toContain("logo_url"); // logo de l'entreprise
  expect(lire("src/app/api/postuler/route.js")).toContain("construireEmailRecruteur"); // alerte e-mail au recruteur
  // aucune fonction « Bientôt » n'existe encore dans le code : si l'une apparaît, passer sa ligne à disponible: true
  for (const motif of ["is_featured", "en_vedette", "bump_offer", "linkedin.com/shareArticle"]) expect(p, motif).not.toContain(motif);
});

test("les promesses de la page correspondent à des fonctions qui existent dans l'espace recruteur", () => {
  const p = lire("src/app/recruteur/page.js");
  expect(p).toContain("verified_recruiter"); // badge « Recruteur vérifié »
  expect(p).toContain("getSignedCvUrl(application.cv_url)"); // candidatures avec le CV
  expect(p).toContain('activeTab === "cvtheque"'); // CVthèque
  expect(lire("src/components/RecruteurSidebar.jsx")).toContain('href="/messagerie"'); // messagerie
  expect(fs.existsSync(path.join(racine, "src/app/recruteurs/[id]/page.js"))).toBe(true); // page entreprise publique
  expect(fs.existsSync(path.join(racine, "src/app/contact/page.js"))).toBe(true);
});
