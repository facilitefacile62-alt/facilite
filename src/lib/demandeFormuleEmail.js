import { FACILITE_EMAIL_CONTACT } from "@/lib/contactFacilite";

// E-mail envoyé à l'administrateur quand un recruteur clique sur « Choisir cette formule » (route /api/recruteur/formule).
// Même mécanique que l'alerte critique (src/lib/sentryAlert.js) : Resend, repli de test hors production, et jamais d'exception — un échec d'envoi
// ne doit pas empêcher d'enregistrer la demande (elle reste visible dans /admin/formules-recruteurs et par notification dans l'application).

function echapper(valeur) {
  return String(valeur ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * @param {{ nom?: string, email?: string, formule: string, prixFcfa: number, modifiee?: boolean }} demande
 * @returns {Promise<{ delivered: boolean, reason?: string }>}
 */
export async function envoyerEmailDemandeFormule({ nom, email, formule, prixFcfa, modifiee = false }) {
  const cleResend = process.env.RESEND_API_KEY;
  if (!cleResend || cleResend === "re_dummy_key") {
    console.warn("[demandeFormule] RESEND_API_KEY absente : e-mail à l'administrateur non envoyé (la demande reste visible dans l'administration).");
    return { delivered: false, reason: "no_api_key" };
  }

  const adresseAdmin = process.env.ADMIN_ALERT_EMAIL || FACILITE_EMAIL_CONTACT;
  const enProduction = process.env.NODE_ENV === "production";
  const expediteur = process.env.RESEND_FROM_ALERTS || (enProduction ? "Facilite <notifications@ffacilite.com>" : "Facilite <onboarding@resend.dev>");
  const modeEssai = expediteur.includes("onboarding@resend.dev");
  const destinataire = modeEssai ? process.env.RESEND_TEST_RECIPIENT || process.env.RESEND_VERIFIED_EMAIL || adresseAdmin : adresseAdmin;

  const prix = `${Number(prixFcfa).toLocaleString("fr-FR")} FCFA par mois`;
  const lienAdmin = `${process.env.NEXT_PUBLIC_APP_URL?.startsWith("http") ? process.env.NEXT_PUBLIC_APP_URL : "https://ffacilite.com"}/admin/formules-recruteurs`;

  try {
    const { Resend } = await import("resend");
    const resend = new Resend(cleResend);
    const { error } = await resend.emails.send({
      from: expediteur,
      to: destinataire,
      subject: `${modeEssai ? "[Essai] " : ""}Demande de formule recruteur : ${formule}`,
      html: `
        <div style="font-family: sans-serif; line-height: 1.5; color: #333;">
          <h2 style="color: #085041;">${modifiee ? "Un recruteur a changé sa demande de formule" : "Nouvelle demande de formule recruteur"}</h2>
          <table style="border-collapse: collapse; margin: 15px 0;">
            <tr><td style="padding: 6px; font-weight: bold; width: 140px;">Recruteur :</td><td style="padding: 6px;">${echapper(nom) || "Nom non renseigné"}</td></tr>
            <tr><td style="padding: 6px; font-weight: bold;">E-mail :</td><td style="padding: 6px;">${echapper(email) || "Non renseigné"}</td></tr>
            <tr><td style="padding: 6px; font-weight: bold;">Formule :</td><td style="padding: 6px;">${echapper(formule)} (${echapper(prix)})</td></tr>
          </table>
          <p>Convenez du règlement avec le recruteur, puis activez la formule :</p>
          <p><a href="${echapper(lienAdmin)}" style="display:inline-block;background:#10E688;color:#0a0a0a;font-weight:bold;padding:10px 20px;border-radius:8px;text-decoration:none;">Voir les demandes</a></p>
        </div>
      `,
    });
    if (error) {
      console.error("[demandeFormule] Échec d'envoi de l'e-mail :", error.message || error);
      return { delivered: false, reason: error.message };
    }
    return { delivered: true };
  } catch (err) {
    console.error("[demandeFormule] Exception d'envoi de l'e-mail :", err?.message);
    return { delivered: false, reason: err?.message };
  }
}
