// Reconnaître l'application Facilité (iPhone ET Android) — version utilisable PARTOUT, serveur compris.
//
// Ce fichier ne porte volontairement ni « use client », ni accès à `window` / `document` : il est importé à la fois par les composants du navigateur
// (via src/lib/contextePlay.js, qui le ré-exporte) et par les routes serveur (src/app/api/…), qui doivent pouvoir REFUSER une action venue de l'application.
//
// Pourquoi le serveur doit pouvoir la reconnaître. Le site s'affiche dans la WebView de l'application ; les règles d'Apple et de Google interdisent d'y
// acheter ou d'y dépenser un bien numérique (jetons compris). Masquer le bouton dans l'écran ne suffit pas (un ancien écran en cache, un lien direct, un
// appel manuel) : la route elle-même répond « non » quand la requête porte la marque de l'application.
//
// Les deux signaux (mêmes que ceux du navigateur) :
//  1. l'identité de la WebView (user-agent) porte « FaciliteApp/ios » ou « FaciliteApp/android »
//     (posée par mobile/src/lib/biensNumeriquesLogique.ts, `applicationNameForUserAgent`) ;
//  2. le cookie « app_embed=1 », posé par le pont de session de l'application (src/app/auth/mobile-bridge) et par src/proxy.js.
// Le navigateur d'une personne n'a jamais ni l'un ni l'autre : en cas de doute on répond « pas l'application » (jamais de faux refus sur le web).

/** Message neutre renvoyé à l'application : aucune allusion à un autre moyen d'acheter (règle anti-steering de Google). */
export const MESSAGE_INDISPONIBLE_APP = "Cette fonction n'est pas disponible sur cet appareil.";

export function agentUtilisateurEstApp(agent) {
  return /(?:^|\s)FaciliteApp\/(?:ios|android)\b/i.test(String(agent || ""));
}

export function cookieEstApp(cookie) {
  return /(?:^|;\s*)app_embed=1(?:;|$)/.test(String(cookie || ""));
}

/**
 * @param {{ headers?: { get?: (nom: string) => string | null } } | null | undefined} req requête d'une route Next.js (Request).
 * @returns {boolean} vrai si la requête vient de la WebView de l'application Facilité.
 */
export function requeteVientDeLApp(req) {
  const entetes = req && req.headers;
  if (!entetes || typeof entetes.get !== "function") return false;
  try {
    return agentUtilisateurEstApp(entetes.get("user-agent")) || cookieEstApp(entetes.get("cookie"));
  } catch {
    return false;
  }
}
