// Où une notification doit mener (serveur, sans Next : testable avec une base simulée). L'application ouvre « /chat/<identifiant de la CONVERSATION> » :
// envoyer l'identifiant d'une personne ouvrait une page « Discussion » vide. Sans conversation connue, on mène à la liste, jamais à une page vide.

/** Conversation entre deux personnes ; « creer » la crée au besoin. Null si impossible. */
export async function conversationEntre(admin, a, b, { creer = false } = {}) {
  try {
    const { data, error } = await admin
      .from("conversations")
      .select("id")
      .or(`and(user_1_id.eq.${a},user_2_id.eq.${b}),and(user_1_id.eq.${b},user_2_id.eq.${a})`)
      .limit(1)
      .maybeSingle();
    if (error) return null;
    if (data?.id) return data.id;
    if (!creer) return null;
    const { data: cree } = await admin.from("conversations").insert({ user_1_id: a, user_2_id: b, last_message: "", updated_at: new Date().toISOString() }).select("id").single();
    return cree?.id || null;
  } catch {
    return null;
  }
}

/** Message de LOCAUX : marqué MARKETPLACE, ou réponse non marquée dans une conversation qui l'est. Une candidature ou le support restent à Facilité. */
export async function estDeLocaux(admin, m, conversationId) {
  if (m.type_discussion === "MARKETPLACE") return true;
  if (m.type_discussion === "OFFRE" || m.type_discussion === "SUPPORT" || !conversationId) return false;
  try {
    const { data } = await admin.from("messages").select("id").eq("conversation_id", conversationId).eq("type_discussion", "MARKETPLACE").limit(1);
    return (data || []).length > 0;
  } catch {
    return false;
  }
}

export function lienDiscussion(conversationId, locaux = false) {
  if (!conversationId) return locaux ? "/marketplace/messages" : "/messages";
  return `${locaux ? "/marketplace/chat" : "/chat"}/${conversationId}`;
}
