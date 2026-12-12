// Outils de mesure d'audience (Microsoft Clarity, Plausible) : jamais dans
// l'application mobile Facilité, qui ne déclare aucun suivi à Google ni à Apple.
// Une page est « dans l'application » si le cookie app_embed est posé
// (/auth/mobile-bridge et le paramètre embed_app, voir proxy.js) ou si la
// WebView annonce « FaciliteApp/… » dans son user-agent.
export function mesureAudienceAutorisee({ cookieAppEmbed, userAgent } = {}) {
  if (cookieAppEmbed === "1") return false;
  return !/FaciliteApp\//.test(userAgent || "");
}
