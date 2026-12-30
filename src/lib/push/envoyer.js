// Envoi d'une notification par l'API push d'Expo, côté serveur seulement (client service_role). Les appelants peuvent préciser le titre et le texte
// (nom de l'expéditeur, début du message, offre) : ils passent alors par les serveurs d'Expo et de Google (voir la politique de confidentialité).
// Ne lève jamais : une notification ratée ne doit rien annuler.
import { uneLigne } from "./apercu.js";

const URL_EXPO = "https://exp.host/--/api/v2/push/send";

export const TEXTES = {
  message: { titre: "Nouveau message", corps: "Ouvrez FFacilite pour le lire.", lien: "/messagerie" },
  candidature: { titre: "Candidature", corps: "Il y a du nouveau sur une de vos candidatures.", lien: "/messagerie" },
  candidatureRecue: { titre: "Candidature reçue", corps: "Vous avez reçu une candidature.", lien: "/messagerie" },
  entretien: { titre: "Entretien programmé", corps: "Ouvrez FFacilite pour les détails.", lien: "/messagerie" },
  offre: { titre: "Nouvelle offre", corps: "Une offre peut correspondre à votre profil.", lien: "/offres" },
};

export async function envoyerNotification(admin, userId, type, { titre, corps, lien, tag, fetchImpl = fetch, jetonExpo = process.env.EXPO_ACCESS_TOKEN } = {}) {
  const texte = TEXTES[type];
  if (!texte || !userId) return { envoyees: 0 };
  try {
    const { data, error } = await admin.from("push_tokens").select("jeton").eq("user_id", userId);
    if (error) throw error;
    const jetons = (data || []).map((l) => l.jeton);
    if (!jetons.length) return { envoyees: 0 };
    const reponse = await fetchImpl(URL_EXPO, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(jetonExpo ? { Authorization: `Bearer ${jetonExpo}` } : {}) },
      body: JSON.stringify(jetons.map((to) => ({ to, title: uneLigne(titre || texte.titre), body: uneLigne(corps || texte.corps, 180), data: { lien: lien || texte.lien }, channelId: "general", ...(tag ? { tag } : {}) }))),
      signal: AbortSignal.timeout(10_000),
    });
    if (!reponse.ok) throw new Error(`Expo HTTP ${reponse.status}`);
    const tickets = (await reponse.json()).data || [];
    // Appareil désinstallé ou jeton périmé : on le supprime.
    const morts = jetons.filter((_, i) => tickets[i]?.details?.error === "DeviceNotRegistered");
    if (morts.length) await admin.from("push_tokens").delete().in("jeton", morts);
    return { envoyees: tickets.filter((t) => t?.status === "ok").length };
  } catch (e) {
    console.error("[push] envoi impossible :", e?.message || e);
    return { envoyees: 0 };
  }
}
