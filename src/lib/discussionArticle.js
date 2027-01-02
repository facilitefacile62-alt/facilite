/**
 * "Discuter sur la plateforme" depuis la fiche produit du Marketplace :
 * état des boutons, lien vers la messagerie, carte de l'article envoyée au vendeur.
 */

const ID_ARTICLE_VALIDE = /^[0-9A-Za-z_-]{6,64}$/;
const ID_ARTICLE_CITE = /marketplace\?article=([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;

/**
 * - "chargement" : propriétaire de la boutique pas encore connu (pas de lien
 *   vers une messagerie vide) ;
 * - "mon-article" : l'utilisateur est le vendeur, il ne peut pas s'écrire à
 *   lui-même (boutons de discussion grisés) ;
 * - "pret" : discussion possible.
 */
export function etatDiscussionArticle({ userId, proprietaireId }) {
  if (!proprietaireId) return "chargement";
  if (userId && proprietaireId === userId) return "mon-article";
  return "pret";
}

/**
 * Lien vers la messagerie Marketplace avec le vendeur. L'article (titre, id,
 * prix) voyage dans l'URL : MessagerieClient.js en fait la carte envoyée au
 * vendeur (construireReferenceArticle).
 */
export function construireLienDiscussion({ proprietaireId, article, prixUnitaire, photoUrl }) {
  const params = new URLSearchParams({ recipient: proprietaireId, contexte: "marketplace" });
  if (article?.titre) params.set("article", String(article.titre).slice(0, 120));
  if (article?.id) params.set("articleId", String(article.id));
  const prix = Number(prixUnitaire);
  if (Number.isFinite(prix) && prix > 0) params.set("prix", String(Math.round(prix)));
  // Uniquement une vraie URL http(s) (bucket public marketplace) — jamais un
  // chemin brut, ni un data:, qui dépasserait la longueur raisonnable d'une URL.
  if (typeof photoUrl === "string" && /^https?:\/\//i.test(photoUrl)) {
    params.set("photo", photoUrl);
  }
  return `/messagerie?${params.toString()}`;
}

function formaterPrix(n) {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

/**
 * Premier message prérempli, pour que le vendeur sache QUEL article intéresse
 * l'acheteur. Les valeurs viennent de l'URL : le titre est nettoyé et borné,
 * l'identifiant n'est repris dans le lien que s'il a la forme d'un identifiant.
 * Renvoie "" sans titre (aucun brouillon).
 */
export function construireBrouillonArticle({ titre, articleId, prix, origine }) {
  const titreNet = String(titre || "")
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .trim()
    .slice(0, 120);
  if (!titreNet) return "";

  const prixNombre = Number(prix);
  const prixTexte = Number.isFinite(prixNombre) && prixNombre > 0 ? ` (${formaterPrix(prixNombre)} FCFA)` : "";

  const lignes = [`Bonjour, je suis intéressé(e) par votre article « ${titreNet} »${prixTexte}.`];
  if (articleId && origine && ID_ARTICLE_VALIDE.test(articleId)) {
    lignes.push(`Lien : ${origine}/marketplace?article=${articleId}`);
  }
  lignes.push("Est-il toujours disponible ?");
  return lignes.join("\n");
}

/** Identifiant de l'article cité dans le message de prise de contact, ou null. */
export function articleDuMessage(texte) {
  if (typeof texte !== "string" || !/intéressé\(e\) par votre article/i.test(texte)) return null;
  return texte.match(ID_ARTICLE_CITE)?.[1] ?? null;
}

/**
 * Le message affiché en CARTE (photo, nom, prix) chez l'acheteur et chez le vendeur : les 2 premières lignes du brouillon, comme
 * dans l'application, sans question toute faite (la carte remplace le texte : une question écrite dedans ne serait pas lue).
 * "" si aucune carte n'est possible.
 */
export function construireReferenceArticle(valeurs) {
  const carte = construireBrouillonArticle(valeurs).split("\n").slice(0, 2).join("\n");
  return articleDuMessage(carte) ? carte : "";
}

/** Dernier article cité dans le fil : une nouvelle carte ne part que si l'article change. */
export function dernierArticleCite(messages) {
  for (let i = (messages?.length || 0) - 1; i >= 0; i -= 1) {
    const id = articleDuMessage(messages[i]?.text);
    if (id) return id.toLowerCase();
  }
  return null;
}

/**
 * Envoi qui ne part qu'une fois, même si deux demandes se croisent (arrivée sur la page et premier message). Après un échec, la
 * demande suivante le retente. `envoyer` renvoie false en cas d'échec.
 */
export function creerEnvoiUnique(envoyer) {
  let fait = false;
  let enCours = null;
  return () => {
    if (fait) return Promise.resolve(true);
    enCours ??= Promise.resolve()
      .then(envoyer)
      .then(
        (ok) => ok !== false,
        () => false
      )
      .then((ok) => {
        fait = ok;
        enCours = null;
        return ok;
      });
    return enCours;
  };
}
