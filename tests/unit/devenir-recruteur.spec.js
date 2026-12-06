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

test("aucun prix ni quota inventé : tant qu'aucune facturation n'existe, seules des formules à 0 FCFA ou sur devis, sans plafond chiffré", () => {
  const f = lire("src/lib/formulesRecruteur.js");
  // le fichier de données cite la règle et l'état réel de la facturation
  expect(f).toContain("Aucun système de facturation n'est encore branché");
  const admin = lire("src/app/admin/page.js");
  expect(admin).toContain("Aucun système de facturation n'est encore branché sur la plateforme");
  // formules : prix 0 ou null uniquement
  const prix = [...f.matchAll(/prixFcfa:\s*([^,\n]+),/g)].map((m) => m[1].trim());
  expect(prix.length).toBeGreaterThanOrEqual(2);
  for (const p of prix) expect(["0", "null"]).toContain(p);
  // rien de ce que les sites cités annoncent et que Facilité ne fait pas
  // texte visible seulement : les commentaires (qui expliquent justement pourquoi on n'écrit pas ces choses) sont écartés
  const sansCommentaires = (s) => s.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
  const texte = sansCommentaires(f) + sansCommentaires(lire("src/app/devenir-recruteur/DevenirRecruteurClient.jsx"));
  for (const interdit of ["310 000", "TikTok", "LinkedIn", "5 fois", "ATS", "offres par mois", "consultations de CV", "analyses", "Wave", "PayPal", "Visa"]) {
    expect(texte, interdit).not.toContain(interdit);
  }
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
