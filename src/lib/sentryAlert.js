import { autoriserEmailAlerte, PLAFOND_ALERTES_PAR_JOUR } from "./limiteEmailsAlerte.js";
/**
 * Alerte email admin pour les erreurs critiques capturées par Sentry.
 *
 * Aucun jeton d'API Sentry n'est accessible depuis cet environnement pour
 * configurer une règle d'alerte native côté tableau de bord Sentry — cette
 * alerte est donc implémentée au niveau code, déclenchée depuis beforeSend
 * (sentry.server.config.js / sentry.edge.config.js), APRÈS scrubbing :
 * l'email ne doit jamais contenir plus de données que ce que Sentry
 * lui-même recevrait.
 *
 * "Critique" (au sens de ce fichier) :
 *  - toute exception non gérée (event.exception) — couvre les "500"
 *    remontés automatiquement par onRequestError (instrumentation.js),
 *    sans qu'aucun code d'appel supplémentaire soit nécessaire ;
 *  - tout event.message explicitement marqué tags.critical = "true" —
 *    utilisé pour les échecs de paiement/webhook qui sont aujourd'hui
 *    catchés et journalisés (console.error) plutôt que jetés, donc
 *    invisibles pour onRequestError. Voir les appels
 *    Sentry.captureMessage(..., { level: "error", tags: { critical: "true" } })
 *    ajoutés aux points d'échec réellement actionnables de
 *    api/pay/checkout, api/pay/kpay-webhook et api/pay/paydunya-webhook —
 *    pas exhaustif sur CHAQUE avertissement mineur de ces fichiers
 *    (ex. un montant incohérent déjà journalisé et déjà répondu 200 pour
 *    éviter une boucle de retry webhook reste un simple log, pas une
 *    alerte), seulement les échecs francs (signature invalide, erreur
 *    interne, commande introuvable).
 */

/**
 * Marque explicitement un échec de paiement/webhook comme critique auprès
 * de Sentry — nécessaire car ces échecs sont aujourd'hui catchés et
 * journalisés (console.error) plutôt que jetés, donc invisibles pour la
 * capture automatique onRequestError. best-effort : ne jette jamais (un
 * échec de Sentry.captureMessage ne doit jamais faire échouer la route
 * elle-même).
 */
export function captureCriticalPaymentError(message, extra = {}) {
  try {
    // Import dynamique : évite d'alourdir chaque route qui n'a pas besoin
    // du SDK complet au chargement, cohérent avec l'import dynamique de
    // "resend" plus bas dans ce fichier.
    import("@sentry/nextjs").then((Sentry) => {
      Sentry.captureMessage(message, { level: "error", tags: { critical: "true" }, extra });
    });
  } catch (err) {
    console.error("[sentryAlert] Échec captureCriticalPaymentError:", err?.message);
  }
  // L'e-mail part par Sentry (sendCriticalAlertEmail). La cloche et le téléphone de l'administrateur partent d'ici, seulement sur Vercel.
  if (process.env.VERCEL) prevenirAdministrateur(message, extra);
}

function prevenirAdministrateur(message, extra) {
  const travail = import("./avisAdmin.js")
    .then(({ signalerAlerte }) => signalerAlerte(message, extra))
    .catch((err) => console.error("[sentryAlert] Avis à l'administrateur :", err?.message));
  // « after » garde la fonction Vercel en vie jusqu'à la fin de l'envoi, sans retarder la réponse.
  import("next/server")
    .then(({ after }) => after(travail))
    .catch(() => {}); // hors d'une requête : l'envoi suit son cours
}

export function isCriticalSentryEvent(event) {
  if (!event) return false;
  if (event.exception?.values?.length > 0) return true;
  return event.tags?.critical === "true" || event.tags?.critical === true;
}

function summarizeEvent(event) {
  const route = event?.request?.url || "route inconnue";
  const method = event?.request?.method || "";
  const exceptionValue = event?.exception?.values?.[0];
  const title = exceptionValue
    ? `${exceptionValue.type || "Erreur"} : ${exceptionValue.value || ""}`
    : event?.message || "Erreur critique";
  const level = event?.level || "error";
  const eventId = event?.event_id || "inconnu";
  const extraEntries = Object.entries(event?.extra || {})
    .map(([k, v]) => `${k} = ${typeof v === "string" ? v : JSON.stringify(v)}`)
    .join("\n");

  return { route, method, title, level, eventId, extraEntries };
}

/**
 * Envoi best-effort : un échec d'envoi d'alerte ne doit jamais faire
 * échouer la capture Sentry elle-même (beforeSend doit toujours retourner
 * l'event, même si ce mail échoue).
 */
// Réglages des e-mails envoyés à l'administrateur (alertes et ventes). null : aucune clé, rien à envoyer.
function reglagesEmailAdmin(env = process.env) {
  const cle = env.RESEND_API_KEY;
  if (!cle || cle === "re_dummy_key") return null;
  const adresse = env.ADMIN_ALERT_EMAIL || "facilitefacile62@gmail.com";
  const expediteur = env.RESEND_FROM_ALERTS || (env.NODE_ENV === "production" ? "Facilite Alertes <alertes@ffacilite.com>" : "Facilite <onboarding@resend.dev>");
  const destinataire = expediteur.includes("onboarding@resend.dev") ? env.RESEND_TEST_RECIPIENT || env.RESEND_VERIFIED_EMAIL || adresse : adresse;
  return { cle, expediteur, destinataire };
}

export async function envoyerEmailAdmin({ sujet, html }) {
  const reglages = reglagesEmailAdmin();
  if (!reglages) return;
  const { Resend } = await import("resend");
  const { error } = await new Resend(reglages.cle).emails.send({ from: reglages.expediteur, to: reglages.destinataire, subject: sujet, html });
  if (error) console.error("[sentryAlert] E-mail à l'administrateur refusé :", error.message);
}

export async function sendCriticalAlertEmail(event, { autoriser = autoriserEmailAlerte } = {}) {
  const reglages = reglagesEmailAdmin();
  if (!reglages) {
    console.warn("[sentryAlert] RESEND_API_KEY absente, alerte non envoyée.");
    return;
  }

  const { route, method, title, level, eventId, extraEntries } = summarizeEvent(event);

  // Un e-mail par problème et par heure, et un plafond par jour : les alertes ne doivent jamais épuiser les e-mails de candidature.
  const { envoyer, motif, dernier } = await autoriser(title);
  if (!envoyer) {
    console.warn(`[sentryAlert] E-mail d'alerte non envoyé (${motif}).`);
    return;
  }

  try {
    const { Resend } = await import("resend");
    const resend = new Resend(reglages.cle);
    await resend.emails.send({
      from: reglages.expediteur,
      to: reglages.destinataire,
      subject: `🚨 [Facilite] Erreur critique (${level}) — ${title.slice(0, 80)}`,
      html: `
        <div style="font-family: sans-serif; line-height: 1.5; color: #333;">
          <h2 style="color: #DC2626;">Erreur critique détectée</h2>
          <table style="width: 100%; border-collapse: collapse; margin: 15px 0;">
            <tr><td style="padding: 6px; font-weight: bold; width: 140px;">Titre :</td><td style="padding: 6px;">${title}</td></tr>
            <tr><td style="padding: 6px; font-weight: bold;">Route :</td><td style="padding: 6px;">${method} ${route}</td></tr>
            <tr><td style="padding: 6px; font-weight: bold;">Niveau :</td><td style="padding: 6px;">${level}</td></tr>
            <tr><td style="padding: 6px; font-weight: bold;">Sentry event ID :</td><td style="padding: 6px; font-family: monospace;">${eventId}</td></tr>
          </table>
          ${extraEntries ? `<pre style="background:#f9f9f9; padding:12px; border-radius:8px; font-size:12px;">${extraEntries}</pre>` : ""}
          ${dernier ? `<p><strong>Plafond de ${PLAFOND_ALERTES_PAR_JOUR} e-mails d'alerte atteint pour aujourd'hui :</strong> les suivantes restent dans Sentry, et sur la cloche pour les paiements.</p>` : ""}
          <p style="font-size:12px; color:#777;">Données déjà passées par le scrubbing Sentry (jamais de cookies, jetons, ni champs sensibles).</p>
        </div>
      `,
    });
  } catch (err) {
    console.error("[sentryAlert] Échec d'envoi de l'alerte email:", err?.message);
  }
}
