// Essai réel du paiement Orange Money : QUI a le droit de créer un paiement. Le prix de test, lui, reste dans prixTestOrange.js.
import { aLePrixTest, idsPrixTest } from "./prixTestOrange.js";

/** Réponse faite à un compte qui n'a pas le droit de payer pendant l'essai. */
export const MESSAGE_ORANGE_FERME = "Le paiement Orange Money n'est pas encore ouvert.";

/**
 * Tant que la variable ORANGE_TEST_PRIX_USER_IDS EXISTE, seuls les comptes qu'elle liste peuvent payer (jetons et formation CV).
 * Vide ou mal écrite (une seule valeur qui n'est pas un identifiant) : personne. Variable supprimée : tout compte connecté peut payer.
 */
export function peutPayerOrange(userId, env = process.env) {
  if (env.ORANGE_TEST_PRIX_USER_IDS === undefined) return true;
  const valeurs = String(env.ORANGE_TEST_PRIX_USER_IDS).split(/[\s,;]+/).filter(Boolean);
  if (valeurs.length !== idsPrixTest(env).length) return false;
  return aLePrixTest(userId, env);
}
