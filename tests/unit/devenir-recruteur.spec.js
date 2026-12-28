const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Page publique « Devenir recruteur » — 06-07/12/2026. Formules fixées par l'utilisateur : Gratuit 0, Essentiel 15 000, Pro 35 000 (FCFA PAR MOIS).
 * Ces tests relisent les sources ; l'affichage a été mesuré dans un navigateur (ordinateur 1280 px, téléphone 390 px).
 */
const racine = path.join(__dirname, "../..");
const lire = (p) => fs.readFileSync(path.join(racine, p), "utf8").replace(/\r\n/g, "\n");
// texte visible seulement : les commentaires (qui expliquent pourquoi on n'écrit pas certaines choses) sont écartés
const sansCommentaires = (t) => t.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");

test("/devenir-recruteur est visible sans compte : route publique dans le proxy, page serveur avec canonique", () => {
  const proxy = lire("src/proxy.js");
  const bloc = proxy.slice(proxy.indexOf("const PUBLIC_BROWSABLE_ROUTES = ["), proxy.indexOf("// Comparaison par segment de chemin"));
  expect(bloc).toContain('"/devenir-recruteur"');
  const page = lire("src/app/devenir-recruteur/page.js");
  expect(page).toContain('canonicalMetadata("/devenir-recruteur")');
  expect(page).toContain("DevenirRecruteurClient");
  expect(page).not.toContain('"use client"'); // wrapper serveur : les métadonnées restent côté serveur
});

test("les trois formules de l'utilisateur, en FCFA par mois : Gratuit 0, Essentiel 15 000, Pro 35 000 (Recommandée)", () => {
  const f = lire("src/lib/formulesRecruteur.js");
  const bloc = f.slice(f.indexOf("export const FORMULES_RECRUTEUR"), f.indexOf("/** Le badge"));
  expect([...bloc.matchAll(/id: "([a-z]+)"/g)].map((m) => m[1])).toEqual(["gratuit", "essentiel", "pro"]);
  expect([...bloc.matchAll(/prixFcfa: (\d+),/g)].map((m) => m[1])).toEqual(["0", "15000", "35000"]);
  expect([...bloc.matchAll(/nom: "([^"]+)"/g)].map((m) => m[1])).toEqual(["Gratuit", "Essentiel", "Pro"]);
  expect([...bloc.matchAll(/offres: "([^"]+)"/g)].map((m) => m[1])).toEqual(["1 offre active", "Jusqu’à 5 offres actives", "Offres illimitées"]);
  expect([...bloc.matchAll(/recommandee: (true|false)/g)].map((m) => m[1])).toEqual(["false", "false", "true"]);
  // règle du 11/12/2026 : publier est gratuit partout ; candidatures reçues dans Facilité, tri et filtres, messagerie et matching IA seulement sur Essentiel et Pro
  const parFormule = bloc.split(/\n  \{\n/).slice(1);
  expect(parFormule).toHaveLength(3);
  const inclus = parFormule.map((b1) => (b1.match(/\n    inclus: \[(.*)\],/) || [])[1] || "");
  const payant = ["Candidatures reçues dans Facilité", "Tri et filtres", "Messagerie avec les candidats", "Matching IA"];
  for (const i of [0, 1, 2]) expect(inclus[i]).toContain("Publication avec le publieur");
  expect(inclus[0]).toContain("Les candidats vous contactent par votre e-mail, WhatsApp ou lien");
  for (const mot of payant) expect(inclus[0], mot).not.toContain(mot);
  expect(parFormule[0]).toContain('nonInclus: ["Candidatures reçues dans Facilité", "Tri et filtres des candidatures"]');
  for (const i of [1, 2]) {
    for (const mot of payant) expect(inclus[i], mot).toContain(mot);
    expect(parFormule[i]).not.toContain("nonInclus");
  }
  // l'affichage dit « par mois »
  const c = lire("src/app/devenir-recruteur/DevenirRecruteurClient.jsx");
  expect(c).toContain("par mois");
  expect(c).toContain("Recommandée");
  expect(c).toContain("formule.nonInclus");
  expect(c).toContain("Non inclus : ");
});

test("la page ne promet plus les candidatures dans Facilité à tout le monde : étape 3, bandeau et FAQ disent que c'est payant, et que le contact est obligatoire pour publier", () => {
  const f = lire("src/lib/formulesRecruteur.js");
  const c = lire("src/app/devenir-recruteur/DevenirRecruteurClient.jsx");
  expect(f).toContain("publiez vos offres gratuitement. Avec Essentiel ou Pro, vous recevez aussi les candidatures dans Facilité");
  expect(c).toContain("Publiez vos offres gratuitement. Avec une formule payante, recevez les candidatures");
  expect(f).toContain("Que comprend la formule Gratuit ?");
  expect(f).toContain("Un contact est obligatoire dans l’offre (e-mail, WhatsApp ou lien)");
  expect(f).toContain("Recevoir les candidatures dans Facilité et les filtrer demande Essentiel");
});

test("rien n'est promis qui n'existe pas : aucune option « Bientôt », aucune CVthèque dans les formules, badge pour tous, pas de noms ni de présentation de concurrents", () => {
  const f = lire("src/lib/formulesRecruteur.js");
  const c = lire("src/app/devenir-recruteur/DevenirRecruteurClient.jsx");
  const texte = sansCommentaires(f) + sansCommentaires(c);
  for (const interdit of ["Bientôt", "CVthèque", "Gold", "Premium", "Business", "Découverte", "line-through", "310 000", "5 fois", "TikTok", "Wave", "PayPal", "Visa", "Chèque", "Orange Money"])
    expect(texte, interdit).not.toContain(interdit);
  expect(f).not.toContain("LIGNES_FORMULES");
  // le badge n'est pas une option payante
  expect(f).toContain("Le badge « Recruteur vérifié » est pour tous");
  expect(f).toContain("formule gratuite comprise");
  expect(c).toContain("BADGE_VERIFIE.titre");
  // ce qui est annoncé existe : candidatures + CV, messagerie, matching IA dans l'espace recruteur
  const p = lire("src/app/recruteur/page.js");
  // les candidatures et leur CV sont dans la boîte de réception par offre (le CV s'ouvre par une route serveur, lien signé de 60 secondes)
  expect(p).toContain("<BoiteReception");
  expect(p).toContain('setActiveTab("rag-matching")');
  expect(p).toContain("/api/recruteur/rag-matching");
  expect(lire("src/components/RecruteurSidebar.jsx")).toContain('href="/messagerie"');
});

test("« Choisir cette formule » : sans compte → inscription puis retour, connecté → envoi de la demande (POST), état « Demande envoyée » ; la formule gratuite n'a rien à demander", () => {
  const c = lire("src/app/devenir-recruteur/DevenirRecruteurClient.jsx");
  expect(c).toContain("const { user, session } = useAuth();");
  expect(c).toContain('"/register?redirect=%2Fdevenir-recruteur%23formules"');
  expect(c).toContain('user ? "/recruteur" : "/register?redirect=%2Frecruteur"');
  expect(c).toContain("Choisir cette formule");
  expect(c).toContain('fetch("/api/recruteur/formule"');
  expect(c).toContain('method: "POST"');
  expect(c).toContain("Demande envoyée");
  expect(c).toContain("FORMULES_DEMANDABLES.includes(");
  expect(c).toContain('id="formules"');
  expect(c).toContain('href="#formules"');
  // l'aperçu de l'espace reprend la vraie liste des rubriques, pas une copie qui dériverait — SAUF la CVthèque, retirée de la présentation
  // tant que la Banque de données est fermée (décision A de l'utilisateur, 07/12/2026)
  expect(c).toContain('import { ONGLETS_RECRUTEUR } from "@/components/RecruteurSidebar";');
  expect(c).toContain('ONGLETS_RECRUTEUR.filter((onglet) => onglet.id !== "cvtheque").map(');
  expect(lire("src/components/RecruteurSidebar.jsx")).toContain('id: "cvtheque"'); // la rubrique existe toujours dans l'espace lui-même
  expect(lire("src/lib/formulesRecruteur.js")).toContain('export const FORMULES_DEMANDABLES = ["essentiel", "pro"];');
});

test("route /api/recruteur/formule : connecté obligatoire, formule contrôlée, tout filtré sur user.id, aucune formule ne peut s'attribuer, e-mail à l'administrateur sans jamais bloquer", () => {
  const r = lire("src/app/api/recruteur/formule/route.js");
  expect(r).toContain("requireUser(req");
  expect(r).toContain("checkRateLimit(user.id)");
  expect(r).toContain("FORMULES_DEMANDABLES.includes(plan)");
  expect(r).toContain('.eq("user_id", user.id)');
  expect(r).toContain('admin.rpc("creer_demande_formule_recruteur", { p_user_id: user.id, p_plan: plan })');
  // l'utilisateur ne peut écrire QUE une demande : jamais dans recruiter_plans
  expect(r).not.toMatch(/from\("recruiter_plans"\)\s*\.(insert|update|upsert|delete)/);
  expect(r).toContain("envoyerEmailDemandeFormule(");
  const e = lire("src/lib/demandeFormuleEmail.js");
  expect(e).toContain("echapper(nom)"); // le nom saisi par l'utilisateur est échappé dans l'e-mail
  expect(e).toContain("return { delivered: false");
  expect(e).not.toMatch(/throw /);
});

test("écran d'administration : demandes à activer/refuser, activer ou désactiver une formule, réservé aux administrateurs", () => {
  const api = lire("src/app/api/admin/formules-recruteurs/route.js");
  expect(api).toContain("isCallerAdmin(admin, user.id)");
  expect(api).toContain('admin.rpc("traiter_demande_formule_recruteur"');
  expect(api).toContain('admin.rpc("changer_formule_recruteur"');
  expect(api).toContain("status: 403");
  const page = lire("src/app/admin/formules-recruteurs/page.js");
  for (const texte of ["Activer la formule", "Refuser", "Désactiver", "Réactiver", "Demandes en attente"]) expect(page, texte).toContain(texte);
  expect(page).toContain('ligne?.role !== "admin"');
  expect(lire("src/components/AdminSidebar.jsx")).toContain('href: "/admin/formules-recruteurs"');
});

test("migration : tables réservées à service_role (RLS, aucun droit), une seule demande en attente par recruteur, fonctions SECURITY DEFINER à search_path vide réservées à service_role", () => {
  const sql = lire("supabase/migrations/20261207100000_formules_recruteurs.sql");
  for (const t of ["recruiter_plans", "recruiter_plan_requests"]) {
    expect(sql).toContain(`ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY;`);
    expect(sql).toContain(`REVOKE ALL ON public.${t} FROM PUBLIC, anon, authenticated;`);
  }
  expect(sql).not.toMatch(/CREATE POLICY/);
  expect(sql).not.toMatch(/GRANT (SELECT|INSERT|UPDATE|DELETE|ALL)[^;]*TO[^;]*(anon|authenticated)/);
  expect(sql).toContain("WHERE status = 'pending'");
  expect(sql).toContain("CHECK (plan IN ('essentiel', 'pro'))");
  const fonctions = [...sql.matchAll(/CREATE OR REPLACE FUNCTION public\.(\w+)\(/g)].map((m) => m[1]);
  expect(fonctions).toEqual(["creer_demande_formule_recruteur", "traiter_demande_formule_recruteur", "changer_formule_recruteur"]);
  expect([...sql.matchAll(/SECURITY DEFINER\nSET search_path = ''/g)]).toHaveLength(3);
  for (const nom of fonctions) {
    expect(sql).toMatch(new RegExp(`REVOKE ALL ON FUNCTION public\\.${nom}\\([^)]*\\) FROM PUBLIC, anon, authenticated;`));
    expect(sql).toMatch(new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${nom}\\([^)]*\\) TO service_role;`));
  }
});

test("la vue du recruteur non vérifié renvoie vers la présentation", () => {
  const p = lire("src/app/recruteur/page.js");
  expect(p).toContain('href="/devenir-recruteur"');
  expect(p.indexOf('href="/devenir-recruteur"')).toBeGreaterThan(p.indexOf("Accréditation entreprise requise"));
  expect(fs.existsSync(path.join(racine, "src/app/recruteurs/[id]/page.js"))).toBe(true); // page entreprise publique
});
