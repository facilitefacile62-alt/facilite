// Recherche par photo des acheteurs (barre du Header et carte des boutiques) : appelle /api/marketplace/scan-product.
//
// Depuis le 11/12/2026 cette route EXIGE une connexion (chaque analyse coûte un appel IA payant, limité à 3 par jour et par compte, voir src/lib/aiQuota.js).
// Les deux écrans acheteur passaient jusque-là SANS jeton : même un compte connecté n'était pas compté. Ils passent maintenant tous deux par cette fonction,
// pour envoyer le jeton et pour afficher le même message à un visiteur.
//
// Fichier sans « use client » ni import serveur : utilisable côté navigateur ET dans les tests.

export const MESSAGE_CONNEXION_RECHERCHE_PHOTO = "Connectez-vous pour rechercher par photo";
export const MESSAGE_QUOTA_RECHERCHE_PHOTO = "Vous avez atteint la limite de 3 utilisations par jour des outils IA. Réessayez demain.";

/**
 * Envoie la photo à l'analyse et dit ce qu'il faut afficher.
 * @param {Blob|File} fichier la photo choisie
 * @param {string|null|undefined} jeton jeton de connexion (session.access_token) ; absent = visiteur
 * @param {typeof fetch} [fetchImpl] pour les tests
 * @returns {Promise<{statut: "connexion"|"quota"|"ok", message?: string, json?: any}>}
 *   - "connexion" : visiteur (pas de jeton, ou 401 du serveur) : afficher MESSAGE_CONNEXION_RECHERCHE_PHOTO, aucun appel n'est fait sans jeton
 *   - "quota"     : 429, limite de 3 par jour atteinte : afficher `message`
 *   - "ok"        : le serveur a répondu ; `json` = la réponse (null si ce n'est pas un succès : IA en pause, indisponible…)
 */
export async function analyserPhotoRecherche(fichier, jeton, fetchImpl = fetch) {
  if (!jeton) return { statut: "connexion", message: MESSAGE_CONNEXION_RECHERCHE_PHOTO };

  const formData = new FormData();
  formData.append("image", fichier);

  const res = await fetchImpl("/api/marketplace/scan-product", {
    method: "POST",
    headers: { Authorization: `Bearer ${jeton}` },
    body: formData,
  });

  if (res.status === 401) return { statut: "connexion", message: MESSAGE_CONNEXION_RECHERCHE_PHOTO };
  if (res.status === 429) {
    const corps = await res.json().catch(() => null);
    return { statut: "quota", message: corps?.message || MESSAGE_QUOTA_RECHERCHE_PHOTO };
  }
  const json = res.ok ? await res.json().catch(() => null) : null;
  return { statut: "ok", json };
}
