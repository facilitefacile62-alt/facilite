import { CATALOGUE_SERVICES, CATEGORIES, calculerMontants, regleDeFrais, servicesParCategorie } from "./catalogueServices.js";
import { FOURNISSEURS, fournisseursActifs } from "./fournisseurs.js";

// Ce que la page /fstore AFFICHE : le catalogue, les moyens de paiement réellement actifs, et pour chaque service le détail prix + frais + total
// de chaque moyen, AVANT que la personne paie. Tout est calculé ici, sur le serveur, par la même fonction que celle qui fixe le montant de la
// commande (calculerMontants) : ce qui est affiché est exactement ce qui sera demandé. Le navigateur ne fournit jamais un montant.

/** Un moyen dont le calcul échoue (prix ou règle invalide) est retiré de l'affichage plutôt que de montrer un montant douteux. */
function devisPour(service, fournisseur, reglagesFrais) {
  try {
    const regle = regleDeFrais(reglagesFrais, fournisseur.id);
    const m = calculerMontants(service, regle);
    return {
      fournisseurId: fournisseur.id,
      montantXof: m.montantXof,
      fraisXof: m.fraisXof,
      totalXof: m.totalXof,
      // Pour le texte « frais de paiement inclus » / « frais de X % ajoutés » : seulement des informations publiques, jamais de secret.
      fraisAjoutes: regle.mode === "ajoutes" && m.fraisXof > 0,
      pourcentageFrais: regle.mode === "ajoutes" ? Number(regle.pourcentage) : 0,
    };
  } catch {
    return null;
  }
}

export function construireOffres({ env = process.env, registre = FOURNISSEURS, catalogue = CATALOGUE_SERVICES, categories = CATEGORIES, reglagesFrais = null } = {}) {
  const actifs = fournisseursActifs(env, registre);
  const moyens = actifs.map((f) => ({ id: f.id, libelle: f.libelle, description: f.description ?? "" }));
  const groupes = servicesParCategorie(catalogue, categories).map((categorie) => ({
    id: categorie.id,
    libelle: categorie.libelle,
    services: categorie.services.map((service) => ({
      id: service.id,
      libelle: service.libelle,
      description: service.description,
      delai: service.delai,
      prixXof: service.prixXof,
      champs: Object.entries(service.champs ?? {}).map(([cle, longueurMax]) => ({ cle, longueurMax })),
      devis: actifs.map((f) => devisPour(service, f, reglagesFrais)).filter(Boolean),
    })),
  }));
  return { moyens, categories: groupes };
}
