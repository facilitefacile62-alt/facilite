// Fil d'une demande dans /admin/support : les messages SUPPORT, plus les réponses écrites ensuite à ce conseiller sans ce marquage
// (l'application envoie « ECHANGE »). Jamais les messages de Locaux ni les candidatures, ni ce qui précède la première demande.
export function filSupport(lignes = [], adminId) {
  const debut = lignes.filter((m) => m.type_discussion === "SUPPORT").map((m) => Date.parse(m.created_at)).sort((a, b) => a - b)[0];
  return lignes.filter((m) => m.type_discussion === "SUPPORT" || estReponseAuConseiller(m, adminId, debut));
}

export function estReponseAuConseiller(m, adminId, debut) {
  if (m.type_discussion && m.type_discussion !== "ECHANGE") return false;
  if (!adminId || (m.sender_id !== adminId && m.receiver_id !== adminId)) return false;
  return debut !== undefined && Date.parse(m.created_at) >= debut;
}
