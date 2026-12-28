import { LIVRAISON, STATUTS_COMMANDE } from "./statuts.js";
import { TABLE_COMMANDES } from "./commandes.js";

// Suivi ADMIN des commandes FStore : liste, remise d'un service fait à la main, remboursement fait à la main. Chaque fonction reçoit le
// client admin ; l'appelant (route) a déjà vérifié que la personne est administratrice. Aucune empreinte de jeton n'est jamais lue ici.

const COLONNES_ADMIN = "id, user_id, service_id, service_libelle, montant_xof, frais_xof, total_xof, devise, statut, livraison_statut, fournisseur, reference_fournisseur, transaction_fournisseur_id, details, paye_le, livree_le, rembourse_le, note_admin, created_at";
const LOT_MAX = 200;

const nettoyerNote = (note) => {
  if (typeof note !== "string") return null;
  const propre = note.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, "").replace(/[<>]/g, "").trim().slice(0, 500);
  return propre || null;
};

/** Les commandes à traiter : payées à livrer d'abord, puis les autres récentes. Ajoute le nom et le téléphone de la personne pour la remise. */
export async function listerCommandesAdmin(admin) {
  const [aLivrer, recentes] = await Promise.all([
    admin.from(TABLE_COMMANDES).select(COLONNES_ADMIN).eq("statut", STATUTS_COMMANDE.PAYEE).eq("livraison_statut", LIVRAISON.A_LIVRER).order("paye_le", { ascending: true }).limit(LOT_MAX),
    admin.from(TABLE_COMMANDES).select(COLONNES_ADMIN).order("created_at", { ascending: false }).limit(LOT_MAX),
  ]);
  if (aLivrer.error || recentes.error) return { erreur: aLivrer.error || recentes.error, aLivrer: [], recentes: [] };

  const idsPersonnes = [...new Set([...(aLivrer.data ?? []), ...(recentes.data ?? [])].map((c) => c.user_id).filter(Boolean))];
  const personnes = new Map();
  if (idsPersonnes.length > 0) {
    const { data } = await admin.from("profiles").select("id, full_name, email, phone").in("id", idsPersonnes);
    for (const p of data ?? []) personnes.set(p.id, { nom: p.full_name ?? null, email: p.email ?? null, telephone: p.phone ?? null });
  }
  const enrichir = (c) => ({ ...c, personne: c.user_id ? personnes.get(c.user_id) ?? null : null });
  const idsLivrer = new Set((aLivrer.data ?? []).map((c) => c.id));
  return { erreur: null, aLivrer: (aLivrer.data ?? []).map(enrichir), recentes: (recentes.data ?? []).filter((c) => !idsLivrer.has(c.id)).map(enrichir) };
}

/** Service remis à la personne : seulement une commande payée encore « à livrer » (jamais deux fois, jamais une commande non payée). */
export async function marquerLivree(admin, commandeId, adminId, note) {
  const maintenant = new Date().toISOString();
  const { data, error } = await admin
    .from(TABLE_COMMANDES)
    .update({ livraison_statut: LIVRAISON.LIVREE, livree_le: maintenant, livree_par: adminId, updated_at: maintenant, ...(nettoyerNote(note) ? { note_admin: nettoyerNote(note) } : {}) })
    .eq("id", commandeId)
    .eq("statut", STATUTS_COMMANDE.PAYEE)
    .eq("livraison_statut", LIVRAISON.A_LIVRER)
    .select("id");
  return { ok: !error && Array.isArray(data) && data.length === 1, erreur: error };
}

/** Remboursement FAIT À LA MAIN chez le fournisseur, puis noté ici : seulement une commande payée. L'argent n'est jamais renvoyé par ce code. */
export async function marquerRemboursee(admin, commandeId, adminId, note) {
  const maintenant = new Date().toISOString();
  const { data, error } = await admin
    .from(TABLE_COMMANDES)
    .update({ statut: STATUTS_COMMANDE.REMBOURSEE, rembourse_le: maintenant, updated_at: maintenant, ...(nettoyerNote(note) ? { note_admin: nettoyerNote(note) } : {}) })
    .eq("id", commandeId)
    .eq("statut", STATUTS_COMMANDE.PAYEE)
    .select("id");
  return { ok: !error && Array.isArray(data) && data.length === 1, erreur: error, adminId };
}
