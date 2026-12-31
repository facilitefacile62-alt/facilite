// Lien unique de téléchargement : https://ffacilite.com/app (utilisé par proxy.js et src/app/app/page.js).
// On ne redirige QUE quand l'appareil est sûr : un vrai navigateur sur iPhone, iPad ou téléphone Android.
// Tous les autres cas (ordinateur, iPad qui se présente comme un Mac, navigateur intégré d'une application,
// robot d'aperçu, inconnu) affichent la page à deux boutons.

// Numéro public de l'application chez Apple (bundle com.ffacilite.mobile, « ascAppId » de mobile/eas.json).
// Vide ou invalide : ni bouton ni redirection vers l'App Store.
export const NUMERO_APPLE = "6825826846";
export const LIEN_GOOGLE_PLAY = "https://play.google.com/store/apps/details?id=com.ffacilite.app";

export function lienAppStore(numero = NUMERO_APPLE) {
  return /^\d{6,15}$/.test(numero) ? `https://apps.apple.com/app/id${numero}` : null;
}

// Robots qui fabriquent l'aperçu d'un lien ou explorent le site : ils doivent lire la page, jamais être redirigés.
const ROBOTS = /bot\/\d|telegrambot|slackbot|crawler|spider|facebookexternalhit|facebot|preview/i;
// Navigateurs intégrés à une application (« ; wv) » = WebView Android) : la redirection vers une boutique y est hasardeuse.
const NAVIGATEURS_INTEGRES = /FBAN|FBAV|FB_IAB|Instagram|TikTok|musical_ly|Bytedance|trill_|Snapchat|WhatsApp|MicroMessenger|\bLine\/|LinkedInApp|Pinterest|Twitter|; wv\)/i;

/** Adresse de la boutique vers laquelle rediriger, ou null pour afficher la page à deux boutons. */
export function destinationApp(userAgent, numeroApple = NUMERO_APPLE) {
  const ua = userAgent || "";
  if (ROBOTS.test(ua) || NAVIGATEURS_INTEGRES.test(ua)) return null;
  // Sur iOS, un vrai navigateur annonce « Safari/ » ; les WebView des applications ne le font pas.
  if (/\((iPhone|iPad|iPod)/.test(ua)) return /Safari\//.test(ua) ? lienAppStore(numeroApple) : null;
  if (/Android/.test(ua) && /(Chrome|Firefox|SamsungBrowser)\//.test(ua)) return LIEN_GOOGLE_PLAY;
  return null;
}
