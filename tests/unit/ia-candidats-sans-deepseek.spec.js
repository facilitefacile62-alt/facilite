const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Décision du 11/12/2026 : option PRUDENTE, préparée et NON activée. Avec la variable IA_CANDIDATS_SANS_DEEPSEEK, les routes qui envoient des données
 * personnelles de candidats à une IA n'appellent NI DeepSeek (Chine) NI Groq : Gemini payant, puis message honnête ou repli local, jamais de bascule.
 */
const racine = path.join(__dirname, "../..");
const lire = (p) => fs.readFileSync(path.join(racine, p), "utf8").replace(/\r\n/g, "\n");
const lib = () => import("../../src/lib/iaCandidats.js");

/** Routes qui envoient le texte d'un CV, une identité ou des données de candidats. */
const ROUTES_PRUDENTES = [
  "src/app/api/parse-document/route.js",
  "src/app/api/documents/classify/route.js",
  "src/app/api/diagnostic-cv/route.js",
  "src/app/api/cv/improve-text/route.js",
  "src/app/api/recruteur/rag-matching/route.js",
  "src/app/api/nlp/route.js",
  "src/app/api/magique/route.js",
];
/** Routes qui appellent DeepSeek sans donnée de candidat : annonces de produits (vendeurs) et question libre de l'assistant vocal (fonction fermée). */
const ROUTES_DEEPSEEK_SANS_DONNEE_CANDIDAT = ["src/app/api/marketplace/optimize-product/route.js", "src/app/api/voice-assistant/route.js"];

/** Faux fetch : mémorise les appels, renvoie les réponses programmées dans l'ordre (la dernière se répète). */
function fauxFetch(reponses) {
  const appels = [];
  const fn = async (url, init) => {
    appels.push({ url: String(url), init });
    const r = reponses[Math.min(appels.length - 1, reponses.length - 1)];
    if (r instanceof Error) throw r;
    return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.corps };
  };
  fn.appels = appels;
  return fn;
}
const reponseTexte = (texte) => ({ status: 200, corps: { candidates: [{ content: { parts: [{ text: texte }] } }] } });
const ENV_TEST = { GEMINI_API_KEY: "cle-de-test-factice" };

test("l'interrupteur : fermé par défaut, ouvert seulement par 1 / true / oui / on", async () => {
  const { candidatsSansDeepseek, VARIABLE_IA_CANDIDATS_SANS_DEEPSEEK } = await lib();
  expect(VARIABLE_IA_CANDIDATS_SANS_DEEPSEEK).toBe("IA_CANDIDATS_SANS_DEEPSEEK");
  for (const v of ["1", "true", "TRUE", "oui", "On", " 1 "]) expect(candidatsSansDeepseek({ IA_CANDIDATS_SANS_DEEPSEEK: v }), v).toBe(true);
  for (const v of ["0", "", "false", "non", "off", "2", undefined, null]) expect(candidatsSansDeepseek({ IA_CANDIDATS_SANS_DEEPSEEK: v }), String(v)).toBe(false);
  expect(candidatsSansDeepseek({})).toBe(false);
  expect(candidatsSansDeepseek(undefined)).toBe(false);
});

test("appelerGeminiTexte : sans clé, aucun appel réseau", async () => {
  const { appelerGeminiTexte } = await lib();
  const f = fauxFetch([reponseTexte("x")]);
  expect(await appelerGeminiTexte({ userPrompt: "bonjour", fetchImpl: f, env: {} })).toBeNull();
  expect(await appelerGeminiTexte({ userPrompt: "bonjour", fetchImpl: f, env: { GEMINI_API_KEY: "[VOTRE_CLE]" } })).toBeNull();
  expect(f.appels).toHaveLength(0);
});

test("appelerGeminiTexte : la clé voyage dans l'en-tête (jamais dans l'adresse), JSON demandé seulement si json=true", async () => {
  const { appelerGeminiTexte, MODELES_GEMINI_TEXTE } = await lib();
  const f = fauxFetch([reponseTexte('{"ok":true}')]);
  const texte = await appelerGeminiTexte({ systemPrompt: "SYS", userPrompt: "USR", json: true, temperature: 0.1, fetchImpl: f, env: ENV_TEST });
  expect(texte).toBe('{"ok":true}');
  expect(f.appels).toHaveLength(1);
  const { url, init } = f.appels[0];
  expect(url).toBe(`https://generativelanguage.googleapis.com/v1beta/models/${MODELES_GEMINI_TEXTE[0]}:generateContent`);
  expect(url).not.toContain("key=");
  expect(url).not.toContain(ENV_TEST.GEMINI_API_KEY);
  expect(init.headers["x-goog-api-key"]).toBe(ENV_TEST.GEMINI_API_KEY);
  const corps = JSON.parse(init.body);
  expect(corps.systemInstruction.parts[0].text).toBe("SYS");
  expect(corps.contents[0].parts[0].text).toBe("USR");
  expect(corps.generationConfig.responseMimeType).toBe("application/json");
  expect(corps.generationConfig.temperature).toBe(0.1);

  const f2 = fauxFetch([reponseTexte("texte libre")]);
  await appelerGeminiTexte({ userPrompt: "USR", fetchImpl: f2, env: ENV_TEST });
  const corps2 = JSON.parse(f2.appels[0].init.body);
  expect(corps2.generationConfig.responseMimeType).toBeUndefined();
  expect(corps2.systemInstruction).toBeUndefined();
});

test("appelerGeminiTexte : un refus (402 crédit épuisé, 404, 429) passe au modèle suivant ; tout refusé = null, et JAMAIS un autre fournisseur", async () => {
  const { appelerGeminiTexte, MODELES_GEMINI_TEXTE } = await lib();
  const f = fauxFetch([{ status: 402, corps: {} }, { status: 404, corps: {} }, reponseTexte("réponse du dernier modèle")]);
  expect(await appelerGeminiTexte({ userPrompt: "u", fetchImpl: f, env: ENV_TEST })).toBe("réponse du dernier modèle");
  expect(f.appels.map((a) => a.url.split("/models/")[1].split(":")[0])).toEqual(MODELES_GEMINI_TEXTE);

  const tousRefuses = fauxFetch([{ status: 402, corps: {} }]);
  expect(await appelerGeminiTexte({ userPrompt: "u", fetchImpl: tousRefuses, env: ENV_TEST })).toBeNull();
  expect(tousRefuses.appels).toHaveLength(MODELES_GEMINI_TEXTE.length);
  for (const a of tousRefuses.appels) {
    expect(a.url.startsWith("https://generativelanguage.googleapis.com/")).toBe(true);
    expect(a.url).not.toMatch(/deepseek|groq/i);
  }
});

test("appelerGeminiTexte : réponse vide, exception réseau et délai dépassé donnent null sans lever, et rien de sensible n'est journalisé", async () => {
  const { appelerGeminiTexte } = await lib();
  const journal = [];
  const warnOrigine = console.warn;
  console.warn = (...args) => journal.push(args.join(" "));
  try {
    const vide = fauxFetch([{ status: 200, corps: { candidates: [{ content: { parts: [{ text: "   " }] } }] } }]);
    expect(await appelerGeminiTexte({ userPrompt: "TEXTE-SECRET-DU-CV", fetchImpl: vide, env: ENV_TEST })).toBeNull();

    const panne = fauxFetch([new Error("ECONNRESET")]);
    expect(await appelerGeminiTexte({ userPrompt: "TEXTE-SECRET-DU-CV", fetchImpl: panne, env: ENV_TEST })).toBeNull();

    // Un fetch qui ne répond jamais mais respecte l'abandon : le délai borne l'attente.
    const muet = (url, init) => new Promise((_, rejeter) => init.signal.addEventListener("abort", () => rejeter(Object.assign(new Error("abandon"), { name: "AbortError" }))));
    const debut = Date.now();
    expect(await appelerGeminiTexte({ userPrompt: "TEXTE-SECRET-DU-CV", fetchImpl: muet, env: ENV_TEST, delaiMs: 30 })).toBeNull();
    expect(Date.now() - debut).toBeLessThan(3000);
  } finally {
    console.warn = warnOrigine;
  }
  expect(journal.length).toBeGreaterThan(0);
  for (const ligne of journal) {
    expect(ligne).not.toContain("TEXTE-SECRET-DU-CV");
    expect(ligne).not.toContain(ENV_TEST.GEMINI_API_KEY);
  }
});

test("appelerGeminiTexte : accepte les trois noms de variable de clé", async () => {
  const { appelerGeminiTexte } = await lib();
  for (const nom of ["GEMINI_API_KEY", "GOOGLE_GENAI_API_KEY", "GOOGLE_API_KEY"]) {
    const f = fauxFetch([reponseTexte("ok")]);
    expect(await appelerGeminiTexte({ userPrompt: "u", fetchImpl: f, env: { [nom]: "cle-factice" } })).toBe("ok");
    expect(f.appels[0].init.headers["x-goog-api-key"]).toBe("cle-factice");
  }
});

test("chaque route qui envoie des données de candidats importe l'option et garde CHAQUE appel à DeepSeek ou Groq", async () => {
  for (const route of ROUTES_PRUDENTES) {
    const src = lire(route);
    expect(src, `${route} : import de iaCandidats`).toMatch(/from ["']@\/lib\/iaCandidats["']/);
    const appels = [...src.matchAll(/\.chat\.completions\.create\(/g)];
    expect(appels.length, `${route} : au moins un appel DeepSeek/Groq existant`).toBeGreaterThan(0);
    for (const m of appels) {
      const avant = src.slice(Math.max(0, m.index - 1200), m.index);
      expect(avant, `${route} : appel non gardé à l'index ${m.index}`).toMatch(/!candidatsSansDeepseek\(\)|if \(candidatsSansDeepseek\(\)\) return null/);
    }
  }
});

test("toute route de src/app/api qui appelle DeepSeek est soit protégée par l'option, soit déclarée sans donnée de candidat (liste figée)", async () => {
  const dossier = path.join(racine, "src/app/api");
  const routes = [];
  (function parcourir(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) parcourir(p);
      else if (e.name === "route.js") routes.push(path.relative(racine, p).replace(/\\/g, "/"));
    }
  })(dossier);
  const appelantDeepseek = routes.filter((r) => /api\.deepseek\.com/.test(lire(r))).sort();
  expect(appelantDeepseek).toEqual([...ROUTES_PRUDENTES, ...ROUTES_DEEPSEEK_SANS_DONNEE_CANDIDAT].sort());
  // Les deux routes sans donnée de candidat n'utilisent pas l'option (elles restent sur DeepSeek, voulu).
  for (const r of ROUTES_DEEPSEEK_SANS_DONNEE_CANDIDAT) expect(lire(r)).not.toContain("iaCandidats");
});

test("en mode prudent : Gemini d'abord (import de CV, diagnostic, amélioration, matching), message honnête, pas de score ni de résumé inventés", async () => {
  const parse = lire("src/app/api/parse-document/route.js");
  expect(parse).toContain("appelerGeminiTexte({");
  expect(parse).toContain("...(replisRegex && candidatsSansDeepseek() ? { message: MESSAGE_ANALYSE_PARTIELLE } : {}),");
  // Le Gemini texte est essayé AVANT tout autre fournisseur.
  expect(parse.indexOf("appelerGeminiTexte({")).toBeLessThan(parse.indexOf("deepseek.chat.completions.create"));

  const diag = lire("src/app/api/diagnostic-cv/route.js");
  expect(diag).toContain("{ success: false, degraded: true, error: MESSAGE_ANALYSE_INDISPONIBLE }, { status: 503 }");
  expect(diag.indexOf("MESSAGE_ANALYSE_INDISPONIBLE }, { status: 503 }")).toBeLessThan(diag.indexOf("score_global: 65"));

  const improve = lire("src/app/api/cv/improve-text/route.js");
  expect(improve).toContain("? await improveWithGemini(parsed.data.text)");
  // Si Gemini échoue, le crédit est remboursé et l'utilisateur lit le message d'indisponibilité (chemin existant).
  expect(improve).toContain('"Le service de reformulation IA est momentanément indisponible."');

  const rag = lire("src/app/api/recruteur/rag-matching/route.js");
  expect(rag).toContain('verdict: "Analyse IA indisponible"');
  expect(rag).toContain("aiDegraded: !aiEvaluation,");
  expect(rag.indexOf("appelerGeminiTexte({")).toBeLessThan(rag.indexOf("deepseek.chat.completions.create"));

  const nlp = lire("src/app/api/nlp/route.js");
  expect(nlp.match(/message: MESSAGE_ANALYSE_PARTIELLE/g)).toHaveLength(2);
});

test("Groq est retiré d'improve-text et de rag-matching (modèle disparu : on supprime l'appel au lieu de changer de modèle)", async () => {
  for (const route of ["src/app/api/cv/improve-text/route.js", "src/app/api/recruteur/rag-matching/route.js"]) {
    const src = lire(route).replace(/^\s*\/\/.*$/gm, ""); // le code seul : les commentaires gardent l'historique de la décision
    expect(src, route).not.toMatch(/groq/i);
    expect(src, route).not.toContain("llama-3.3-70b-versatile");
    // DeepSeek reste le fournisseur du mode actuel (option fermée) et reste gardé par l'option prudente.
    expect(src, route).toContain("deepseek.chat.completions.create");
  }
  // Le matching garde son texte de repli ; le gros du texte du candidat n'a plus qu'un seul destinataire hors option : DeepSeek.
  expect(lire("src/app/api/cv/improve-text/route.js")).toContain("await improveWithDeepSeek(parsed.data.text)");
});

test("l'option reste fermée tant qu'on ne l'ouvre pas : aucune valeur par défaut ni fichier d'environnement ne l'active dans le dépôt", async () => {
  for (const f of ["vercel.json", "package.json", "next.config.mjs", "next.config.js", ".env.example"]) {
    const p = path.join(racine, f);
    if (fs.existsSync(p)) expect(lire(f), f).not.toMatch(/IA_CANDIDATS_SANS_DEEPSEEK\s*["']?\s*[:=]\s*["']?(1|true|oui|on)\b/i);
  }
  const src = lire("src/lib/iaCandidats.js");
  expect(src).not.toMatch(/process\.env\.IA_CANDIDATS_SANS_DEEPSEEK\s*=/);
});
