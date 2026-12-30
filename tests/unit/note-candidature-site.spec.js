import { test, expect } from "@playwright/test";
import { afficherNoteCandidature, NOTE_CANDIDATURE } from "../../src/lib/noteCandidature.js";

const sansReponse = { peutRepondre: false, aRepondu: false };
const message = (destinataire) => ({ sender: "me", text: `💼 Candidature envoyée pour le poste : Chauffeur (Exemple)\n📧 Destinataire : ${destinataire}` });

test("e-mail parti et aucune réponse possible : la note s'affiche", () => {
  expect(afficherNoteCandidature(message("rh@exemple.sn"), sansReponse)).toBe(true);
  expect(NOTE_CANDIDATURE).toBe("Envoyée par e-mail. L'entreprise répondra par téléphone ou par e-mail.");
});

test("aucune note sans e-mail, ou avec une réponse possible, reçue ou inconnue", () => {
  expect(afficherNoteCandidature(message("boîte de réception de l'offre sur Facilité"), sansReponse)).toBe(false);
  for (const etat of [{ peutRepondre: true, aRepondu: false }, { peutRepondre: null, aRepondu: false }, { peutRepondre: false, aRepondu: true }]) {
    expect(afficherNoteCandidature(message("rh@exemple.sn"), etat)).toBe(false);
  }
});

test("reçu reconstruit : une adresse inventée dans le texte ne compte pas", () => {
  const recu = { ...message("recrutement@exemple.sn"), isCandidatureReceipt: true, candidatureData: {} };
  expect(afficherNoteCandidature(recu, sansReponse)).toBe(false);
  expect(afficherNoteCandidature({ ...recu, candidatureData: { job_offers: { contact_email: "rh@exemple.sn" } } }, sansReponse)).toBe(true);
});
