// Avis à l'administrateur sur les paiements : chaque vente (e-mail, cloche, téléphone) et chaque alerte (cloche et téléphone ; l'e-mail d'alerte
// part déjà par sentryAlert.js). Aucune donnée du client : montant, type d'achat, référence de la commande.
// Rien ne part hors de Vercel (tests, poste de développement). Ne lève jamais et n'attend pas plus de 5 secondes : un avis raté ne change rien
// au paiement. Imports relatifs : le module se teste sous Node, hors du serveur Next.
import { envoyerEmailAdmin } from "./sentryAlert.js";
import { envoyerNotification } from "./push/envoyer.js";

const PAGE = "/admin/commandes-orange";
const DELAI_MAX_MS = 5_000;
const HEURE_MS = 3_600_000;
const ORIGINES = {
  webhook: "la notification d'Orange",
  page: "la page du client",
  rattrapage: "le rattrapage (la notification d'Orange n'était pas arrivée)",
  admin: "une revérification dans l'administration",
};

export const montantEnF = (montant) => `${String(Math.round(Number(montant))).replace(/\B(?=(\d{3})+(?!\d))/g, " ")} F`;
const referenceCourte = (reference) => String(reference || "").slice(0, 8);
const noter = (quoi) => (err) => console.error(`[Avis admin] ${quoi} :`, err?.message || err);

// On attend l'envoi (sinon Vercel peut couper la fonction avant), mais jamais plus que `delaiMs`.
function attendre(travail, delaiMs) {
  return new Promise((fini) => {
    const minuteur = setTimeout(fini, delaiMs);
    const terminer = () => {
      clearTimeout(minuteur);
      fini();
    };
    travail.then(terminer, terminer);
  });
}

/** Cloche (site et application) puis téléphone de chaque administrateur. Le même avis, non lu, de moins d'une heure n'est pas répété. */
export async function prevenirAdministrateurs(admin, { type, titre, texte }, { envoyerPush = envoyerNotification, maintenant = Date.now() } = {}) {
  const { data: roles, error } = await admin.from("user_roles").select("user_id").eq("role", "admin");
  if (error) throw new Error(error.message);
  for (const { user_id: userId } of roles || []) {
    const { data: deja } = await admin
      .from("notifications")
      .select("id")
      .eq("user_id", userId)
      .eq("content", texte)
      .eq("is_read", false)
      .gt("created_at", new Date(maintenant - HEURE_MS).toISOString())
      .limit(1);
    if (deja?.length) continue;
    const { error: erreurCloche } = await admin.from("notifications").insert({ user_id: userId, type: "system", content: texte, link: PAGE });
    if (erreurCloche) noter("cloche")(erreurCloche);
    await envoyerPush(admin, userId, type, { titre, corps: texte, lien: PAGE });
  }
}

/**
 * Une alerte de paiement, sur la cloche et le téléphone (l'e-mail part par sentryAlert.js). De `extra`, seule la référence de la commande ou de la
 * transaction est reprise, jamais un identifiant de personne.
 */
export async function signalerAlerte(message, extra = {}, { actif = Boolean(process.env.VERCEL), admin, envoyerPush, delaiMs = DELAI_MAX_MS } = {}) {
  if (!actif) return;
  const reference = extra.reference || extra.transactionId || extra.inscriptionId;
  const texte = `Alerte paiement : ${message}${reference ? ` (réf. ${referenceCourte(reference)})` : ""}`;
  await attendre(
    (async () => {
      const base = admin ?? (await import("./supabaseAdmin.js")).getSupabaseAdmin();
      await prevenirAdministrateurs(base, { type: "alerte", titre: "Alerte paiement", texte }, { envoyerPush });
    })().catch(noter("alerte")),
    delaiMs
  );
}

/**
 * Une vente : le paiement est reçu ET crédité. À appeler une seule fois, au moment où la commande passe à « payée ».
 * `vente` : { type: "jetons" | "formation", montantXof, jetons, reference, origine: "webhook" | "page" | "rattrapage" | "admin" }.
 */
export async function signalerVente(
  admin,
  { type, montantXof, jetons, reference, origine },
  { actif = Boolean(process.env.VERCEL), envoyerEmail = envoyerEmailAdmin, envoyerPush, delaiMs = DELAI_MAX_MS } = {}
) {
  if (!actif) return;
  const achat = type === "formation" ? "formation CV" : `achat de ${jetons} jetons`;
  const montant = montantEnF(montantXof);
  const lignes = [
    ["Montant", montant],
    ["Achat", achat],
    ["Référence", reference],
    ["Vu par", ORIGINES[origine]],
    ["Heure", new Date().toLocaleString("fr-FR", { timeZone: "Africa/Dakar" })],
  ].filter(([, valeur]) => valeur);
  const html = `<p><strong>Paiement reçu et crédité.</strong></p><ul>${lignes.map(([nom, valeur]) => `<li>${nom} : ${valeur}</li>`).join("")}</ul><p><a href="https://ffacilite.com${PAGE}">Voir les commandes</a></p>`;
  await attendre(
    Promise.all([
      Promise.resolve()
        .then(() => envoyerEmail({ sujet: `Vente Facilité : ${montant} (${achat})`, html }))
        .catch(noter("e-mail")),
      prevenirAdministrateurs(admin, { type: "vente", titre: "Vente", texte: `Vente : ${montant}, ${achat} (réf. ${referenceCourte(reference)})` }, { envoyerPush }).catch(noter("cloche ou téléphone")),
    ]),
    delaiMs
  );
}

/**
 * Comme signalerVente, sans faire attendre l'appelant : ni le crédit ni la réponse ne dépendent de l'envoi. « after » garde la fonction Vercel en vie
 * jusqu'à la fin de l'envoi ; une panne est seulement notée.
 */
export async function signalerVenteSansAttendre(admin, vente, options) {
  const travail = signalerVente(admin, vente, options).catch(noter("vente"));
  try {
    const { after } = await import("next/server");
    after(travail);
  } catch {
    // hors d'une requête (tests, script) : l'envoi suit son cours
  }
}
