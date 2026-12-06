/**
 * L'adresse d'autorisation d'un fournisseur de connexion (« apple », « google »…) répond-elle correctement ?
 *
 * `signInWithOAuth` envoie le navigateur vers `/auth/v1/authorize` sans rien vérifier : si le fournisseur est mal réglé côté Supabase (par exemple Apple « activé » mais
 * sans clé secrète : « Unsupported provider: missing OAuth secret »), l'utilisateur tombe sur une page JSON brute. On interroge donc d'abord l'adresse SANS la suivre :
 * un fournisseur en état de marche répond par une redirection (« opaqueredirect »), un fournisseur mal réglé par une erreur 4xx lisible.
 *
 * Renvoie `true` (redirection : tout va bien), `false` (erreur de réglage), ou `null` si on ne sait pas (réseau, réponse inattendue) : dans ce cas on laisse la
 * connexion suivre son cours plutôt que de la bloquer à tort.
 */
export async function autorisationOauthPossible(urlAutorisation) {
  try {
    const reponse = await fetch(urlAutorisation, { redirect: "manual" });
    if (reponse.type === "opaqueredirect" || (reponse.status >= 300 && reponse.status < 400)) return true;
    if (reponse.status >= 400 && reponse.status < 500) return false;
    return null;
  } catch {
    return null;
  }
}
