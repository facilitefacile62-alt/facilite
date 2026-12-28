const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Espace recruteur, formule Gratuit (décision du 11/12/2026) : cadenas sur Candidatures, filtres fermés, contact obligatoire pour publier.
 * Les candidatures déjà reçues restent visibles ; Essentiel et Pro gardent tri et filtres.
 */
const racine = path.join(__dirname, "../..");
const lire = (p) => fs.readFileSync(path.join(racine, p), "utf8").replace(/\r\n/g, "\n");
const contact = () => import("../../src/lib/contactObligatoire.js");

test("contactSuffisant : e-mail, lien ou WhatsApp suffisent ; rien ou valeurs vides ne suffisent pas", async () => {
  const { contactSuffisant } = await contact();
  expect(contactSuffisant({ email: "rh@alpha.sn" })).toBe(true);
  expect(contactSuffisant({ applicationEmail: "rh@alpha.sn" })).toBe(true);
  expect(contactSuffisant({ applicationUrl: "https://alpha.sn/postuler" })).toBe(true);
  expect(contactSuffisant({ externalLink: "https://wa.me/221770000000" })).toBe(true);
  expect(contactSuffisant({ phoneDigits: "221770000000" })).toBe(true);
  expect(contactSuffisant({})).toBe(false);
  expect(contactSuffisant()).toBe(false);
  expect(contactSuffisant({ email: "  ", applicationUrl: "", externalLink: "   ", phoneDigits: "" })).toBe(false);
  expect(contactSuffisant({ email: "pas-un-courriel", phoneDigits: "123" })).toBe(false);
  expect(contactSuffisant({ externalLink: "mailto:rh@alpha.sn" })).toBe(false); // un mailto n'est pas un lien : le courriel doit venir du champ e-mail
});

test("page recruteur : la formule est lue côté serveur, et le contact est exigé aux deux endroits où l'offre est enregistrée", () => {
  const src = lire("src/app/recruteur/page.js");
  expect(src).toContain('fetch("/api/recruteur/formule"');
  expect(src).toContain('const estGratuit = formuleRecruteur === "gratuit"');
  // inconnue (pas encore chargée ou erreur) = on ne bloque rien
  expect(src).toContain("const [formuleRecruteur, setFormuleRecruteur] = useState(null)");
  const gardes = src.split("estGratuit && !contactSuffisant(").length - 1;
  expect(gardes).toBe(2);
  expect(src.split("triggerToast(MESSAGE_CONTACT_OBLIGATOIRE)").length - 1).toBe(2);
});

test("onglet Candidatures : bandeau cadenas + filtres fermés en Gratuit, filtres actifs sinon, liste jamais vidée côté Gratuit", () => {
  const src = lire("src/app/recruteur/page.js");
  expect(src).toContain("{estGratuit && <CandidaturesVerrouillees nbAnciennes={myApplications.length} />}");
  // les 4 filtres + le tri sont désactivés en Gratuit
  for (const etiquette of ['aria-label="Filtrer par offre"', 'aria-label="Filtrer par statut"', 'aria-label="Score minimum"', 'aria-label="Ville du poste"']) {
    const i = src.indexOf(etiquette);
    expect(i, etiquette).toBeGreaterThan(-1);
    expect(src.slice(i, i + 400)).toContain("disabled={estGratuit}");
  }
  // en Gratuit, la fonction renvoie la liste TELLE QUELLE (les anciennes candidatures restent visibles, rien n'est filtré)
  const debut = src.indexOf("const candidaturesAffichees = (() => {");
  expect(debut).toBeGreaterThan(-1);
  expect(src.slice(debut, debut + 200)).toContain("if (estGratuit) return liste;");
  // les critères de la décision : offre, statut, score minimum, ville, tri par score
  const corps = src.slice(debut, debut + 1200);
  for (const critere of ["filtreOffre", "filtreStatut", "scoreMin", "filtreVille", "sortByScore"]) expect(corps).toContain(critere);
});

test("bandeau cadenas (site) : propose Essentiel, annonce que les anciennes candidatures restent visibles", () => {
  const src = lire("src/components/CandidaturesVerrouillees.jsx");
  expect(src).toContain("Passez à Essentiel");
  expect(src).toContain('href="/devenir-recruteur#formules"');
  expect(src).toContain("reçues avant ce changement restent visibles");
});

test("l'app iPhone n'a aucun espace recruteur : aucun cadenas, prix ni lien vers les formules à y mettre", () => {
  const sources = [];
  const parcourir = (dossier) => {
    for (const nom of fs.readdirSync(dossier, { withFileTypes: true })) {
      if (nom.name === "node_modules" || nom.name === "contenu-genere") continue;
      const complet = path.join(dossier, nom.name);
      if (nom.isDirectory()) parcourir(complet);
      else if (/\.(ts|tsx|js|jsx)$/.test(nom.name)) sources.push(complet);
    }
  };
  parcourir(path.join(racine, "mobile/src"));
  const utilisent = sources.filter((f) => fs.readFileSync(f, "utf8").includes("get_recruiter_candidatures"));
  expect(utilisent).toEqual([]);
  const lienFormules = sources.filter((f) => fs.readFileSync(f, "utf8").includes("devenir-recruteur"));
  expect(lienFormules).toEqual([]);
});
