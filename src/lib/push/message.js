// Notification « nouveau message » (serveur). Module sans Next : testable avec une base simulée.
import { envoyerNotification } from "./envoyer.js";

const FRAICHEUR_MS = 5 * 60 * 1000;
const dejaSignales = new Set(); // mémoire du processus : évite qu'un même message sonne deux fois

export async function notifierMessage(admin, expediteurId, messageId, { envoyer = envoyerNotification, maintenant = Date.now() } = {}) {
  if (dejaSignales.has(messageId)) return false;
  const { data: m, error } = await admin.from("messages").select("sender_id, receiver_id, created_at").eq("id", messageId).eq("sender_id", expediteurId).maybeSingle();
  if (error || !m || !m.receiver_id || m.receiver_id === expediteurId) return false;
  if (!(maintenant - Date.parse(m.created_at) < FRAICHEUR_MS)) return false;
  if (dejaSignales.size > 1000) dejaSignales.clear();
  dejaSignales.add(messageId);
  await envoyer(admin, m.receiver_id, "message");
  return true;
}
