"use client";

import { useEffect, useState } from "react";
import { afficherNoteCandidature, emailParti, NOTE_CANDIDATURE } from "@/lib/noteCandidature";

// Même règle que le serveur à l'envoi d'une candidature ; une seule question par destinataire.
const reponses = new Map();
function demander(supabase, id) {
  if (!reponses.has(id)) {
    reponses.set(
      id,
      Promise.resolve(supabase.rpc("publieur_recoit_les_candidatures", { p_publieur_id: id })).then(({ data, error }) => {
        if (error) {
          reponses.delete(id);
          return null;
        }
        return data === true;
      })
    );
  }
  return reponses.get(id);
}

export default function NoteCandidature({ supabase, message, messages }) {
  const utile = message?.sender === "me" && emailParti(message);
  const destinataire = message?.receiverId || null;
  const [reponse, setReponse] = useState(null);

  useEffect(() => {
    if (!utile || !destinataire) return;
    let annule = false;
    demander(supabase, destinataire).then((oui) => {
      if (!annule) setReponse({ id: destinataire, oui });
    });
    return () => {
      annule = true;
    };
  }, [supabase, utile, destinataire]);

  // Offre sans compte destinataire : personne ne peut répondre ici.
  const peutRepondre = !destinataire ? false : reponse?.id === destinataire ? reponse.oui : null;
  const aRepondu = Boolean(destinataire) && (messages || []).some((m) => m.senderId === destinataire);
  if (!afficherNoteCandidature(message, { peutRepondre, aRepondu })) return null;
  return <p className="text-xs font-semibold text-gray-600">{NOTE_CANDIDATURE}</p>;
}
