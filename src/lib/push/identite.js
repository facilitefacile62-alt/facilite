// Qui écrit, tel qu'on l'affiche : boutique (Locaux), entreprise (recruteur), Support, sinon la personne.
// Dans Locaux, un particulier garde son nom masqué (prénom + initiale), comme sur le site.
export const nomMasque = (complet) => {
  const [prenom, ...reste] = String(complet || "").trim().split(/\s+/);
  return prenom ? prenom + (reste.length ? ` ${reste[0][0].toUpperCase()}.` : "") : "";
};

// Recruteur premium : vérifié, pas administrateur (fonction de la base) et formule payante active. Seul lui a son nom d'entreprise.
async function estPremium(admin, lire, userId) {
  if (!(await lire("recruiter_plans", "active", [["user_id", userId]]))?.active) return false;
  try {
    return (await admin.rpc("publieur_recoit_les_candidatures", { p_publieur_id: userId })).data === true;
  } catch {
    return false;
  }
}

export async function nomAffiche(admin, userId, locaux) {
  const lire = async (table, colonnes, filtres, recent) => {
    try {
      let q = admin.from(table).select(colonnes);
      for (const [c, v] of filtres) q = q.eq(c, v);
      if (recent) q = q.order("created_at", { ascending: false }); // plusieurs boutiques : la plus récente, comme l'application
      return (await q.limit(1).maybeSingle()).data;
    } catch {
      return null; // lecture ratée : on retombe sur la personne
    }
  };
  if (locaux) {
    const boutique = await lire("marketplace_stores", "nom", [["owner_id", userId], ["actif", true]], true);
    if (boutique?.nom?.trim()) return boutique.nom.trim();
  } else {
    if ((await lire("user_roles", "role", [["user_id", userId]]))?.role === "admin") return "Support RH Facilité";
    if (await estPremium(admin, lire, userId)) {
      const recruteur = await lire("recruiter_profiles", "company_name", [["user_id", userId]]);
      if (recruteur?.company_name?.trim()) return recruteur.company_name.trim();
    }
  }
  const complet = (await lire("profiles", "full_name", [["id", userId]]))?.full_name?.trim() || "";
  return locaux ? nomMasque(complet) : complet;
}
