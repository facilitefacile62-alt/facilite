import { evaluerConfirmationOrange, rechercherTransactionOrange } from "./orangeMoney.js";

/**
 * Suivi d'une commande « en attente » que la page du client interroge. Si Orange confirme le paiement (SUCCESS, même référence, même
 * montant), la commande est validée tout de suite, avec la même transition atomique que la notification et le rattrapage : jamais deux
 * fois. Aucune autre réponse ne modifie la commande : elle n'est jamais marquée « échouée » d'ici.
 *
 * Retourne { credite, orangeStatus, paiementAnnonce }. `paiementAnnonce` : Orange a annoncé un paiement réussi (notification au journal,
 * ou statut SUCCESS) sans qu'il soit encore validé ; la page demande alors de ne pas payer une deuxième fois.
 *
 * `journal` : { table, colonne } du journal des notifications de ce type de commande. `rechercher` remplace Orange dans les tests.
 */
export async function suivreCommandeEnAttente({ admin, commande, montantXof, journal, appliquer }, { rechercher = rechercherTransactionOrange } = {}) {
  let orangeStatus = null;
  try {
    const reponse = await rechercher({ reference: commande.id });
    orangeStatus = reponse.status || null;
    const confirmation = evaluerConfirmationOrange(reponse, { reference: commande.id, montantXof });
    if (confirmation.etat === "succes" && reponse.transactionId) {
      const { resultat } = await appliquer(admin, commande, confirmation, reponse.transactionId);
      if (resultat === "credite" || resultat === "deja_traite") return { credite: true, orangeStatus, paiementAnnonce: true };
    }
  } catch (erreur) {
    // Orange indisponible : la page continue d'afficher « en attente » et redemandera.
    console.error("[Suivi Orange] Vérification impossible :", erreur.message);
  }

  const { count } = await admin.from(journal.table).select("id", { count: "exact", head: true }).eq(journal.colonne, commande.id).ilike("status", "success");
  return { credite: false, orangeStatus, paiementAnnonce: (count ?? 0) > 0 || String(orangeStatus).toUpperCase() === "SUCCESS" };
}
