// Qui écrit, tel qu'on l'affiche : boutique (Locaux), entreprise (recruteur), Support, sinon la personne.
// Dans Locaux, un particulier garde son nom masqué (prénom + initiale), comme sur le site.
export const nomMasque = (complet) => {
  const [prenom, ...reste] = String(complet || "").trim().split(/\s+/);
  return prenom ? prenom + (reste.length ? ` ${reste[0][0].toUpperCase()}.` : "") : "";
};

export async function nomAffiche(admin, userId, locaux) {
  const lire = async (table, colonnes, filtres) => {
    try {
      let q = admin.from(table).select(colonnes);
      for (const [c, v] of filtres) q = q.eq(c, v);
      return (await q.limit(1).maybeSingle()).data;
    } catch {
      return null; // lecture ratée : on retombe sur la personne
    }
  };
  if (locaux) {
    const boutique = await lire("marketplace_stores", "nom", [["owner_id", userId], ["actif", true]]);
    if (boutique?.nom?.trim()) return boutique.nom.trim();
  } else {
    if ((await lire("user_roles", "role", [["user_id", userId]]))?.role === "admin") return "Support RH Facilité";
    const recruteur = await lire("recruiter_profiles", "company_name", [["user_id", userId]]);
    if (recruteur?.company_name?.trim()) return recruteur.company_name.trim();
  }
  const complet = (await lire("profiles", "full_name", [["id", userId]]))?.full_name?.trim() || "";
  return locaux ? nomMasque(complet) : complet;
}
