const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

/**
 * Matériel du test de qualité de Gemini (scripts/qualite-gemini-cv/) : 3 CV INVENTÉS, une notation, un lanceur. Décision du 11/12/2026 : on garde Gemini payant pour
 * toutes les données de candidats ; le test réel ne se lance QU'APRÈS « Gemini est rechargé ». Ces tests-ci n'appellent AUCUN réseau : ils vérifient que le matériel est
 * sain (les CV sont bien factices, la notation repère les erreurs et les inventions, le lanceur refuse de partir sans --go et n'affiche jamais la clé).
 */
const racine = path.join(__dirname, "../..");
const dossier = path.join(racine, "scripts/qualite-gemini-cv");
const lire = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const cvs = () => import("../../scripts/qualite-gemini-cv/cv-fictifs.mjs");
const notation = () => import("../../scripts/qualite-gemini-cv/notation.mjs");
const reference = () => JSON.parse(lire(path.join(dossier, "sorties-reference.json")));

function lancer(args, env = {}) {
  const base = { ...process.env };
  for (const k of ["GEMINI_API_KEY", "GOOGLE_API_KEY", "GOOGLE_GENAI_API_KEY"]) delete base[k];
  return spawnSync(process.execPath, [path.join(dossier, "mesurer.mjs"), ...args], { env: { ...base, ...env }, encoding: "utf8", timeout: 30000 });
}

test("les 3 CV sont inventés : e-mails en example.com, téléphones factices, une vérité complète pour chacun", async () => {
  const { CV_FICTIFS } = await cvs();
  expect(CV_FICTIFS).toHaveLength(3);
  for (const cv of CV_FICTIFS) {
    const emails = cv.texte.match(/[\w.+-]+@[\w.-]+\.\w+/g) || [];
    for (const e of emails) expect(e, cv.id).toMatch(/@example\.com$/);
    const numeros = cv.texte.match(/\b\d{2} \d{3} \d{2} \d{2}\b/g) || [];
    expect(numeros.length, `${cv.id} : au moins un numéro`).toBeGreaterThan(0);
    for (const num of numeros) expect(num, `${cv.id} : numéro factice`).toMatch(/^\d{2} 000 /);
    expect(cv.verite.nom.length).toBeGreaterThan(0);
    expect(cv.verite.experiences.length).toBeGreaterThan(0);
  }
  // Le CV 3 contient volontairement des informations ABSENTES (test d'invention).
  expect(CV_FICTIFS[2].verite.email).toBeNull();
  expect(CV_FICTIFS[2].verite.pieges.length).toBeGreaterThanOrEqual(4);
});

test("la notation donne 100 % aux sorties de référence (82 contrôles) et sait repérer une erreur, une invention et une confusion", async () => {
  const { CV_FICTIFS } = await cvs();
  const { noter, verdict, extraireJson } = await notation();
  const ref = reference();
  let total = 0;
  for (const cv of CV_FICTIFS) {
    const note = noter(ref[cv.id.slice(0, 3)], cv.verite);
    expect(note.pts, cv.id).toBe(note.max);
    expect(note.piegesReussis).toBe(note.pieges);
    expect(verdict(note)).toBe(true);
    total += note.max;
  }
  expect(total).toBe(82);

  // Erreur : le nom de l'entreprise change → un contrôle de moins, mais le seuil de 95 % peut encore passer ; les pièges, eux, ne pardonnent pas.
  const cv1 = JSON.parse(JSON.stringify(ref.CV1));
  cv1.contacts.email = "";
  expect(noter(cv1, CV_FICTIFS[0].verite).manques).toContain("e-mail");

  // Invention : un e-mail apparaît alors que le CV n'en contient aucun → piège raté → verdict faux, même si tout le reste est juste.
  const cv3 = JSON.parse(JSON.stringify(ref.CV3));
  cv3.contacts.email = "khady.mbaye@example.com";
  const note3 = noter(cv3, CV_FICTIFS[2].verite);
  expect(note3.piegesReussis).toBeLessThan(note3.pieges);
  expect(verdict(note3)).toBe(false);

  // Confusion : la personne de référence est prise pour une expérience → piège raté.
  const cv2 = JSON.parse(JSON.stringify(ref.CV2));
  cv2.experiences_professionnelles.push({ entreprise: "SENTEL Télécom", poste: "DRH Alioune Gaye", dates: "", description: "" });
  expect(verdict(noter(cv2, CV_FICTIFS[1].verite))).toBe(false);

  // Réponse vide : aucune note ne dépasse le seuil.
  expect(verdict(noter({}, CV_FICTIFS[0].verite))).toBe(false);

  // Lecture du JSON : balises de code et texte autour acceptés, réponse vide refusée.
  expect(extraireJson('Voici :\n```json\n{"a": 1}\n```')).toEqual({ a: 1 });
  expect(() => extraireJson("")).toThrow();
});

test("le lanceur : --a-blanc ne fait aucune requête, sans option il refuse (code 2), --go sans clé refuse (code 2) et n'envoie rien", async () => {
  const blanc = lancer(["--a-blanc"]);
  expect(blanc.status, blanc.stderr).toBe(0);
  expect(blanc.stdout).toContain("Aucune requête réseau");
  expect(blanc.stdout).not.toContain("INSUFFISANT");

  const rien = lancer([]);
  expect(rien.status).toBe(2);

  const sansCle = lancer(["--go"]);
  expect(sansCle.status).toBe(2);
  expect(sansCle.stderr).toContain("Rien n'a été envoyé");
});

test("le lanceur reprend l'appel de production (mêmes prompt, température et fonction), n'affiche jamais la clé et exige --go", async () => {
  const script = lire(path.join(dossier, "mesurer.mjs"));
  const route = lire(path.join(racine, "src/app/api/parse-document/route.js"));
  // Même texte utilisateur et même température que la route en mode prudent.
  expect(script).toContain("Voici le texte du document à analyser :");
  expect(route).toContain("Voici le texte du document à analyser :");
  expect(script).toContain("temperature: 0.1");
  expect(script).toContain("appelerGeminiTexte");
  expect(script).toContain("json: true");
  // Aucune sortie ne contient la clé : elle ne passe que par `env`, jamais dans un console.log.
  expect(script).not.toMatch(/console\.(log|error)\([^;]*\b(env\.GEMINI_API_KEY|env\.GOOGLE_API_KEY|env\.GOOGLE_GENAI_API_KEY|secret)\b/);
  expect(script).toContain("nettoyer");
  // Le test payant ne part que sur --go.
  expect(script).toMatch(/args\.includes\("--go"\)\) return mesurer\(\)/);
});
