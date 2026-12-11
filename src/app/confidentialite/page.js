import { connection } from "next/server";
import { candidatsSansDeepseek } from "@/lib/iaCandidats";
import ConfidentialiteContenu from "./ConfidentialiteContenu";

/**
 * Page /confidentialite (et /politique-de-confidentialite, qui la réexporte).
 *
 * Composant SERVEUR : il lit l'interrupteur IA_CANDIDATS_SANS_DEEPSEEK à chaque demande (`connection()` empêche le pré-rendu figé au build), exactement comme les
 * routes qui envoient les données à l'intelligence artificielle. La page ne peut donc jamais dire autre chose que ce que le code fait : interrupteur ouvert,
 * elle annonce que les données de candidats ne vont jamais chez DeepSeek ; fermé, elle garde le texte d'aujourd'hui. Le texte lui-même est dans
 * ConfidentialiteContenu.jsx (composant client : sommaire, impression, copie de l'adresse) et src/lib/confidentialiteIA.js.
 */
export default async function ConfidentialitePage() {
  await connection();
  return <ConfidentialiteContenu sansDeepseek={candidatsSansDeepseek()} />;
}
