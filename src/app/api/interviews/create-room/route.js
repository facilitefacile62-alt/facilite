import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { requireUser, checkRateLimit } from "@/lib/apiAuth";
import { createInterviewRoom } from "@/lib/dailyco";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { conversationEntre, lienDiscussion } from "@/lib/push/destination";
import { envoyerNotification } from "@/lib/push/envoyer";
import { dateEtHeure } from "@/lib/push/apercu";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "@/lib/env";

export const runtime = "nodejs";

import { z } from "zod";

const CreateRoomSchema = z.object({
  applicationId: z.string().uuid("applicationId doit être un UUID valide."),
});

// 2h, comme demandé dans la mission — au-delà, le salon Daily.co devient
// inutilisable même si la ligne `interviews` correspondante existe toujours.
const ROOM_LIFETIME_SECONDS = 2 * 60 * 60;

export async function POST(req) {
  try {
    const { user, error: authError } = await requireUser(req);
    if (authError) return authError;

    const { allowed, error: rateError } = await checkRateLimit(user.id);
    if (!allowed) return rateError;

    const body = await req.json().catch(() => null);
    const parseResult = CreateRoomSchema.safeParse(body);
    
    if (!parseResult.success) {
      return NextResponse.json({ error: "applicationId requis et doit être valide." }, { status: 400 });
    }
    const { applicationId } = parseResult.data;

    // Autorisation par la base, avec le jeton de l'appelant : la candidature doit être dans SA boîte de réception (offre à lui,
    // approuvée). Un recruteur n'a aucun droit de lecture direct sur candidatures : lire la table ici répondait toujours 404.
    const authHeader = req.headers.get("authorization") || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
    const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: `Bearer ${token}` } },
    });

    const { data: dansMaBoite, error: erreurBoite } = await supabase.rpc("candidature_dans_ma_boite", { p_candidature: applicationId });
    if (erreurBoite || dansMaBoite !== true) {
      // 404 générique, jamais 403 : ne pas révéler si l'id existe mais appartient à un autre.
      return NextResponse.json({ error: "Candidature introuvable." }, { status: 404 });
    }

    const admin = getSupabaseAdmin();
    const { data: application, error: applicationError } = await admin
      .from("candidatures")
      .select("id, user_id, job_offer_id, full_name")
      .eq("id", applicationId)
      .single();

    if (applicationError || !application) {
      return NextResponse.json({ error: "Candidature introuvable." }, { status: 404 });
    }

    if (!application.job_offer_id) {
      return NextResponse.json(
        { error: "Cette candidature ne concerne pas une offre publiée — impossible d'y rattacher un entretien." },
        { status: 400 }
      );
    }

    const { data: jobOffer, error: jobOfferError } = await admin
      .from("job_offers")
      .select("id, recruiter_id, title, company")
      .eq("id", application.job_offer_id)
      .single();

    if (jobOfferError || !jobOffer) {
      return NextResponse.json({ error: "Offre introuvable." }, { status: 404 });
    }

    // Vérification explicite en plus de celle de la base : seul le propriétaire de l'offre.
    if (jobOffer.recruiter_id !== user.id) {
      return NextResponse.json(
        { error: "Seul le recruteur propriétaire de cette offre peut démarrer un entretien." },
        { status: 403 }
      );
    }

    const roomName = `interview-${application.id}-${Date.now()}`;
    let room;
    try {
      room = await createInterviewRoom({ name: roomName, expiresInSeconds: ROOM_LIFETIME_SECONDS });
    } catch (dailyError) {
      console.error("[Entretiens] Échec de création du salon Daily.co :", dailyError.message);
      return NextResponse.json({ error: dailyError.message }, { status: 502 });
    }

    const expiresAt = new Date(Date.now() + ROOM_LIFETIME_SECONDS * 1000).toISOString();

    // Écrit avec la clé de service, après les contrôles ci-dessus (la règle d'insertion relit candidatures, invisible au recruteur).
    const { data: interview, error: interviewError } = await admin
      .from("interviews")
      .insert({
        application_id: application.id,
        job_offer_id: jobOffer.id,
        recruiter_id: user.id,
        candidate_id: application.user_id,
        room_name: room.name,
        room_url: room.url,
        expires_at: expiresAt,
      })
      .select("id, room_name, expires_at")
      .single();

    if (interviewError) {
      console.error("[Entretiens] Échec d'enregistrement de l'entretien :", interviewError.message);
      return NextResponse.json({ error: "Échec de l'enregistrement de l'entretien." }, { status: 500 });
    }

    // Message structuré envoyé au candidat — best effort, ne doit jamais
    // faire échouer la création de l'entretien (le recruteur peut toujours
    // partager le lien lui-même si l'envoi du message échoue).
    // Sans conversation, le message n'apparaît pas dans l'application et la notification n'a nulle part où mener.
    const conversationId = await conversationEntre(admin, user.id, application.user_id, { creer: true });
    const annonce = `🎥 Entretien vidéo programmé pour le poste « ${jobOffer.title} ». Cliquez pour rejoindre.`;
    const { error: messageError } = await supabase.from("messages").insert({
      conversation_id: conversationId,
      sender_id: user.id,
      receiver_id: application.user_id,
      content: annonce,
      is_read: false,
      type_discussion: "OFFRE",
      job_offer_id: jobOffer.id,
      attachment_url: interview.id,
      attachment_type: "video-interview",
      file_name: jobOffer.title,
      file_size: null,
    });

    if (messageError) {
      console.error("[Entretiens] Échec de l'envoi du message au candidat :", messageError.message);
    } else if (conversationId) {
      // La liste « Messages » de l'application cache les conversations sans aperçu : on le renseigne pour que le candidat la retrouve.
      await admin.from("conversations").update({ last_message: annonce.slice(0, 200), updated_at: new Date().toISOString() }).eq("id", conversationId);
    }

    // Fait avancer le suivi de candidature en cohérence avec l'action réelle
    // du recruteur — best effort, ne doit jamais faire échouer la création
    // de l'entretien déjà confirmée. N'écrase jamais un statut final
    // (accepted/rejected) : un entretien démarré après une décision ne doit
    // pas revenir en arrière dans le suivi du candidat.
    const { error: statusError } = await admin
      .from("candidatures")
      .update({ status: "interview_scheduled" })
      .eq("id", application.id)
      .eq("user_id", application.user_id)
      .in("status", ["pending", "viewed", "reviewed", "interview_scheduled"]);

    if (statusError) {
      console.error("[Entretiens] Échec de mise à jour du statut de candidature :", statusError.message);
    }

    // L'entretien s'ouvre maintenant (pas de rendez-vous futur) : la date est celle du lancement.
    await envoyerNotification(admin, application.user_id, "entretien", {
      titre: "Entretien programmé",
      corps: [jobOffer.company, jobOffer.title, dateEtHeure(new Date())].filter(Boolean).join(" · "),
      lien: lienDiscussion(conversationId),
      tag: `message:${user.id}`,
    });

    return NextResponse.json({
      interviewId: interview.id,
      roomName: interview.room_name,
      expiresAt: interview.expires_at,
    });
  } catch (err) {
    console.error("[Entretiens] Erreur interne create-room :", err);
    return NextResponse.json({ error: "Erreur interne du serveur." }, { status: 500 });
  }
}
