/**
 * Fichiers d'un compte, effacés AVANT le compte par la tâche de purge (scénario court, 12/12/2026).
 *
 * Règle : on ne touche qu'à ce qui est rangé dans le DOSSIER de la personne (« <identifiant>/… ») dans les stockages ci-dessous : tous les envois
 * d'une personne se rangent sous son identifiant. Toujours par le service de stockage, jamais en SQL (le fichier resterait).
 *
 * Gardés, même dans son dossier :
 *  - les images et audios encore utilisés par une offre d'un AUTRE compte (ou sans compte), par exemple une annonce transférée à l'administrateur ;
 *  - les pièces jointes de ses messages qui ont été signalés.
 */
export const STOCKAGES_PERSONNELS = [
  "resumes",
  "completed_cvs",
  "avatars",
  "covers",
  "chat-attachments",
  "job-offers",
  "marketplace-photos",
  "marketplace-videos",
  "badge-documents",
  "livreur-documents",
  "chauffeur-documents",
  "aide-vocaux",
];

// Jamais touchés : « invoices » (documents comptables), « banque-cv » (gérée par l'administration) et les contenus de l'administration.
export const STOCKAGES_CONSERVES = ["invoices", "banque-cv", "aide-videos", "modeles-documents", "stories-media", "cv-modeles-apercus", "cv-modeles-livres"];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TAILLE_PAGE = 1000;
const TAILLE_LOT = 100;
const PROFONDEUR_MAX = 8;

/** « actif » : tous les comptes ; « test » : les comptes de test seulement ; tout le reste (dont rien) : simulation, aucun fichier effacé. */
export function modeEffacement(valeur) {
  const v = String(valeur || "").trim().toLowerCase();
  return v === "actif" || v === "test" ? v : "simulation";
}

export function doitEffacer(mode, compte) {
  return mode === "actif" || (mode === "test" && compte?.is_test_account === true);
}

export async function listerDossier(admin, stockage, dossier, profondeur = 0) {
  const fichiers = [];
  for (let offset = 0; ; offset += TAILLE_PAGE) {
    const { data, error } = await admin.storage.from(stockage).list(dossier, { limit: TAILLE_PAGE, offset, sortBy: { column: "name", order: "asc" } });
    if (error) {
      if (/bucket not found/i.test(error.message || "")) return fichiers;
      throw new Error(`${stockage} : ${error.message}`);
    }
    for (const entree of data || []) {
      const chemin = `${dossier}/${entree.name}`;
      if (entree.id) fichiers.push(chemin);
      else if (profondeur >= PROFONDEUR_MAX) throw new Error(`${stockage} : dossiers trop imbriqués`);
      else fichiers.push(...(await listerDossier(admin, stockage, chemin, profondeur + 1)));
    }
    if (!data || data.length < TAILLE_PAGE) return fichiers;
  }
}

/** Chemin « <identifiant>/… » contenu dans une adresse de fichier (URL publique, URL signée ou chemin seul). */
export function cheminDansAdresse(adresse, userId) {
  const texte = String(adresse || "");
  const debut = texte.indexOf(`${userId}/`);
  if (debut < 0) return null;
  const chemin = texte.slice(debut).split(/[?#]/)[0];
  try {
    return decodeURIComponent(chemin);
  } catch {
    return chemin;
  }
}

/** Une image « -w1280.webp » a deux variantes (-w480, -w960) : les garder ensemble. */
export function famille(chemin) {
  const m = /^(.*)-w(?:480|960|1280)\.webp$/.exec(chemin);
  return m ? [`${m[1]}-w480.webp`, `${m[1]}-w960.webp`, `${m[1]}-w1280.webp`] : [chemin];
}

async function fichiersAGarder(admin, userId) {
  const garder = { "job-offers": new Set(), "chat-attachments": new Set() };

  const { data: offres, error: erreurOffres } = await admin
    .from("job_offers")
    .select("image_url, audio_url")
    .or(`recruiter_id.is.null,recruiter_id.neq.${userId}`)
    .or(`image_url.ilike.*${userId}/*,audio_url.ilike.*${userId}/*`);
  if (erreurOffres) throw new Error(`offres des autres comptes : ${erreurOffres.message}`);
  for (const offre of offres || []) {
    for (const adresse of [offre.image_url, offre.audio_url]) {
      const chemin = cheminDansAdresse(adresse, userId);
      if (chemin) famille(chemin).forEach((c) => garder["job-offers"].add(c));
    }
  }

  const { data: signalements, error: erreurSignalements } = await admin.from("messages_signalements").select("message_id");
  if (erreurSignalements) throw new Error(`signalements : ${erreurSignalements.message}`);
  const identifiants = [...new Set((signalements || []).map((s) => s.message_id).filter(Boolean))];
  for (let i = 0; i < identifiants.length; i += TAILLE_LOT) {
    const { data: messages, error } = await admin
      .from("messages")
      .select("attachment_url")
      .eq("sender_id", userId)
      .in("id", identifiants.slice(i, i + TAILLE_LOT));
    if (error) throw new Error(`messages signalés : ${error.message}`);
    for (const m of messages || []) {
      const chemin = cheminDansAdresse(m.attachment_url, userId);
      if (chemin) garder["chat-attachments"].add(chemin);
    }
  }

  return garder;
}

/**
 * @returns {{ trouves:number, gardes:number, effaces:number, parStockage:Object, erreurs:string[] }}
 * Lève une erreur si la liste ou les exceptions ne peuvent pas être lues : rien n'est alors effacé.
 */
export async function effacerFichiersCompte(admin, userId, { simuler = true } = {}) {
  // Sans cette garde, un identifiant vide ferait lister la racine d'un stockage, donc les fichiers de tout le monde.
  if (!UUID_RE.test(String(userId || ""))) throw new Error("Identifiant de compte invalide : aucun fichier touché.");

  const garder = await fichiersAGarder(admin, userId);
  const bilan = { trouves: 0, gardes: 0, effaces: 0, parStockage: {}, erreurs: [] };

  // Tout est listé avant le premier effacement.
  const listes = [];
  for (const stockage of STOCKAGES_PERSONNELS) listes.push([stockage, await listerDossier(admin, stockage, userId)]);

  for (const [stockage, fichiers] of listes) {
    if (fichiers.length === 0) continue;
    const aEffacer = fichiers.filter((f) => !garder[stockage]?.has(f));
    bilan.trouves += fichiers.length;
    bilan.gardes += fichiers.length - aEffacer.length;
    bilan.parStockage[stockage] = fichiers.length;
    if (simuler) continue;
    for (let i = 0; i < aEffacer.length; i += TAILLE_LOT) {
      const lot = aEffacer.slice(i, i + TAILLE_LOT);
      const { error } = await admin.storage.from(stockage).remove(lot);
      if (error) bilan.erreurs.push(`${stockage} : ${error.message}`);
      else bilan.effaces += lot.length;
    }
  }

  return bilan;
}
