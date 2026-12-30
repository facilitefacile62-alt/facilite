import { notFound } from "next/navigation";
import { paiementFstoreActif } from "@/lib/paiement/fournisseurs";
import { chargerOffres } from "@/lib/paiement/offresServeur";
import FstoreClient from "./FstoreClient";

// Lit PAIEMENT_FSTORE_ACTIF et les moyens de paiement actifs à CHAQUE requête (jamais figés au moment du build).
export const dynamic = "force-dynamic";

export const metadata = {
  title: "FStore | Facilité",
  description: "CV, lettres de motivation, demandes et traductions : des services rédigés pour vous, payables en ligne.",
  robots: { index: false, follow: false },
};

// Interrupteur éteint (par défaut), ou aucun moyen de paiement actif : la page n'existe pas (404), rien n'est annoncé.
export default async function FstorePage() {
  if (!paiementFstoreActif()) notFound();
  const offres = await chargerOffres();
  return <FstoreClient offres={offres} wolofPropose={process.env.FSTORE_WOLOF === "true"} />;
}
