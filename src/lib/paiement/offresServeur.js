import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { construireOffres } from "./offres.js";
import { lireReglagesFrais } from "./reglagesFrais.js";

/**
 * Offres affichées par la page /fstore : catalogue + moyens de paiement actifs + détail prix/frais/total de chacun. Lecture seule des pourcentages de
 * frais (table paiement_reglages_frais, réservée au serveur) ; ces pourcentages ne concernent aucune personne. Si la table est absente ou illisible,
 * les valeurs de départ du code s'appliquent (voir reglagesFrais.js) : l'affichage ne tombe jamais, et ce sont les mêmes valeurs que celles utilisées
 * à la création de la commande.
 */
export async function chargerOffres(env = process.env) {
  let reglagesFrais = null;
  try {
    reglagesFrais = await lireReglagesFrais(getSupabaseAdmin());
  } catch {
    reglagesFrais = null;
  }
  return construireOffres({ env, reglagesFrais });
}
