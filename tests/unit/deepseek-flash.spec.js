const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * 11/12/2026 : « deepseek-chat » (ancien alias annoncé arrêté le 24/07/2026, absent de GET /models) est remplacé partout par « deepseek-flash » avec la
 * réflexion DÉSACTIVÉE. Sans ce second réglage, deepseek-flash réfléchit par défaut : avec une limite courte (assistant vocal : 60 jetons) ou en mode JSON,
 * le contenu revient vide. Le nom et le réglage vivent à un seul endroit : src/lib/deepseekModele.js.
 */
const racine = path.join(__dirname, "../..");
const lire = (p) => fs.readFileSync(path.join(racine, p), "utf8").replace(/\r\n/g, "\n");
const lib = () => import("../../src/lib/deepseekModele.js");

const ROUTES = [
  "src/app/api/cv/improve-text/route.js",
  "src/app/api/diagnostic-cv/route.js",
  "src/app/api/documents/classify/route.js",
  "src/app/api/magique/route.js",
  "src/app/api/marketplace/optimize-product/route.js",
  "src/app/api/nlp/route.js",
  "src/app/api/parse-document/route.js",
  "src/app/api/recruteur/rag-matching/route.js",
  "src/app/api/voice-assistant/route.js",
];

function listerSources(dossier, sortie = []) {
  for (const e of fs.readdirSync(path.join(racine, dossier), { withFileTypes: true })) {
    const rel = `${dossier}/${e.name}`;
    if (e.isDirectory()) listerSources(rel, sortie);
    else if (/\.(js|jsx|ts|tsx|mjs)$/.test(e.name)) sortie.push(rel);
  }
  return sortie;
}

test("le réglage commun : deepseek-flash, réflexion désactivée, figé", async () => {
  const { MODELE_DEEPSEEK, REGLAGES_DEEPSEEK } = await lib();
  expect(MODELE_DEEPSEEK).toBe("deepseek-flash");
  expect(REGLAGES_DEEPSEEK).toEqual({ model: "deepseek-flash", thinking: { type: "disabled" } });
  expect(Object.isFrozen(REGLAGES_DEEPSEEK)).toBe(true);
  expect(Object.isFrozen(REGLAGES_DEEPSEEK.thinking)).toBe(true);
});

test("les 9 routes utilisent le réglage commun, chaque appel DeepSeek, et plus aucun nom en dur", () => {
  expect(ROUTES).toHaveLength(9);
  for (const f of ROUTES) {
    const r = lire(f);
    expect(r, f).toMatch(/import \{ REGLAGES_DEEPSEEK \} from ["']@\/lib\/deepseekModele["'];/);
    const appels = r.match(/deepseek\.chat\.completions\.create\(\{/g) || [];
    expect(appels.length, `${f} : au moins un appel DeepSeek`).toBeGreaterThan(0);
    // chaque appel commence par le réglage commun (nom du modèle + réflexion désactivée)
    expect((r.match(/deepseek\.chat\.completions\.create\(\{\s*\.\.\.REGLAGES_DEEPSEEK,/g) || []).length, f).toBe(appels.length);
    expect(r, f).not.toContain("deepseek-chat");
  }
});

test("aucun fichier du site ne nomme encore « deepseek-chat » (hors le commentaire d'explication du réglage commun)", () => {
  const restes = listerSources("src").filter((f) => f !== "src/lib/deepseekModele.js" && lire(f).includes("deepseek-chat"));
  expect(restes).toEqual([]);
  // l'unique mention restante explique pourquoi on a changé : elle est dans un commentaire
  const lignes = lire("src/lib/deepseekModele.js").split("\n").filter((l) => l.includes("deepseek-chat"));
  expect(lignes.length).toBeGreaterThan(0);
  for (const l of lignes) expect(l.trim().startsWith("//")).toBe(true);
});

test("l'assistant vocal (60 jetons de sortie) est le cas qui exige la réflexion désactivée : le plafond est bien présent à côté du réglage", () => {
  const r = lire("src/app/api/voice-assistant/route.js");
  expect(r).toMatch(/\.\.\.REGLAGES_DEEPSEEK,[\s\S]{0,300}max_tokens: 60,/);
});

test("migration : seul le défaut de la colonne change, aucune donnée n'est touchée", () => {
  const sql = lire("supabase/migrations/20261211150000_assistant_ai_modele_par_defaut.sql");
  const sansCommentaires = sql.replace(/--.*$/gm, "").trim();
  expect(sansCommentaires).toBe("ALTER TABLE public.assistant_ai_config ALTER COLUMN selected_model SET DEFAULT 'deepseek-flash';");
  expect(sql).toContain("SET DEFAULT 'deepseek-chat';"); // le retour arrière est écrit en tête
});
