// Notification « nouveau message » (serveur). Module sans Next : testable avec une base simulée.
import { apercuMessage, uneLigne } from "./apercu.js";
import { conversationEntre, estDeLocaux, lienDiscussion } from "./destination.js";
import { envoyerNotification } from "./envoyer.js";

const FRAICHEUR_MS = 5 * 60 * 1000;
const dejaSignales = new Set(); // mémoire du processus : évite qu'un même message sonne deux fois

// Titre = qui écrit ; texte = le début du message. Plusieurs messages non lus de la même personne : la notification est REMPLACÉE
// (même « tag ») par une seule, « 3 nouveaux messages · dernier message ». Une lecture ratée laisse les textes par défaut.
async function contenu(admin, m) {
  const conversation = m.conversation_id || (await conversationEntre(admin, m.sender_id, m.receiver_id));
  const place = await estDeLocaux(admin, m, conversation);
  const options = { lien: lienDiscussion(conversation, place), tag: `${place ? "boutique" : "message"}:${m.sender_id}` };
  try {
    const { data: auteur } = await admin.from("profiles").select("full_name").eq("id", m.sender_id).maybeSingle();
    if (auteur?.full_name?.trim()) options.titre = auteur.full_name;
  } catch {}
  let nonLus = 1;
  try {
    const { count } = await admin.from("messages").select("id", { count: "exact", head: true }).eq("sender_id", m.sender_id).eq("receiver_id", m.receiver_id).eq("is_read", false);
    if (count > 1) nonLus = count;
  } catch {}
  const apercu = apercuMessage(m);
  if (apercu) options.corps = nonLus > 1 ? uneLigne(`${nonLus} nouveaux messages · ${apercu}`) : apercu;
  return options;
}

export async function notifierMessage(admin, expediteurId, messageId, { envoyer = envoyerNotification, maintenant = Date.now() } = {}) {
  if (dejaSignales.has(messageId)) return false;
  const { data: m, error } = await admin.from("messages").select("sender_id, receiver_id, created_at, content, attachment_type, type_discussion, conversation_id").eq("id", messageId).eq("sender_id", expediteurId).maybeSingle();
  if (error || !m || !m.receiver_id || m.receiver_id === expediteurId) return false;
  if (!(maintenant - Date.parse(m.created_at) < FRAICHEUR_MS)) return false;
  if (dejaSignales.size > 1000) dejaSignales.clear();
  dejaSignales.add(messageId);
  await envoyer(admin, m.receiver_id, "message", await contenu(admin, m));
  return true;
}
