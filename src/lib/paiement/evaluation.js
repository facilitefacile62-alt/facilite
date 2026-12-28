// Jugement d'une réponse de fournisseur de paiement face à la commande. Module pur (aucun réseau, aucune base).
//
// `lu` est la forme NORMALISÉE que chaque fournisseur produit à partir de SA réponse (notification ou appel de statut) :
//   { statut: "succes" | "echec" | "abandon" | "attente", reference, montantXof, devise, transactionId }
// Un fournisseur qui ne sait pas remplir un champ le laisse absent : un champ absent n'est JAMAIS présumé conforme.
//
// Retourne { etat, raison, transactionId } avec etat ∈ "succes" | "echec" | "annule" | "attente" | "incoherent" :
//   succes     : statut « succes », référence = identifiant de la commande, montant = total de la commande (franc pour franc), devise XOF ;
//   incoherent : « succes » annoncé mais référence, montant ou devise absents ou différents → jamais de passage à « payée », alerte ;
//   echec      : refus ou échec final ;   annule : abandon constaté ;   attente : tout le reste, y compris un statut inconnu.

export function evaluerReponseFournisseur(lu, commande) {
  const transactionId = lu?.transactionId ? String(lu.transactionId) : null;
  const sortie = (etat, raison) => ({ etat, raison, transactionId });
  switch (lu?.statut) {
    case "echec":
      return sortie("echec", "échec chez le fournisseur");
    case "abandon":
      return sortie("annule", "paiement abandonné");
    case "succes":
      break;
    default:
      return sortie("attente", `statut ${lu?.statut ?? "absent"}`);
  }
  if (lu.reference === null || lu.reference === undefined || String(lu.reference) === "") return sortie("incoherent", "référence absente");
  if (String(lu.reference) !== String(commande.id)) return sortie("incoherent", "référence différente");
  if (!Number.isInteger(lu.montantXof) || !Number.isInteger(commande.total_xof) || lu.montantXof !== commande.total_xof) return sortie("incoherent", "montant absent ou différent");
  if (typeof lu.devise !== "string" || lu.devise.toUpperCase() !== "XOF") return sortie("incoherent", "devise absente ou différente");
  return sortie("succes", "ok");
}
