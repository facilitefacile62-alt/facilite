// Note sous un ancien message « Candidature envoyée » : affichage seul, aucune donnée modifiée.
export const NOTE_CANDIDATURE = "Envoyée par e-mail. L'entreprise répondra par téléphone ou par e-mail.";

// Un e-mail est parti seulement si une vraie adresse est enregistrée. Les reçus reconstruits depuis la table
// candidatures affichent parfois une adresse inventée dans leur texte : on lit alors les champs de la candidature.
export function emailParti(message) {
  if (message?.isCandidatureReceipt) {
    const c = message.candidatureData || {};
    return /[^\s@]@[^\s@]/.test(c.recruiter_email || c.job_offers?.contact_email || "");
  }
  return /^\s*(💼\s*)?Candidature envoyée pour le poste/.test(message?.text || "") && /Destinataire\s*:[^\n]*[^\s@]@[^\s@]/.test(message?.text || "");
}

// peutRepondre inconnu (null) : pas de note.
export function afficherNoteCandidature(message, { peutRepondre, aRepondu }) {
  return message?.sender === "me" && !aRepondu && peutRepondre === false && emailParti(message);
}
