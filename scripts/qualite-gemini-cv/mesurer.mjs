#!/usr/bin/env node
/**
 * Test de qualité de Gemini sur 3 CV INVENTÉS, avec le MÊME prompt et le MÊME appel que /api/parse-document en mode prudent
 * (IA_CANDIDATS_SANS_DEEPSEEK) : fonction appelerGeminiTexte de src/lib/iaCandidats.js, systemInstruction, JSON demandé, température 0,1.
 *
 * À LANCER SEULEMENT quand l'utilisateur a dit « Gemini est rechargé » : tant que les crédits prépayés sont à 0, Google répond HTTP 402.
 * Coût : 9 appels (3 CV × 3 modèles), ~1 000 jetons en entrée et ~700 en sortie chacun (mesuré sur DeepSeek ; Gemini peut ajouter des jetons de
 * réflexion), soit de l'ordre de 20 à 60 FCFA au total au tarif payant de Gemini 3.8 Flash. Aucune vraie donnée n'est envoyée.
 *
 * Usage :
 *   node scripts/qualite-gemini-cv/mesurer.mjs --a-blanc                  aucune requête réseau : vérifie le matériel (CV, notation, prompt)
 *   node scripts/qualite-gemini-cv/mesurer.mjs --go [--env fichier]       appelle Gemini (clé GEMINI_API_KEY lue dans l'environnement ou dans le fichier)
 *
 * La clé n'est JAMAIS affichée. Code de sortie : 0 = qualité bonne sur le premier modèle utilisé par l'application, 1 = qualité insuffisante ou aucune réponse,
 * 2 = mauvais usage.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { CV_FICTIFS } from "./cv-fictifs.mjs";
import { noter, extraireJson, verdict, SEUIL_QUALITE } from "./notation.mjs";

const ici = path.dirname(fileURLToPath(import.meta.url));
const racine = path.resolve(ici, "../..");
const args = process.argv.slice(2);

/** Tarif payant standard de « Gemini 3.8 Flash », par million de jetons, lu le 11/12/2026 dans la documentation officielle de Google (doublé au 01/01/2027). */
const TARIF = { avant: { entree: 0.75, sortie: 3.75 }, apres: { entree: 1.5, sortie: 7.5 }, changement: "2027-01-01", fcfaParDollar: 606.2 };

function lireSystemPrompt() {
  const route = fs.readFileSync(path.join(racine, "src/app/api/parse-document/route.js"), "utf8").replace(/\r\n/g, "\n");
  const debut = route.indexOf("const SYSTEM_PROMPT = `");
  if (debut < 0) throw new Error("SYSTEM_PROMPT introuvable dans parse-document/route.js");
  const corps = route.slice(debut + "const SYSTEM_PROMPT = `".length, route.indexOf("`;", debut));
  if (corps.length < 500) throw new Error("SYSTEM_PROMPT trop court : lecture douteuse");
  return corps;
}

function lireEnv(fichier) {
  const env = { ...process.env };
  if (!fichier) return env;
  for (const ligne of fs.readFileSync(fichier, "utf8").split(/\r?\n/)) {
    const m = ligne.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/);
    if (m && env[m[1]] === undefined) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return env;
}

function aBlanc() {
  const reference = JSON.parse(fs.readFileSync(path.join(ici, "sorties-reference.json"), "utf8"));
  lireSystemPrompt();
  let ok = true;
  for (const cv of CV_FICTIFS) {
    const note = noter(reference[cv.id.slice(0, 3)], cv.verite);
    const bon = verdict(note);
    ok = ok && note.pts === note.max && bon;
    console.log(`${cv.id.slice(0, 3)} | sortie de référence : ${note.pts}/${note.max} contrôles, pièges ${note.piegesReussis}/${note.pieges} | ${bon ? "BON" : "INSUFFISANT"}`);
  }
  console.log(ok ? "Matériel OK : 3 CV inventés, notation et prompt lus. Aucune requête réseau n'a été faite." : "Matériel EN ERREUR.");
  return ok ? 0 : 1;
}

async function mesurer() {
  const iEnv = args.indexOf("--env");
  const env = lireEnv(iEnv >= 0 ? args[iEnv + 1] : null);
  if (!(env.GEMINI_API_KEY || env.GOOGLE_GENAI_API_KEY || env.GOOGLE_API_KEY)) {
    console.error("Aucune clé Gemini : définir GEMINI_API_KEY (ou passer --env <fichier>). Rien n'a été envoyé.");
    return 2;
  }
  const { appelerGeminiTexte, MODELES_GEMINI_TEXTE } = await import(pathToFileURL(path.join(racine, "src/lib/iaCandidats.js")).href);
  const systemPrompt = lireSystemPrompt();
  const secret = [env.GEMINI_API_KEY, env.GOOGLE_GENAI_API_KEY, env.GOOGLE_API_KEY].filter(Boolean);
  const nettoyer = (s) => secret.reduce((t, c) => t.split(c).join("[clé]"), String(s));

  const resultats = [];
  for (const cv of CV_FICTIFS) {
    for (const modele of MODELES_GEMINI_TEXTE) {
      // Enveloppe de fetch : relève la durée et les jetons facturés sans toucher au code de production.
      let jetons = { entree: 0, sortie: 0, reflexion: 0 };
      let statut = 0;
      const t0 = Date.now();
      const fetchMesure = async (url, init) => {
        const r = await fetch(url, init);
        statut = r.status;
        if (r.ok) {
          const u = (await r.clone().json().catch(() => null))?.usageMetadata || {};
          jetons = { entree: u.promptTokenCount || 0, sortie: u.candidatesTokenCount || 0, reflexion: u.thoughtsTokenCount || 0 };
        }
        return r;
      };
      const brut = await appelerGeminiTexte({
        systemPrompt,
        userPrompt: `Voici le texte du document à analyser :\n\n${cv.texte}`,
        json: true,
        temperature: 0.1,
        env,
        modeles: [modele],
        fetchImpl: fetchMesure,
      });
      const ms = Date.now() - t0;
      let note = null;
      let erreur = null;
      if (brut) {
        try {
          note = noter(extraireJson(brut), cv.verite);
        } catch (e) {
          erreur = nettoyer(e.message);
        }
      }
      resultats.push({ cv: cv.id.slice(0, 3), modele, statut, ms, jetons, note, erreur });
      const detail = note
        ? `${note.pts}/${note.max} (${Math.round((100 * note.pts) / note.max)} %), pièges ${note.piegesReussis}/${note.pieges}${note.manques.length ? ` — manque : ${note.manques.join(", ")}` : ""}`
        : `AUCUNE NOTE (HTTP ${statut || "?"}${statut === 402 ? " : crédits Gemini épuisés" : ""}${erreur ? ` ; ${erreur}` : ""})`;
      console.log(`${cv.id.slice(0, 3)} | ${modele.padEnd(26)} | ${String(ms).padStart(5)} ms | entrée ${jetons.entree} sortie ${jetons.sortie} réflexion ${jetons.reflexion} | ${detail}`);
    }
  }

  console.log("\n=== Résumé par modèle ===");
  const tarif = new Date() < new Date(TARIF.changement) ? TARIF.avant : TARIF.apres;
  let premierBon = null;
  let coutUsd = 0;
  for (const modele of MODELES_GEMINI_TEXTE) {
    const lignes = resultats.filter((r) => r.modele === modele);
    const notes = lignes.map((r) => r.note).filter(Boolean);
    for (const r of lignes) coutUsd += ((r.jetons.entree * tarif.entree) + ((r.jetons.sortie + r.jetons.reflexion) * tarif.sortie)) / 1e6;
    if (notes.length < CV_FICTIFS.length) {
      console.log(`${modele} : ${notes.length}/${CV_FICTIFS.length} CV notés → INSUFFISANT (réponses manquantes)`);
      continue;
    }
    const pts = notes.reduce((a, n) => a + n.pts, 0);
    const max = notes.reduce((a, n) => a + n.max, 0);
    const piegesRates = notes.reduce((a, n) => a + (n.pieges - n.piegesReussis), 0);
    const bon = notes.every(verdict);
    if (bon && !premierBon) premierBon = modele;
    console.log(`${modele} : ${pts}/${max} contrôles (${Math.round((100 * pts) / max)} %), pièges ratés ${piegesRates} → ${bon ? "BON" : "INSUFFISANT"} (seuil ${Math.round(SEUIL_QUALITE * 100)} % par CV et 0 piège raté)`);
  }
  console.log(`Coût estimé de ce test : ${(coutUsd * TARIF.fcfaParDollar).toFixed(0)} FCFA (tarif de Gemini 3.8 Flash appliqué aux 3 modèles ; à confirmer sur la facture Google).`);

  // Verdict qui compte : le PREMIER modèle de la liste est celui que l'application utilise tant qu'il répond.
  const premier = MODELES_GEMINI_TEXTE[0];
  const notesPremier = resultats.filter((r) => r.modele === premier).map((r) => r.note);
  const bonPremier = notesPremier.length === CV_FICTIFS.length && notesPremier.every((n) => n && verdict(n));
  console.log(`\nVerdict : ${bonPremier ? `BON — « ${premier} » (premier modèle utilisé par l'application) passe le seuil.` : `INSUFFISANT ou sans réponse pour « ${premier} » (premier modèle utilisé par l'application).`}`);
  return bonPremier ? 0 : 1;
}

(async () => {
  if (args.includes("--a-blanc")) return aBlanc();
  if (args.includes("--go")) return mesurer();
  console.error("Usage : mesurer.mjs --a-blanc  (aucune requête)   |   mesurer.mjs --go [--env fichier]  (appelle Gemini payant : seulement après « Gemini est rechargé »)");
  return 2;
})()
  .then((code) => process.exit(code))
  .catch((e) => {
    console.error("ERREUR :", String(e?.message || e).slice(0, 300));
    process.exit(1);
  });
