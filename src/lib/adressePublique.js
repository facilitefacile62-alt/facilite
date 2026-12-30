// Adresse publique à AFFICHER ou à PARTAGER : un utilisateur ne doit voir que ffacilite.com. Les adresses enregistrées en base ne changent pas ;
// /media/<bucket>/<chemin> est redirigé (rewrite de next.config.mjs) vers le stockage. Pur, sans import.
// LISTE BLANCHE : uniquement des buckets PUBLICS. Jamais un bucket privé ni une adresse signée. La même liste est dans mobile/src/lib/adressePublique.ts.
export const BUCKETS_PUBLICS = ["modeles-documents", "stories-media", "job-offers", "marketplace-photos", "marketplace-videos", "aide-videos"];

export const HOTE_STOCKAGE = "https://ocfhzwwjvljintabxxlg.supabase.co";
const ORIGINE_PUBLIQUE = "https://ffacilite.com";

/** Remplace dans un texte (adresse seule ou message entier) les adresses publiques du stockage par celles de ffacilite.com. */
export function adressePublique(texte) {
  if (typeof texte !== "string") return texte;
  const motif = new RegExp(`${HOTE_STOCKAGE.replace(/\./g, "\\.")}/storage/v1/object/public/(${BUCKETS_PUBLICS.join("|")})/`, "g");
  return texte.replace(motif, (_, bucket) => `${ORIGINE_PUBLIQUE}/media/${bucket}/`);
}
