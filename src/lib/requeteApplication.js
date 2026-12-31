// La requête vient-elle d'une page ouverte dans l'application mobile Facilité ? Cookie app_embed (posé par le pont de l'application sur
// Android et iPhone, voir /auth/mobile-bridge et proxy.js) ou « FaciliteApp/… » dans l'identité du navigateur (iPhone). Mêmes signaux que
// la mesure d'audience (mesureAudience.js). Une version ancienne qui ouvrirait le site dans Chrome n'est pas reconnue ici : la page, elle,
// y masque le paiement (contextePlay.js).
export function estRequeteApplication(req) {
  const cookies = req.headers.get("cookie") || "";
  const agent = req.headers.get("user-agent") || "";
  return /(?:^|;\s*)app_embed=1(?:;|$)/.test(cookies) || /FaciliteApp\//.test(agent);
}
