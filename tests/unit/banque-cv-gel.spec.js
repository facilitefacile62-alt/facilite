const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Gel de la banque de CV (11/12/2026).
 *
 * Les 773 CV de la banque ont été importés sans accord des personnes concernées. Tant que la campagne de consentement n'a pas
 * eu lieu : plus aucun import, plus aucun envoi de texte de CV à l'IA, plus aucune recherche sur ces CV. Rien n'est supprimé.
 * Le gel est une constante de code (banqueCvGel.js), PAS un interrupteur en base : rouvrir l'interrupteur « Analyse IA »
 * pour une question de crédits ne doit jamais rouvrir la banque.
 */
const lire = (p) => fs.readFileSync(path.join(__dirname, "../..", p), "utf8").replace(/\r\n/g, "\n");

const GEL = "src/lib/banqueCvGel.js";
const IA = "src/lib/banqueCvIA.js";
const IMPORTER = "src/app/api/admin/banque-cv/importer/route.js";
const RECHERCHER = "src/app/api/admin/banque-cv/rechercher/route.js";
const LISTE = "src/app/api/admin/banque-cv/route.js";
const ECRAN = "src/components/BanqueCvTab.jsx";

test.describe("Banque de CV : gel (consentement non recueilli)", () => {
  test("le gel est une constante de code à true, sans lecture de la base", () => {
    const src = lire(GEL);
    expect(src).toContain("export const BANQUE_CV_GELEE = true;");
    expect(src).not.toMatch(/feature_flags|getSupabaseAdmin|process\.env/);
  });

  test("les trois fonctions qui envoient un texte de CV à un service externe refusent en premier", () => {
    const src = lire(IA);
    for (const nom of ["categoriserCv", "embarquerTexte", "diagnostiquerCandidats"]) {
      const debut = src.indexOf(`export async function ${nom}(`);
      expect(debut, nom).toBeGreaterThan(-1);
      const corps = src.slice(debut, src.indexOf("{", debut) + 80);
      expect(corps, nom).toContain("refuserSiBanqueGelee();");
    }
    // et le refus précède l'appel réseau / la lecture de la clé
    expect(src.indexOf("refuserSiBanqueGelee();", src.indexOf("export async function embarquerTexte("))).toBeLessThan(
      src.indexOf("await fetch(", src.indexOf("export async function embarquerTexte("))
    );
  });

  test("l'interrupteur IA se lit « fermé » dès que la banque est gelée, avant toute lecture en base", () => {
    const src = lire(IA);
    const corps = src.slice(src.indexOf("export async function iaBanqueCvOuverte"), src.indexOf("// Plafond dédié"));
    expect(corps).toContain("if (BANQUE_CV_GELEE) return false;");
    expect(corps.indexOf("if (BANQUE_CV_GELEE) return false;")).toBeLessThan(corps.indexOf("feature_flags"));
  });

  test("import : 423 juste après le contrôle administrateur, avant la lecture du formulaire, du fichier, du stockage et de l'IA", () => {
    const src = lire(IMPORTER);
    const garde = src.indexOf("if (BANQUE_CV_GELEE) {");
    expect(garde).toBeGreaterThan(-1);
    expect(src.indexOf("const { admin, user, error } = await authorizeAdmin(req);")).toBeLessThan(garde);
    for (const apres of ["await iaBanqueCvOuverte()", "await req.formData()", "extractTextFromFile(", ".upload(", "await categoriserCv(", "await embarquerTexte("]) {
      const i = src.indexOf(apres);
      expect(i, apres).toBeGreaterThan(-1);
      expect(garde, apres).toBeLessThan(i);
    }
    expect(src).toMatch(/banque_gelee: true \}, \{ status: 423 \}/);
  });

  test("recherche : 423 avant le quota et avant tout appel IA, message de gel (pas « crédits à recharger »)", () => {
    const src = lire(RECHERCHER);
    const garde = src.indexOf("if (BANQUE_CV_GELEE) {");
    expect(garde).toBeGreaterThan(-1);
    expect(garde).toBeLessThan(src.indexOf("await iaBanqueCvOuverte()"));
    expect(garde).toBeLessThan(src.indexOf("await checkBanqueCvQuota("));
    expect(garde).toBeLessThan(src.indexOf("await embarquerTexte(poste)"));
    expect(garde).toBeLessThan(src.indexOf("await diagnostiquerCandidats("));
    expect(src).toMatch(/banque_gelee: true, error: MESSAGE_BANQUE_CV_GELEE \}, \{ status: 423 \}/);
  });

  test("la liste reste en lecture et annonce le gel ; la suppression n'est pas touchée", () => {
    const src = lire(LISTE);
    expect(src).toContain("banqueGelee: BANQUE_CV_GELEE");
    // la route GET ne bloque pas la lecture : le gel n'y fait pas de return anticipé
    const get = src.slice(src.indexOf("export async function GET"), src.indexOf("export async function DELETE"));
    expect(get).not.toMatch(/if \(BANQUE_CV_GELEE\)/);
  });

  test("l'écran : bandeau de gel, recherche et import désactivés, garde dans chaque action, jamais ouvert avant la réponse du serveur", () => {
    const src = lire(ECRAN);
    expect(src).toContain("const [banqueGelee, setBanqueGelee] = useState(true);");
    expect(src).toContain('data-testid="banque-cv-gelee"');
    expect(src).toContain("if (typeof data.banqueGelee === \"boolean\") setBanqueGelee(data.banqueGelee);");
    // deux blocs (recherche, import) deviennent des fieldset désactivés
    expect((src.match(/<fieldset disabled=\{banqueGelee\}/g) || []).length).toBe(2);
    expect((src.match(/<\/fieldset>/g) || []).length).toBe(2);
    // gardes dans les trois actions
    expect(src).toContain("if (banqueGelee || poste.trim().length < 2) return;");
    expect(src).toContain("if (banqueGelee || !fichierCv) return;");
    expect(src).toContain("if (banqueGelee || fichiersGroupe.length === 0) return;");
  });

  test("aucun autre fichier du dépôt n'appelle l'IA de la banque sans passer par ces fonctions gelées", () => {
    const racine = path.join(__dirname, "../../src");
    const fichiers = [];
    const parcourir = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) parcourir(p);
        else if (/\.(js|jsx|ts|tsx)$/.test(e.name)) fichiers.push(p);
      }
    };
    parcourir(racine);
    const attendus = new Set(["lib/banqueCvIA.js", "app/api/admin/banque-cv/importer/route.js", "app/api/admin/banque-cv/rechercher/route.js"]);
    const trouves = new Set();
    for (const f of fichiers) {
      const src = fs.readFileSync(f, "utf8");
      if (/\b(categoriserCv|diagnostiquerCandidats)\b/.test(src) || /from "@\/lib\/banqueCvIA"/.test(src)) {
        trouves.add(path.relative(racine, f).replace(/\\/g, "/"));
      }
    }
    for (const t of trouves) {
      expect(attendus.has(t) || t === "app/api/admin/banque-cv/route.js", `${t} utilise banqueCvIA hors des fichiers prévus`).toBe(true);
    }
  });
});
