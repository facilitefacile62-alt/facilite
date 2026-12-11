import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { Resend } from "resend";
import { requireUser, checkRateLimit } from "@/lib/apiAuth";
import { SendApplicationPayloadSchema, validateUploadedFile } from "@/lib/validation";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "@/lib/env";
import { extractAndEmbedResume } from "@/lib/resumeEmbedding";

export const runtime = "nodejs";
// Même contrainte que /api/process-resume : l'extraction du CV importé ici
// peut basculer sur l'OCR, potentiellement lent.
export const maxDuration = 55;

const resend = new Resend(process.env.RESEND_API_KEY || "re_dummy_key");

export async function POST(req) {
  try {
    // Authentification + limite de débit : un envoi d'e-mail est une action
    // ayant un coût (Resend) et un potentiel d'abus (spam) — jamais anonyme.
    const { user, error: authError } = await requireUser(req, { logDenials: true });
    if (authError) return authError;

    const { allowed, error: rateError } = await checkRateLimit(user.id);
    if (!allowed) return rateError;

    const formData = await req.formData();
    const recipientEmail = String(formData.get("recipientEmail") || "").trim();
    const subject = String(formData.get("subject") || "").trim();
    const message = String(formData.get("message") || "").trim();
    const existingCvId = formData.get("existingCvId");
    const cvFile = formData.get("cvFile");

    const emailCheck = SendApplicationPayloadSchema.shape.recipientEmail.safeParse(recipientEmail);
    if (!emailCheck.success) {
      return NextResponse.json({ error: "Adresse e-mail destinataire invalide." }, { status: 400 });
    }

    // Le candidat est TOUJOURS l'utilisateur authentifié (user.id), jamais un
    // id envoyé par le client : sans ça, n'importe qui pourrait déclencher
    // l'envoi d'un e-mail au nom d'un autre candidat vers l'adresse de son choix.
    const authHeader = req.headers.get("authorization") || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
    const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: `Bearer ${token}` } },
    });

    const { data: profile, error: profileErr } = await supabase
      .from("profiles")
      .select("full_name, email, cv_url, cv_name")
      .eq("id", user.id)
      .single();

    if (profileErr || !profile) {
      return NextResponse.json({ error: "Profil introuvable." }, { status: 404 });
    }

    const candidateName = profile.full_name || "Un candidat Facilite";
    const candidateEmail = profile.email || user.email;

    // --- Résolution des documents à joindre (CV, Lettre de motivation, Diplômes) ---
    const attachmentsList = [];

    // 1. Documents existants sélectionnés dans le compte du candidat
    const existingCvIds = [
      ...formData.getAll("existingCvIds"),
      ...(formData.get("existingCvId") ? [formData.get("existingCvId")] : []),
    ].filter(Boolean);

    if (existingCvIds.length > 0) {
      // Dédupliquer les IDs
      const uniqueIds = [...new Set(existingCvIds)];
      for (const docId of uniqueIds) {
        const { data: resumeRecord, error: resumeErr } = await supabase
          .from("resumes")
          .select("file_url, title")
          .eq("id", docId)
          .eq("user_id", user.id)
          .single();

        if (resumeRecord && !resumeErr) {
          const { data: fileData, error: downloadError } = await supabase.storage
            .from("resumes")
            .download(resumeRecord.file_url);

          if (fileData && !downloadError) {
            const buf = Buffer.from(await fileData.arrayBuffer());
            attachmentsList.push({
              filename: resumeRecord.title || "Document.pdf",
              content: buf,
            });
          }
        }
      }
    }

    // 2. Nouveaux fichiers téléversés
    const uploadedFiles = [
      ...(cvFile && typeof cvFile !== "string" ? [cvFile] : []),
      ...formData.getAll("newFiles"),
      ...formData.getAll("additionalFiles"),
    ].filter((f) => f && typeof f !== "string");

    for (const file of uploadedFiles) {
      const buffer = Buffer.from(await file.arrayBuffer());
      const check = validateUploadedFile(buffer, file.type, file.size);
      if (check.valid) {
        attachmentsList.push({
          filename: file.name || "Document.pdf",
          content: buffer,
        });

        // Enregistrer automatiquement dans les resumes du candidat pour réutilisation future
        try {
          const storagePath = `${user.id}/cvs/${Date.now()}_${file.name}`;
          const { error: uploadError } = await supabase.storage
            .from("resumes")
            .upload(storagePath, buffer, { contentType: file.type, duplex: "half" });

          if (!uploadError) {
            await supabase.from("resumes").insert({
              user_id: user.id,
              title: file.name,
              type: "imported",
              file_url: storagePath,
              ats_score: 95,
            });
          }
        } catch (saveErr) {
          console.warn("Avertissement enregistrement document secondaire:", saveErr?.message);
        }
      }
    }

    // Repli : si aucun document n'a pu être joint et que le profil a un cv_url
    if (attachmentsList.length === 0 && profile.cv_url) {
      const { data: fileData, error: downloadError } = await supabase.storage
        .from("resumes")
        .download(profile.cv_url);

      if (fileData && !downloadError) {
        attachmentsList.push({
          filename: profile.cv_name || "CV.pdf",
          content: Buffer.from(await fileData.arrayBuffer()),
        });
      }
    }

    if (attachmentsList.length === 0) {
      return NextResponse.json(
        { error: "Veuillez joindre au moins un document (CV ou lettre) pour postuler." },
        { status: 400 }
      );
    }

    // Contenu de l'e-mail. Ces quatre valeurs (sender, finalRecipient, finalSubject, htmlContent) ont disparu de la route lors de la
    // refonte multi-pièces jointes du 28/08/2026 : chaque envoi tombait en ReferenceError, attrapée plus bas, et répondait « Échec de l'envoi ».
    const echapperHtml = (texte) =>
      String(texte ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    const finalSubject = subject || `Candidature de ${candidateName} via Facilite`;
    const messageHtml = message
      ? `<p style="font-size: 14px; color: #374151; line-height: 1.6; white-space: pre-wrap;">${echapperHtml(message)}</p>`
      : `<p style="font-size: 14px; color: #374151; line-height: 1.6;"><strong>${echapperHtml(candidateName)}</strong> (${echapperHtml(candidateEmail)}) vous adresse sa candidature en réponse à votre annonce de recrutement.</p>`;

    const htmlContent = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e5e7eb; border-radius: 16px; padding: 24px; background-color: #ffffff;">
        <h2 style="color: #059669; font-size: 20px; font-weight: bold; margin-bottom: 16px;">
          🚀 Nouvelle Candidature via Facilite
        </h2>
        <p style="font-size: 14px; color: #374151; line-height: 1.6;">Bonjour,</p>
        ${messageHtml}
        <p style="font-size: 13px; color: #6b7280;">Vous trouverez son CV en pièce jointe à cet e-mail.</p>
        <hr style="border: 0; border-top: 1px solid #f3f4f6; margin: 24px 0;" />
        <p style="font-size: 11px; color: #9ca3af; text-align: center;">
          Candidature envoyée via la plateforme Facilité · Recrutement Simplifié.
        </p>
      </div>
    `;

    // Même logique de bac à sable Resend que /api/postuler : sans domaine vérifié (expéditeur onboarding@resend.dev), l'envoi est
    // redirigé vers l'adresse de test configurée plutôt que d'échouer.
    const isProd = process.env.NODE_ENV === "production";
    const sender = process.env.RESEND_FROM_CANDIDATE || (isProd ? "Facilite <noreply@ffacilite.com>" : "Facilite <onboarding@resend.dev>");
    const isResendOnboarding = sender.includes("onboarding@resend.dev");
    const testRecipient = isResendOnboarding ? (process.env.RESEND_TEST_RECIPIENT || process.env.RESEND_VERIFIED_EMAIL || null) : null;
    const finalRecipient = testRecipient || recipientEmail;

    const { error: resendError } = await resend.emails.send({
      from: sender,
      to: finalRecipient,
      replyTo: candidateEmail,
      subject: finalSubject,
      html: htmlContent,
      attachments: attachmentsList,
    });

    if (resendError) {
      console.error("Erreur Resend send-application:", resendError);
      const msg = resendError.message || "";
      const isRestriction = msg.includes("verify") || msg.includes("domain") || msg.includes("onboarding");
      return NextResponse.json(
        {
          error: isRestriction
            ? "En mode test, Resend restreint l'envoi aux adresses vérifiées. Configurez RESEND_TEST_RECIPIENT."
            : "Échec de l'envoi de la candidature.",
        },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true, message: "Candidature transmise avec succès !" });
  } catch (error) {
    console.error("[Send Application Route Error]", error);
    return NextResponse.json({ error: "Échec de l'envoi de la candidature." }, { status: 500 });
  }
}
