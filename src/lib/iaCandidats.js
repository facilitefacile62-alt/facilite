/**
 * Option « prudente » pour les données personnelles des candidats (décision du 11/12/2026, préparée, NON activée).
 *
 * Interrupteur : la variable d'environnement IA_CANDIDATS_SANS_DEEPSEEK ("1", "true", "oui" ou "on" l'active ; absente ou autre valeur = comportement
 * d'aujourd'hui). Activée, les routes qui envoient le texte d'un CV ou des données de candidats à une IA n'appellent NI DeepSeek (Chine) NI Groq : elles utilisent
 * Gemini (Google, offre payante) et, si Gemini échoue, répondent par un message honnête ou par leur repli LOCAL, sans basculer vers un autre fournisseur.
 *
 * Routes concernées : parse-document, documents/classify, diagnostic-cv, cv/improve-text, recruteur/rag-matching, nlp, magique.
 * (optimize-product et voice-assistant n'envoient aucune donnée de candidat : elles restent sur DeepSeek.)
 *
 * La page /confidentialite SUIT cet interrupteur toute seule : son composant serveur (src/app/confidentialite/page.js) appelle candidatsSansDeepseek() à chaque
 * demande, et le texte de chaque mode vit dans src/lib/confidentialiteIA.js et dans les variantes `sansDeepseek` de src/lib/fournisseursDonnees.js.
 * Ajouter une route d'IA qui envoie des données de candidats = la protéger par cet interrupteur ET relire ces deux fichiers.
 */

export const VARIABLE_IA_CANDIDATS_SANS_DEEPSEEK = "IA_CANDIDATS_SANS_DEEPSEEK";

const VALEURS_ACTIVES = new Set(["1", "true", "oui", "on"]);

/** L'option prudente est-elle activée ? Lue à chaque appel : changer la variable dans Vercel suffit après un nouveau déploiement, sans nouveau code. */
export function candidatsSansDeepseek(env = process.env) {
  return VALEURS_ACTIVES.has(String(env?.[VARIABLE_IA_CANDIDATS_SANS_DEEPSEEK] ?? "").trim().toLowerCase());
}

/** Message affiché quand Gemini ne répond pas en mode prudent et qu'aucun repli local ne produit un résultat exploitable. */
export const MESSAGE_ANALYSE_INDISPONIBLE =
  "L'analyse automatique est momentanément indisponible. Réessayez dans quelques minutes, ou saisissez vos informations à la main.";

/** Message joint à un résultat PARTIEL produit par le repli local (lecture simple, sans intelligence artificielle). */
export const MESSAGE_ANALYSE_PARTIELLE =
  "L'analyse automatique est momentanément indisponible : seuls les champs repérés par une lecture simple sont remplis. Vérifiez-les et complétez-les.";

/** Modèles Gemini essayés dans l'ordre (les mêmes familles que le reste du code ; « -latest » suit la version courante de Google). */
export const MODELES_GEMINI_TEXTE = ["gemini-flash-latest", "gemini-3.8-flash", "gemini-flash-lite-latest"];

const URL_GEMINI = "https://generativelanguage.googleapis.com/v1beta/models";

function cleGemini(env) {
  const cle = env?.GEMINI_API_KEY || env?.GOOGLE_GENAI_API_KEY || env?.GOOGLE_API_KEY;
  return cle && !String(cle).includes("[") && String(cle).trim() !== "" ? String(cle).trim() : null;
}

/**
 * Appel TEXTE à Gemini (REST). Renvoie le texte de la réponse, ou null si la clé manque ou si tous les modèles échouent (crédit épuisé, quota, panne, délai
 * dépassé). Ne lève jamais et ne journalise ni la clé ni le texte envoyé. La clé voyage dans l'en-tête x-goog-api-key, jamais dans l'adresse.
 * Ne contacte AUCUN autre fournisseur : c'est la garantie de l'option prudente.
 */
export async function appelerGeminiTexte({
  systemPrompt,
  userPrompt,
  json = false,
  temperature = 0.2,
  maxOutputTokens = 8192,
  fetchImpl = fetch,
  env = process.env,
  delaiMs = 20000,
  modeles = MODELES_GEMINI_TEXTE,
}) {
  const cle = cleGemini(env);
  if (!cle) return null;

  for (const modele of modeles) {
    const controleur = new AbortController();
    const minuteur = setTimeout(() => controleur.abort(), Math.max(1, delaiMs));
    try {
      const reponse = await fetchImpl(`${URL_GEMINI}/${modele}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": cle },
        body: JSON.stringify({
          ...(systemPrompt ? { systemInstruction: { parts: [{ text: systemPrompt }] } } : {}),
          contents: [{ role: "user", parts: [{ text: userPrompt }] }],
          generationConfig: { temperature, maxOutputTokens, ...(json ? { responseMimeType: "application/json" } : {}) },
        }),
        signal: controleur.signal,
      });
      if (!reponse.ok) {
        console.warn(`[IA candidats] Gemini ${modele} : HTTP ${reponse.status}`);
        continue;
      }
      const donnees = await reponse.json();
      const parties = donnees?.candidates?.[0]?.content?.parts;
      const texte = Array.isArray(parties) ? parties.map((p) => (typeof p?.text === "string" ? p.text : "")).join("").trim() : "";
      if (texte) return texte;
      console.warn(`[IA candidats] Gemini ${modele} : réponse vide`);
    } catch (erreur) {
      console.warn(`[IA candidats] Gemini ${modele} : ${controleur.signal.aborted ? "délai dépassé" : erreur?.name || "erreur réseau"}`);
    } finally {
      clearTimeout(minuteur);
    }
  }
  return null;
}
