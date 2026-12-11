// Modèle DeepSeek utilisé par les routes IA du site — un seul endroit pour le nom et le réglage.
//
// POURQUOI. Le nom « deepseek-chat » est un ancien alias, annoncé arrêté le 24/07/2026 et absent de la liste des modèles de l'API (GET /models ne renvoie plus que
// « deepseek-flash » et « deepseek-v4-pro »). Vérifié en réel le 11/12/2026 : il répondait encore, servi par « deepseek-flash » SANS réflexion. Le jour où DeepSeek
// le retire, toutes nos routes tomberaient sur leur repli (Gemini) sans bruit.
//
// PIÈGE. « deepseek-flash » RÉFLÉCHIT par défaut : les jetons de sortie partent d'abord dans la réflexion. Avec une limite courte (l'assistant vocal impose
// 60 jetons) ou en mode JSON, le contenu revient VIDE (mesuré : 20 jetons de sortie, 20 de réflexion, contenu ""). On désactive donc la réflexion, ce qui
// redonne exactement le comportement de l'ancien alias : réponse directe, plus rapide, moins de jetons facturés.
//
// USAGE : deepseek.chat.completions.create({ ...REGLAGES_DEEPSEEK, messages, temperature, … }) — le SDK OpenAI transmet tel quel le champ « thinking ».
export const MODELE_DEEPSEEK = "deepseek-flash";

export const REGLAGES_DEEPSEEK = Object.freeze({
  model: MODELE_DEEPSEEK,
  thinking: Object.freeze({ type: "disabled" }),
});
