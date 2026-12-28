import { FRAIS_PAR_DEFAUT, REGLE_FRAIS_NEUTRE, regleDeFrais, reglageFraisValide } from "./catalogueServices.js";

// Réglages des frais par moyen de paiement, modifiables par un administrateur SANS redéployer (table paiement_reglages_frais, serveur seulement).
// Tant que la table n'existe pas ou n'est pas lisible, les valeurs de départ du code (FRAIS_PAR_DEFAUT) s'appliquent : le site ne tombe jamais.

export const TABLE_REGLAGES_FRAIS = "paiement_reglages_frais";

/** Réglages effectifs : { [fournisseur]: { mode, pourcentage } }, complétés par les valeurs de départ. */
export async function lireReglagesFrais(admin, identifiants = Object.keys(FRAIS_PAR_DEFAUT)) {
  let lignes = [];
  try {
    const { data, error } = await admin.from(TABLE_REGLAGES_FRAIS).select("fournisseur, mode, pourcentage");
    if (!error && Array.isArray(data)) lignes = data;
  } catch {
    lignes = [];
  }
  const enBase = Object.fromEntries(lignes.map((l) => [l.fournisseur, { mode: l.mode, pourcentage: Number(l.pourcentage) }]));
  return Object.fromEntries(identifiants.map((id) => [id, regleDeFrais(enBase, id)]));
}

/** Enregistre la règle d'UN moyen de paiement. Refuse une règle invalide ou un moyen de paiement inconnu. Retourne { ok, erreur }. */
export async function enregistrerReglageFrais(admin, fournisseurId, regle, adminId, identifiantsValides = Object.keys(FRAIS_PAR_DEFAUT)) {
  if (!identifiantsValides.includes(fournisseurId)) return { ok: false, erreur: { message: "moyen de paiement inconnu" } };
  if (!reglageFraisValide(regle)) return { ok: false, erreur: { message: "règle invalide" } };
  const ligne = { mode: regle.mode, pourcentage: Number(regle.pourcentage), updated_at: new Date().toISOString(), updated_by: adminId };
  const { data, error } = await admin.from(TABLE_REGLAGES_FRAIS).update(ligne).eq("fournisseur", fournisseurId).select("fournisseur");
  if (error) return { ok: false, erreur: error };
  if (Array.isArray(data) && data.length === 1) return { ok: true, erreur: null };
  const { error: erreurInsertion } = await admin.from(TABLE_REGLAGES_FRAIS).insert({ fournisseur: fournisseurId, ...ligne });
  return { ok: !erreurInsertion, erreur: erreurInsertion ?? null };
}

export { REGLE_FRAIS_NEUTRE };
