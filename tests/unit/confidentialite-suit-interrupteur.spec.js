const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");
const ts = require("typescript");
const React = require("react");
const { renderToString } = require("react-dom/server");

/**
 * Décision du 11/12/2026 : la page /confidentialite doit SUIVRE l'interrupteur IA_CANDIDATS_SANS_DEEPSEEK toute seule.
 *  - interrupteur fermé (aujourd'hui) : le texte actuel (DeepSeek reçoit le texte des CV, Groq en secours) ;
 *  - interrupteur ouvert : les données de candidats ne vont jamais chez DeepSeek ni chez Groq, seulement chez Google (Gemini) ; Groq disparaît de la liste.
 * Ce test fait un rendu serveur RÉEL de la page dans les deux modes (React 19, comme le HTML envoyé par Vercel) et vérifie que ce qui est écrit correspond au mode,
 * puis que la page serveur lit bien l'interrupteur à chaque demande (sinon la page resterait figée sur le mode du build).
 */
const racine = path.join(__dirname, "../..");
const lire = (p) => fs.readFileSync(path.join(racine, p), "utf8").replace(/\r\n/g, "\n");

/** Charge un fichier JSX du dépôt (alias « @/ » = src/) en le transpilant ; « next/link » et les paquets viennent de node_modules. */
function chargerModule(rel) {
  const cache = new Map();
  const EXT = ["", ".js", ".jsx", ".mjs", "/index.js"];
  const resoudre = (base, nom) => {
    const brut = nom.startsWith("@/") ? path.join(racine, "src", nom.slice(2)) : path.resolve(path.dirname(base), nom);
    for (const e of EXT) if (fs.existsSync(brut + e) && fs.statSync(brut + e).isFile()) return brut + e;
    throw new Error("introuvable : " + nom);
  };
  const charger = (fichier) => {
    if (cache.has(fichier)) return cache.get(fichier).exports;
    const module_ = { exports: {} };
    cache.set(fichier, module_);
    const code = ts.transpileModule(fs.readFileSync(fichier, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    }).outputText;
    const exigence = (nom) => (nom === "react" ? React : nom.startsWith("@/") || nom.startsWith(".") ? charger(resoudre(fichier, nom)) : require(nom));
    new Function("exports", "require", "module", "React", code)(module_.exports, exigence, module_, React);
    return module_.exports;
  };
  return charger(path.join(racine, rel));
}
const chargerComposant = (rel) => chargerModule(rel).default;

const CONTENU = "src/app/confidentialite/ConfidentialiteContenu.jsx";
const rendre = (sansDeepseek) => renderToString(React.createElement(chargerComposant(CONTENU), { sansDeepseek }));
const texte = (html) =>
  html
    .replace(/<!--.*?-->/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
/** Section 8 seule (« Destinataires de vos Données ») : de son ouverture à la section suivante (Cookies). */
function section8(html) {
  const debut = html.indexOf('id="sous-traitants"');
  const fin = html.indexOf('id="cookies"');
  expect(debut, "section 8 introuvable").toBeGreaterThan(-1);
  expect(fin, "section 9 introuvable").toBeGreaterThan(debut);
  return html.slice(debut, fin);
}
const lignesPrestataires = (html) => (section8(html).match(/<li class="border-l-2 /g) || []).length;

test("mode actuel (interrupteur fermé) : la page garde le texte d'aujourd'hui — DeepSeek reçoit le texte des CV, en Chine ; Groq est cité en secours", async () => {
  const html = rendre(false);
  const s8 = texte(section8(html));
  expect(section8(html)).toContain('data-candidats-sans-deepseek="non"');
  expect(s8).toContain("pour DeepSeek, en Chine");
  expect(s8).toContain("est envoyé à DeepSeek, en Chine, qui le traite et le conserve et où la loi chinoise s'applique");
  expect(s8).toContain("ce texte peut être envoyé à Groq, aux États-Unis");
  expect(s8).toContain("sont envoyés à DeepSeek.");
  expect(s8).toContain("Principal destinataire pour");
  expect(s8).toContain("fournisseur principal pour le texte des CV");
  expect(s8).not.toContain("uniquement à Google");
  expect(s8).not.toContain("jamais envoyé à DeepSeek");
  // L'ancienne affirmation (« d'abord à Groq » pour le matching) n'existe plus : Groq n'est plus appelé par ces deux routes.
  expect(s8).not.toContain("d'abord à Groq");
  expect(s8).not.toContain("et d'abord");
  // Groq reste déclaré.
  expect(html).toContain(">Groq<span");
  const { FOURNISSEURS } = require_registre();
  expect(lignesPrestataires(html)).toBe(FOURNISSEURS.length);
});

test("mode prudent (interrupteur ouvert) : la page dit que les données de candidats ne vont jamais chez DeepSeek, seulement chez Google (Gemini) ; Groq disparaît de la liste", async () => {
  const html = rendre(true);
  const s8 = texte(section8(html));
  expect(section8(html)).toContain('data-candidats-sans-deepseek="oui"');
  expect(s8).toContain("est envoyé uniquement à Google (Gemini), aux États-Unis, dans le cadre de son offre payante");
  expect(s8).toContain("Il n'est jamais envoyé à DeepSeek, en Chine, ni à Groq");
  expect(s8).toContain("Aucune donnée de candidat (CV, profil, coordonnées, candidatures) n'est envoyée en Chine");
  expect(s8).toContain("à Google (Gemini) seulement");
  expect(s8).toContain("vos données ne sont envoyées à aucun autre prestataire à la place");
  // DeepSeek reste listé, mais pour ce qu'il reçoit vraiment encore : aucune donnée de candidat.
  expect(s8).toContain("uniquement des tâches sans donnée de candidat");
  expect(s8).toContain("annonce de la Marketplace");
  expect(s8).toContain("assistant vocal");
  expect(s8).toContain("Google (Gemini) — Traitement par intelligence artificielle — seul destinataire des données de candidats");
  // Plus aucune phrase d'envoi du CV à DeepSeek ni de secours Groq.
  for (const interdit of ["qui le traite et le conserve", "Principal destinataire pour", "fournisseur principal pour le texte des CV", "ce texte peut être envoyé à Groq", "sont envoyés à DeepSeek."]) {
    expect(s8, interdit).not.toContain(interdit);
  }
  // Groq est retiré de la liste ; son nom n'apparaît plus que dans la promesse « ni à Groq ».
  expect(html).not.toContain(">Groq<span");
  expect((s8.match(/Groq/g) || []).length).toBe(1);
  const { FOURNISSEURS } = require_registre();
  expect(lignesPrestataires(html)).toBe(FOURNISSEURS.length - 1);
});

test("le reste de la page est identique dans les deux modes (sections 1 à 7, 9 et 10) : l'interrupteur ne change que la section 8", async () => {
  const sans = (html) => html.replace(section8(html), "").replace(/data-candidats-sans-deepseek="(oui|non)"/g, "");
  expect(sans(rendre(true))).toBe(sans(rendre(false)));
});

test("chaque prestataire d'IA du mode prudent reste exact : seuls DeepSeek, Google et Groq changent, les autres lignes sont identiques", async () => {
  const { FOURNISSEURS } = require_registre();
  const { fournisseursSelonMode } = chargerModule("src/lib/confidentialiteIA.js");
  const ferme = fournisseursSelonMode(false);
  const ouvert = fournisseursSelonMode(true);
  expect(ferme).toEqual(FOURNISSEURS);
  expect(ouvert.map((f) => f.id)).toEqual(FOURNISSEURS.map((f) => f.id).filter((id) => id !== "groq"));
  for (const f of ouvert) {
    const base = FOURNISSEURS.find((x) => x.id === f.id);
    if (["deepseek", "gemini"].includes(f.id)) {
      expect(f.role, f.id).not.toBe(base.role);
      expect(f.detail, f.id).not.toBe(base.detail);
      expect(f.pays, f.id).toBe(base.pays);
      expect(f.hebergement, f.id).toBe(base.hebergement);
      expect("sansDeepseek" in f, f.id).toBe(false);
    } else {
      expect(f, f.id).toEqual(base);
    }
  }
  // En mode prudent, DeepSeek ne doit plus annoncer AUCUNE fonction de candidat.
  const d = ouvert.find((f) => f.id === "deepseek");
  for (const mot of ["import de CV", "diagnostic de CV", "amélioration de texte", "matching", "remplissage automatique", "classement des documents", "assistant « magique »"]) {
    expect(d.detail, `DeepSeek (mode prudent) : « ${mot} »`).not.toContain(mot);
  }
  // Et Google doit les annoncer toutes.
  const g = ouvert.find((f) => f.id === "gemini");
  for (const mot of ["import de CV", "diagnostic de CV", "amélioration de texte", "mise en correspondance", "remplissage automatique", "classement des documents", "assistant « magique »"]) {
    expect(g.detail, `Google (mode prudent) : « ${mot} »`).toContain(mot);
  }
});

test("la page serveur lit l'interrupteur à CHAQUE demande (connection()) et le passe au contenu ; /politique-de-confidentialite affiche la même page", async () => {
  const page = lire("src/app/confidentialite/page.js");
  expect(page).not.toMatch(/^\s*["']use client["']/m);
  expect(page).toContain('import { connection } from "next/server";');
  expect(page).toContain('import { candidatsSansDeepseek } from "@/lib/iaCandidats";');
  expect(page).toContain("export default async function");
  // connection() AVANT la lecture : sinon la page serait pré-rendue au build et resterait figée sur le mode du build.
  expect(page.indexOf("await connection()")).toBeGreaterThan(-1);
  expect(page.indexOf("await connection()")).toBeLessThan(page.indexOf("candidatsSansDeepseek()"));
  expect(page).toContain("sansDeepseek={candidatsSansDeepseek()}");
  // Le contenu est un composant client qui ne décide rien : il reçoit le mode et passe par les deux fonctions pures.
  const contenu = lire(CONTENU);
  expect(contenu).toMatch(/["']use client["']/);
  expect(contenu).toContain("({ sansDeepseek = false })");
  expect(contenu).toContain("fournisseursSelonMode(sansDeepseek)");
  expect(contenu).toContain("textesIA(sansDeepseek)");
  expect(contenu).not.toContain("process.env");
  // Même interrupteur que les routes (une seule définition).
  expect(lire("src/lib/iaCandidats.js")).toContain("IA_CANDIDATS_SANS_DEEPSEEK");
  // Page en double, canonique inchangée.
  expect(lire("src/app/politique-de-confidentialite/page.js")).toContain('export { default } from "../confidentialite/page";');
  expect(lire("src/app/confidentialite/layout.js")).toContain('canonical: "/politique-de-confidentialite"');
});

test("textesIA : chaque mode a ses deux paragraphes, sans trace de l'autre", async () => {
  const { textesIA } = chargerModule("src/lib/confidentialiteIA.js");
  const ferme = textesIA(false);
  const ouvert = textesIA(true);
  expect(ferme.transferts).toContain("pour DeepSeek, en Chine");
  expect(ferme.transferts).not.toContain("Aucune donnée de candidat");
  expect(ouvert.transferts).toContain("Aucune donnée de candidat");
  expect(ouvert.transferts).toContain("n'est envoyée en Chine");
  expect(ferme.ia).toContain("DeepSeek");
  expect(ferme.ia).not.toContain("jamais envoyé à DeepSeek");
  expect(ouvert.ia).toContain("jamais envoyé à DeepSeek");
  expect(ouvert.ia).not.toContain("loi chinoise");
});

const require_registre = () => chargerModule("src/lib/fournisseursDonnees.js");
