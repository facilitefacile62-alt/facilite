// Notification « nouveau message » (serveur). Module sans Next : testable avec une base simulée.
import { apercuMessage, uneLigne } from "./apercu.js";
import { conversationEntre, estDeLocaux, lienDiscussion } from "./destination.js";
import { envoyerNotification } from "./envoyer.js";
import { nomAffiche } from "./identite.js";
import { articleDuMessage } from "../discussionArticle.js";
import { titreParDefaut } from "../produitPublic.js";

const FRAICHEUR_MS = 5 * 60 * 1000;
const dejaSignales = new Set(); // mémoire du processus : évite qu'un même message sonne deux fois

// Locaux : « À propos de : [article] » ne part qu'UNE fois par discussion et par article, avec la première carte de cet article.
// Les messages suivants, et une carte renvoyée, gardent le texte ordinaire. Un titre posé par défaut (« Article Boutique ») ne dit
// rien : on donne alors le prix. Lecture ratée : "" (mieux vaut ne rien dire que le dire deux fois).
async function articleAAnnoncer(admin, m, conversation) {
  try {
    const id = articleDuMessage(m.content);
    if (!id) return "";
    if (conversation) {
      const { data, error } = await admin.from("messages").select("id").eq("conversation_id", conversation).ilike("content", `%marketplace?article=${id}%`).lt("created_at", m.created_at).limit(1);
      if (error || data?.length) return "";
    }
    const { data: article } = await admin.from("marketplace_items").select("titre, prix_xof").eq("id", id).maybeSingle();
    if (!article) return "";
    if (article.titre && !titreParDefaut(article.titre)) return uneLigne(article.titre, 40);
    const prix = Math.round(Number(article.prix_xof));
    return prix > 0 ? `un article à ${String(prix).replace(/\B(?=(\d{3})+(?!\d))/g, " ")} FCFA` : "un article";
  } catch {
    return "";
  }
}

// Titre = qui écrit ; texte = le début du message. Plusieurs messages non lus de la même personne : la notification est REMPLACÉE
// (même « tag ») par une seule, « 3 nouveaux messages · dernier message ». Une lecture ratée laisse les textes par défaut.
async function contenu(admin, m) {
  const conversation = m.conversation_id || (await conversationEntre(admin, m.sender_id, m.receiver_id));
  const place = await estDeLocaux(admin, m, conversation);
  const options = { lien: lienDiscussion(conversation, place), tag: `${place ? "boutique" : "message"}:${m.sender_id}` };
  const nom = await nomAffiche(admin, m.sender_id, place);
  if (nom) options.titre = nom;
  // Le nom de l'offre dans le texte, pour distinguer deux discussions avec la même entreprise.
  let offre = "";
  if (m.job_offer_id) {
    try {
      const { data } = await admin.from("job_offers").select("title").eq("id", m.job_offer_id).maybeSingle();
      offre = uneLigne(data?.title || "", 40);
    } catch {}
  }
  let nonLus = 1;
  try {
    // Une notification par plateforme : le compteur ne compte que la sienne (Locaux = « MARKETPLACE », Facilité = le reste).
    const compter = () => admin.from("messages").select("id", { count: "exact", head: true }).eq("sender_id", m.sender_id).eq("receiver_id", m.receiver_id).eq("is_read", false);
    const { count: tous } = await compter();
    const { count: locaux } = await compter().eq("type_discussion", "MARKETPLACE");
    const count = !place ? tous - locaux : m.type_discussion === "MARKETPLACE" ? locaux : tous;
    if (count > 1) nonLus = count;
  } catch {}
  const article = place ? await articleAAnnoncer(admin, m, conversation) : "";
  // La carte de l'article n'a pas de texte à montrer : « À propos de » dit tout.
  const apercu = article && !m.attachment_type ? "" : apercuMessage(m);
  if (apercu || article) options.corps = [article && `À propos de : ${article}`, offre, nonLus > 1 ? `${nonLus} nouveaux messages` : "", apercu].filter(Boolean).join(" · ");
  return options;
}

export async function notifierMessage(admin, expediteurId, messageId, { envoyer = envoyerNotification, maintenant = Date.now() } = {}) {
  if (dejaSignales.has(messageId)) return false;
  const { data: m, error } = await admin.from("messages").select("sender_id, receiver_id, created_at, content, attachment_type, type_discussion, conversation_id, job_offer_id").eq("id", messageId).eq("sender_id", expediteurId).maybeSingle();
  if (error || !m || !m.receiver_id || m.receiver_id === expediteurId) return false;
  if (!(maintenant - Date.parse(m.created_at) < FRAICHEUR_MS)) return false;
  if (dejaSignales.size > 1000) dejaSignales.clear();
  dejaSignales.add(messageId);
  await envoyer(admin, m.receiver_id, "message", await contenu(admin, m));
  return true;
}
