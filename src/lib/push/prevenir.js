// Navigateur : demande au serveur de prévenir le destinataire d'un message qui vient d'être enregistré. Jamais bloquant, jamais d'erreur visible.
export async function prevenirDestinataire(supabase, messageId) {
  try {
    const { data } = await supabase.auth.getSession();
    const jeton = data?.session?.access_token;
    if (!jeton || !messageId) return;
    await fetch("/api/notifications/message", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${jeton}` },
      body: JSON.stringify({ id: messageId }),
      keepalive: true,
    });
  } catch {
    // le message est déjà enregistré : la notification est un plus
  }
}
