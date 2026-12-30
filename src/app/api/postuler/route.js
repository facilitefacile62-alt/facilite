import { NextResponse, after } from "next/server";
import { construireEmailRecruteur } from "@/lib/emailCandidature";
import { createClient } from "@supabase/supabase-js";
import { Resend } from "resend";
import { requireUser, checkRateLimit } from "@/lib/apiAuth";
import { validateUploadedFile } from "@/lib/validation";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "@/lib/env";
import { extractAndEmbedResume } from "@/lib/resumeEmbedding";
import { competencesReelles } from "@/lib/valeursExemple";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { lienDiscussion } from "@/lib/push/destination";
import { envoyerNotification } from "@/lib/push/envoyer";
import { uneLigne } from "@/lib/push/apercu";
import { destinataireDepuisOffre, destinataireSpontane } from "@/lib/destinataireCandidature";
import { SPONTANEOUS_COMPANIES } from "@/lib/spontaneousData";

export const runtime = "nodejs";
// Même contrainte que /api/process-resume : l'extraction d'un CV importé
// (ajoutée ici pour qu'un nouveau CV téléversé au moment de postuler
// devienne aussi exploitable par le score de similarité) peut basculer sur
// l'OCR, potentiellement lent.
// Couvre aussi le travail fait après la réponse (after) : messagerie et e-mails d'abord, analyse du CV en dernier.
export const maxDuration = 60;

const resend = new Resend(process.env.RESEND_API_KEY || "re_dummy_key");

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// --- Pièce jointe de la messagerie interne (bucket privé chat-attachments) ---
// Même convention que src/lib/chatAttachments.js (uploadChatAttachment /
// getChatAttachmentSignedUrl), réimplémentée ici côté serveur pour rester
// indépendante du client Supabase navigateur importé par ce module.
function sanitizeAttachmentName(rawName) {
  return (rawName || "fichier").replace(/[^a-zA-Z0-9._-]/g, "_");
}

function formatAttachmentSize(bytes) {
  if (bytes === null || bytes === undefined || Number.isNaN(bytes)) return "";
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
}

function classifyCvAttachment(filename) {
  const ext = (filename || "").toLowerCase().split(".").pop();
  if (ext === "pdf") return { type: "pdf", contentType: "application/pdf" };
  if (ext === "doc") return { type: "document", contentType: "application/msword" };
  if (ext === "docx") {
    return {
      type: "document",
      contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    };
  }
  return { type: "document", contentType: "application/octet-stream" };
}

/**
 * Retrouve (ou crée) la conversation entre le candidat et le recruteur —
 * équivalent server-side de findOrCreateConversation (src/lib/messages.js),
 * réimplémenté ici car cette dernière importe le client Supabase navigateur
 * (singleton "supabase" côté client) et n'est pas appelable depuis une route
 * API server-side, qui utilise son propre client authentifié par Bearer token.
 */
async function findOrCreateConversationServer(supabaseClient, userId, otherUserId) {
  const { data: existing, error: existingErr } = await supabaseClient
    .from("conversations")
    .select("id")
    .or(`and(user_1_id.eq.${userId},user_2_id.eq.${otherUserId}),and(user_1_id.eq.${otherUserId},user_2_id.eq.${userId})`)
    .limit(1)
    .maybeSingle();

  if (existingErr) {
    console.error("Erreur recherche conversation existante (candidature):", existingErr.message);
  }
  if (existing) return existing.id;

  const { data: created, error: createErr } = await supabaseClient
    .from("conversations")
    .insert({ user_1_id: userId, user_2_id: otherUserId, last_message: "", updated_at: new Date().toISOString() })
    .select("id")
    .single();

  if (createErr || !created) {
    console.error("Erreur création conversation (candidature):", createErr?.message);
    return null;
  }
  return created.id;
}

export async function POST(req) {
  try {
    // 1. Authentification & Rate Limiting
    const { user, error: authError } = await requireUser(req, { logDenials: true });
    if (authError) return authError;

    const { allowed, error: rateError } = await checkRateLimit(user.id);
    if (!allowed) return rateError;

    // 2. Parse FormData
    const formData = await req.formData();
    const jobId = formData.get("jobId");
    const jobTitle = formData.get("jobTitle");
    const customSubject = formData.get("subject") || jobTitle;
    const company = formData.get("company");
    const fullName = formData.get("fullName");
    const email = formData.get("email");
    const coverLetter = formData.get("coverLetter") || "";
    // Le champ « recruiterEmail » que d'anciennes versions du site et de l'application envoient encore est IGNORÉ : le destinataire
    // vient toujours de l'offre (ou de l'annuaire du serveur), voir src/lib/destinataireCandidature.js.
    const explicitRecruiterId = formData.get("recruiterId");

    // Récupérer la liste des fichiers uploadés et/ou des CVs existants sélectionnés
    const uploadedFiles = formData.getAll("cvFiles").filter(f => f && f.size > 0);
    if (uploadedFiles.length === 0 && formData.get("cvFile") && formData.get("cvFile").size > 0) {
      uploadedFiles.push(formData.get("cvFile"));
    }
    // « sans_ia » : envoyé par l'application des boutiques, qui ne transmet aucun CV à une IA.
    const sansIA = formData.get("sans_ia") === "1";
    const existingIds = formData.getAll("existingCvIds").filter(Boolean);
    if (existingIds.length === 0 && formData.get("existingCvId")) {
      existingIds.push(formData.get("existingCvId"));
    }

    // Validation des données requises
    if (!jobId || !jobTitle || !company || !fullName || !email) {
      return NextResponse.json(
        { error: "Veuillez remplir tous les champs obligatoires." },
        { status: 400 }
      );
    }

    // 3. Instancier le client Supabase avec le token de l'utilisateur connecté
    const authHeader = req.headers.get("authorization") || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
    const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      },
    });

    // Destinataire déterminé par le serveur. Sans adresse valide : la candidature est enregistrée et aucun e-mail ne part.
    let destinataire = null;
    if (UUID_RE.test(String(jobId))) {
      const { data: offreDestinataire } = await supabase
        .from("job_offers")
        .select("application_email, contact_email")
        .eq("id", String(jobId))
        .maybeSingle();
      destinataire = destinataireDepuisOffre(offreDestinataire);
    } else if (!explicitRecruiterId) {
      destinataire = destinataireSpontane(SPONTANEOUS_COMPANIES, jobId, company);
    }

    // Règle métier : email strictement obligatoire pour candidater — voir
    // supabase/migrations/20260912030000_candidature_email_obligatoire.sql.
    // Défense en profondeur : ApplyModal.jsx bloque déjà ce cas côté client
    // (voir son propre commentaire), mais un appel direct à cette route,
    // sans passer par le formulaire, doit être refusé ici aussi — jamais une
    // vérification uniquement côté client, contournable via un appel API
    // direct. L'intention est mémorisée ici aussi, pour que même une
    // candidature tentée hors du formulaire soit automatiquement finalisée
    // une fois l'email confirmé (finaliser_candidatures_en_attente).
    if (!user.email_confirmed_at) {
      const jobIdStr = String(jobId);
      const isUuidOffer = UUID_RE.test(jobIdStr);
      const isLegacyOffer = !isUuidOffer && !Number.isNaN(Number(jobIdStr));
      const { error: intentionError } = await supabase.from("candidature_intentions").insert({
        user_id: user.id,
        job_offer_id: isUuidOffer ? jobIdStr : null,
        job_id: isLegacyOffer ? Number(jobIdStr) : null,
        job_title: String(jobTitle),
        company: String(company),
        recruiter_email: destinataire,
      });
      if (intentionError && intentionError.code !== "23505") {
        console.warn("Intention de candidature non enregistrée (postuler):", intentionError.message);
      }
      return NextResponse.json(
        {
          error:
            "Un email confirmé est obligatoire pour postuler. Ajoutez-le dans votre profil (Sécurité du compte) : votre candidature sera envoyée automatiquement dès qu'il sera confirmé, sans rien refaire.",
          code: "email_requis",
        },
        { status: 403 }
      );
    }

    if (existingIds.length === 0 && uploadedFiles.length === 0) {
      return NextResponse.json(
        { error: "Veuillez fournir au moins un CV ou document (sélectionné ou importé)." },
        { status: 400 }
      );
    }

    // --- FILTRES D'ÉLIGIBILITÉ STRICTS ---
    // jobId sert deux flux distincts, jamais mélangés :
    //  - un entier (candidatures.job_id, colonne héritée) pour le "postuler
    //    rapide" historique vers les offres statiques de la page d'accueil ;
    //  - un UUID (job_offers.id) pour une vraie offre publiée par un
    //    recruteur (page /offres), avec contrôle d'éligibilité.
    // Les confondre est ce qui cassait la vérification précédemment :
    // interroger job_offers avec un petit entier ne renvoie jamais de ligne,
    // et écrire un UUID dans candidatures.job_id (INT) est impossible.
    // UUID_RE : celui du module (une seconde déclaration ici rendait la première lecture, plus haut, impossible — erreur 500 pour tout
    // candidat à l'e-mail non confirmé).
    const jobOfferId = UUID_RE.test(String(jobId)) ? String(jobId) : null;

    // Idempotence : une candidature déjà enregistrée pour cette offre répond tout de suite, avant tout fichier. Un renvoi (bouton retouché,
    // réponse perdue) ne crée ni CV en double ni second e-mail. La base reste le dernier verrou (trg_candidature_unique_par_offre).
    if (jobOfferId) {
      const { data: dejaLa } = await supabase.from("candidatures").select("id").eq("user_id", user.id).eq("job_offer_id", jobOfferId).limit(1);
      if (dejaLa?.length) {
        return NextResponse.json({ error: "Vous avez déjà postulé à cette offre.", code: "candidature_doublon" }, { status: 409 });
      }
    }

    let cvMatchScore = null;
    let offerRecruiterId = explicitRecruiterId || null;

    if (jobOfferId) {
      // A. Récupérer l'offre pour connaître le diplôme requis et la description
      const { data: offerData, error: offerErr } = await supabase
        .from("job_offers")
        .select("min_education_level, description, recruiter_id, requires_cover_letter")
        .eq("id", jobOfferId)
        .single();

      if (offerErr || !offerData) {
        return NextResponse.json({ error: "Offre introuvable." }, { status: 404 });
      }
      offerRecruiterId = offerData.recruiter_id;

      // Le recruteur peut exiger une lettre de motivation à la publication
      // (job_offers.requires_cover_letter) — coverLetter est sinon un champ
      // texte libre toujours optionnel. Vérifié ici, avant tout traitement
      // de fichier, pour renvoyer un message ciblé sur le document manquant.
      if (offerData.requires_cover_letter && !String(coverLetter).trim()) {
        return NextResponse.json(
          { error: "Cette offre exige une lettre de motivation. Ajoutez un message d'accompagnement avant de postuler." },
          { status: 400 }
        );
      }

      // B. Récupérer le profil du candidat pour vérifier son niveau d'études et ses compétences
      const { data: candidateProfile } = await supabase
        .from("profiles")
        .select("education_level, skills, bio")
        .eq("id", user.id)
        .single();

      const requiredEducation = offerData.min_education_level || "Aucun";
      const candidateEducation = candidateProfile?.education_level || "Aucun";

      const { isEducationEligible, calculateCvMatchScore: computeScore } = await import("@/lib/eligibility");

      // 1. Vérification du niveau d'études (Désactivée : le niveau d'études ne bloque plus les candidatures)
      // Toutes les candidatures sont acceptées sans restriction de diplôme.

      // Calcul du score indicatif d'adéquation CV (sans barrière bloquante).
      // Priorité à la similarité cosinus réelle (embeddings) sur le CV
      // effectivement joint à cette candidature quand elle est disponible —
      // repli sur l'heuristique mot-à-mot existante (moins précise, mais
      // toujours disponible) si aucun CV existant n'a été sélectionné, ou si
      // son embedding (ou celui de l'offre) manque encore.
      let similarityScore = null;
      if (existingIds.length > 0) {
        const { data: similarity, error: similarityError } = await supabase.rpc("resume_offer_similarity", {
          p_resume_id: existingIds[0],
          p_offer_id: jobOfferId,
        });
        if (!similarityError && typeof similarity === "number") {
          similarityScore = Math.round(similarity * 100);
        }
      }

      cvMatchScore =
        similarityScore !== null
          ? similarityScore
          : computeScore(competencesReelles(candidateProfile?.skills) || [], candidateProfile?.bio || "", offerData.description || "");
    }

    const allAttachments = [];
    const allCvUrls = [];
    const allCvNames = [];
    const aAnalyser = [];

    // Traitement des nouveaux fichiers importés
    for (const cvFile of uploadedFiles) {
      const buffer = Buffer.from(await cvFile.arrayBuffer());
      const check = validateUploadedFile(buffer, cvFile.type, cvFile.size);
      if (!check.valid) {
        return NextResponse.json({ error: `${cvFile.name} : ${check.error}` }, { status: check.status });
      }

      const timestamp = Date.now() + Math.floor(Math.random() * 1000);
      const storagePath = `${user.id}/cvs/${timestamp}_${cvFile.name}`;
      
      const { error: uploadError } = await supabase.storage
        .from("resumes")
        .upload(storagePath, buffer, {
          contentType: cvFile.type,
          duplex: "half",
        });

      if (uploadError) {
        console.error("Erreur upload CV:", uploadError.message);
        return NextResponse.json(
          { error: `Échec de l'importation de ${cvFile.name} dans le stockage.` },
          { status: 500 }
        );
      }

      const { data: insertedResume, error: resumeError } = await supabase
        .from("resumes")
        .insert({
          user_id: user.id,
          title: cvFile.name,
          type: "imported",
          file_url: storagePath,
          ats_score: 95,
        })
        .select("id")
        .single();

      if (resumeError) {
        console.error("Erreur création entrée resume:", resumeError.message);
      } else {
        // Analyse du CV (texte puis vecteur) : utile aux candidatures SUIVANTES seulement. Elle prend parfois plus d'une minute (CV
        // scanné), elle ne retient donc plus la réponse : elle tourne après, avec after().
        if (!sansIA) aAnalyser.push({ resumeId: insertedResume.id, buffer, filename: cvFile.name, mimeType: cvFile.type });
      }

      allCvUrls.push(storagePath);
      allCvNames.push(cvFile.name);
      allAttachments.push({ filename: cvFile.name, content: buffer });
    }

    // Traitement des CVs existants sélectionnés
    for (const id of existingIds) {
      const { data: resumeRecord, error: resumeFetchError } = await supabase
        .from("resumes")
        .select("*")
        .eq("id", id)
        .eq("user_id", user.id)
        .single();

      if (!resumeFetchError && resumeRecord && resumeRecord.file_url) {
        const { data: fileData, error: fileDownloadError } = await supabase.storage
          .from("resumes")
          .download(resumeRecord.file_url);

        if (!fileDownloadError && fileData) {
          const buffer = Buffer.from(await fileData.arrayBuffer());
          const filename = resumeRecord.title || "CV_Facilite.pdf";
          allCvUrls.push(resumeRecord.file_url);
          allCvNames.push(filename);
          allAttachments.push({ filename, content: buffer });
        }
      }
    }

    if (allAttachments.length === 0 && allCvUrls.length === 0) {
      return NextResponse.json(
        { error: "Le ou les fichiers joints n'ont pas pu être récupérés." },
        { status: 404 }
      );
    }

    const primaryCvUrl = allCvUrls[0] || "";

    // 4. Enregistrer la candidature en base dans la table public.candidatures
    // job_id (entier, flux historique) et job_offer_id (UUID, vraie offre
    // recruteur) sont mutuellement exclusifs — jamais les deux à la fois.
    const { data: candidature, error: candidatureError } = await supabase
      .from("candidatures")
      .insert({
        user_id: user.id,
        job_id: jobOfferId ? null : (explicitRecruiterId ? null : parseInt(jobId, 10)),
        job_offer_id: jobOfferId,
        // Offre de la base : le propriétaire de l'offre, jamais l'identifiant envoyé par le client.
        recruiter_id: jobOfferId ? offerRecruiterId : explicitRecruiterId || null,
        job_title: customSubject || jobTitle,
        company: company,
        full_name: fullName,
        email: email,
        recruiter_email: destinataire,
        cv_url: primaryCvUrl,
        cover_letter: coverLetter,
        cv_match_score: cvMatchScore,
        status: "pending",
      })
      .select()
      .single();

    if (candidatureError) {
      // Doublon refusé par trg_candidature_unique_par_offre
      // (20260827130000_candidature_unique_par_offre.sql) : ce n'est pas une
      // panne, c'est une règle métier. Un 500 « Impossible d'enregistrer »
      // laisserait le candidat croire à un bug et réessayer indéfiniment.
      // Recruteur sans formule payante (trg_candidature_recruteur_gratuit, migration 20261211100000) : il ne reçoit pas les candidatures
      // dans Facilité. Le candidat doit joindre le contact de l'offre ; ce n'est pas une panne.
      if (candidatureError.hint === "candidatures_hors_facilite") {
        return NextResponse.json(
          { error: "Ce recruteur ne reçoit pas les candidatures dans Facilité : contactez-le directement avec le contact indiqué sur l'offre.", code: "candidatures_hors_facilite" },
          { status: 409 }
        );
      }
      if (candidatureError.code === "23505") {
        return NextResponse.json(
          { error: "Vous avez déjà postulé à cette offre.", code: "candidature_doublon" },
          { status: 409 }
        );
      }
      console.error("Erreur enregistrement candidature:", candidatureError.message);
      return NextResponse.json(
        { error: "Impossible d'enregistrer la candidature." },
        { status: 500 }
      );
    }

    // Le score de correspondance est écrit par le serveur : un jeton d'utilisateur ne peut pas le fixer (déclencheur en base).
    if (cvMatchScore !== null) {
      const { error: scoreError } = await getSupabaseAdmin()
        .from("candidatures")
        .update({ cv_match_score: cvMatchScore })
        .eq("id", candidature.id)
        .eq("user_id", user.id);
      if (scoreError) console.error("Score de correspondance non enregistré:", scoreError.message);
    }

    // Configuration et adresses e-mail
    const isProd = process.env.NODE_ENV === "production";
    const recruiterSender = process.env.RESEND_FROM_RECRUITER || (isProd ? "Facilite Recrutement <recrutement@ffacilite.com>" : "Facilite Recrutement <onboarding@resend.dev>");
    const candidateSender = process.env.RESEND_FROM_CANDIDATE || (isProd ? "Facilite <noreply@ffacilite.com>" : "Facilite <onboarding@resend.dev>");
    
    // On est en mode onboarding si l'un des expéditeurs contient onboarding@resend.dev
    const isResendOnboarding = recruiterSender.includes("onboarding@resend.dev") || candidateSender.includes("onboarding@resend.dev");

    const testRecipient = isResendOnboarding ? (process.env.RESEND_TEST_RECIPIENT || process.env.RESEND_VERIFIED_EMAIL || null) : null;
    // Sans destinataire issu de l'offre, aucun envoi (le destinataire de test ne remplace que une vraie adresse).
    const finalRecruiterEmail = destinataire ? testRecipient || destinataire : null;
    const finalCandidateEmail = testRecipient || email;

    // La candidature est enregistrée : on répond maintenant. Le reste (messagerie, pièce jointe du fil, e-mails, analyse du CV) ne doit
    // jamais faire attendre le candidat, ni faire croire à un échec.
    // Lu avant de répondre : le candidat doit savoir si la réponse peut arriver dans l'application.
    let publieurRecoitMessages = false;
    if (offerRecruiterId) {
      const { data: recoit } = await supabase.rpc("publieur_recoit_les_candidatures", { p_publieur_id: offerRecruiterId });
      publieurRecoitMessages = recoit === true;
    }
    const apresReponse = async () => {
      // Auto-création d'une conversation et d'un message 'OFFRE' dans Supabase,
      // uniquement pour une vraie offre recruteur (le flux historique n'a pas
      // de destinataire interne connu — il repose uniquement sur l'e-mail).
      // Cas sans recruteur identifié : aucun message n'est créé (décision
      // explicite du Point 1 — pas d'auto-message ni de conversation de
      // repli vers un admin). conversationId déclaré ICI (hors du try, avant
      // toute condition) pour rester accessible au second bloc d'insertion
      // plus bas : une régression précédente le déclarait à l'intérieur du
      // bloc try, provoquant un ReferenceError silencieux (avalé par le
      // try/catch du second bloc) à chaque candidature avec recruteur identifié.
      let conversationId = null;
      // Seul un recruteur vérifié reçoit la candidature dans sa messagerie ; tout autre publieur (et l'administrateur) la reçoit
      // uniquement par e-mail : ni conversation ni message ne sont créés (décision du 23/10/2026, voir la migration
      // 20261023150000_publieur_recoit_candidatures.sql).
      try {
        if (publieurRecoitMessages) {
          conversationId = await findOrCreateConversationServer(supabase, user.id, offerRecruiterId);

          const primaryAttachment = allAttachments[0] || null;
          let chatAttachmentPath = null;
          let attachmentType = null;

          if (primaryAttachment) {
            const safeName = sanitizeAttachmentName(primaryAttachment.filename);
            chatAttachmentPath = `${user.id}/${Date.now()}_${safeName}`;
            const classification = classifyCvAttachment(primaryAttachment.filename);
            attachmentType = classification.type;

            const { error: chatUploadError } = await supabase.storage
              .from("chat-attachments")
              .upload(chatAttachmentPath, primaryAttachment.content, {
                contentType: classification.contentType,
                upsert: false,
              });

            if (chatUploadError) {
              console.error("Erreur upload CV vers chat-attachments (candidature):", chatUploadError.message);
              chatAttachmentPath = null;
              attachmentType = null;
            }
          }

          let messageContent = `💼 Candidature envoyée pour le poste : ${customSubject || jobTitle} (${company})\n📧 Destinataire : ${destinataire || "boîte de réception de l'offre sur Facilité"}\n📊 Score CV : ${cvMatchScore || 0}%`;
          if (coverLetter && coverLetter.trim()) {
            messageContent += `\n\n💬 Message du candidat :\n${coverLetter.trim()}`;
          }

          const { error: applyMsgError } = await supabase.from("messages").insert({
            sender_id: user.id,
            receiver_id: offerRecruiterId,
            conversation_id: conversationId,
            content: messageContent,
            type_discussion: "OFFRE",
            job_offer_id: jobOfferId,
            attachment_url: chatAttachmentPath,
            attachment_type: attachmentType,
            file_name: primaryAttachment?.filename || null,
            file_size: primaryAttachment ? formatAttachmentSize(primaryAttachment.content.length) : null,
            created_at: new Date().toISOString(),
          });

          if (applyMsgError) {
            console.error("Erreur création message de candidature:", applyMsgError.message);
          }
          await envoyerNotification(getSupabaseAdmin(), offerRecruiterId, "candidatureRecue", {
            titre: "Nouvelle candidature",
            corps: `${uneLigne(fullName, 60)} a postulé à ${jobTitle}`,
            lien: lienDiscussion(conversationId),
            // Même « tag » que les messages : l'application 2.0.6 garde la notification tant que le message n'est pas lu.
            tag: `message:${user.id}`,
          });

          if (conversationId) {
            await supabase
              .from("conversations")
              .update({ last_message: messageContent.slice(0, 200), updated_at: new Date().toISOString() })
              .eq("id", conversationId);
          }
        }
      } catch (msgSyncErr) {
        console.error("Erreur non-bloquante création message / conversation:", msgSyncErr?.message);
      }

      const handleResendError = (err) => {
        if (err) {
          const msg = err.message || "";
          const isRestriction = 
            msg.includes("verify") || 
            msg.includes("domain") || 
            msg.includes("restriction") || 
            msg.includes("onboarding") || 
            (err.name && err.name.includes("validation_error"));
          
          if (isRestriction) {
            return {
              name: "resend_restriction",
              message: "En mode test (onboarding@resend.dev), Resend restreint l'envoi d'e-mails aux adresses de test vérifiées de votre compte. Veuillez configurer la variable d'environnement RESEND_TEST_RECIPIENT avec votre adresse vérifiée."
            };
          }
        }
        return err;
      };

      // La candidature (étape 3 ci-dessus) est déjà enregistrée en base à ce
      // stade : un échec d'envoi d'e-mail à partir d'ici ne doit JAMAIS faire
      // échouer toute la requête. Constaté en conditions réelles (test E2E,
      // clé Resend absente en environnement de dev) : la candidature était
      // bien créée, mais l'API renvoyait quand même une erreur 500 au
      // candidat, qui voyait un message d'échec alors que sa candidature avait
      // réussi — au mieux déroutant, au pire l'incitant à recandidater en
      // double. L'envoi d'e-mail reste tenté (log de l'erreur) mais devient
      // "best effort" : la réponse reflète l'état réel (la candidature), pas
      // la disponibilité du service d'e-mail.

      // Téléphone et ville du candidat (son propre profil), pour sa signature : facultatifs, jamais bloquants.
      let telephoneCandidat = "";
      let villeCandidat = "";
      try {
        const { data: profilCandidat } = await supabase.from("profiles").select("phone, city").eq("id", user.id).maybeSingle();
        telephoneCandidat = typeof profilCandidat?.phone === "string" ? profilCandidat.phone : "";
        villeCandidat = typeof profilCandidat?.city === "string" ? profilCandidat.city : "";
      } catch {
        // Profil illisible : l'e-mail part sans téléphone ni ville.
      }

      const emailRecruteur = construireEmailRecruteur({
        telephone: telephoneCandidat,
        ville: villeCandidat,
        nomCandidat: fullName,
        emailCandidat: email,
        poste: customSubject || jobTitle,
        entreprise: company,
        message: coverLetter,
        nomsPieces: allCvNames,
        expediteur: recruiterSender,
      });

      // Aucune adresse valide : rien ne part, ni vers un employeur ni en confirmation « transmise » au candidat.
      // Chaque e-mail a son propre filet : un échec est journalisé et n'empêche ni l'autre e-mail, ni le message, ni l'analyse.
      if (finalRecruiterEmail && allAttachments.length > 0) try {
        const { error } = await resend.emails.send({
          // E-mail présenté comme un message écrit par le candidat (objet, nom, corps, signature sans mention de la plateforme ; « Répondre » écrit au candidat).
          ...emailRecruteur,
          to: finalRecruiterEmail,
          attachments: allAttachments,
        });

        if (error) {
          console.error("[Resend] Échec e-mail recruteur (candidature déjà enregistrée) :", handleResendError(error));
        }
      } catch (errEnvoi) {
        console.error("[Resend] Échec e-mail recruteur (candidature déjà enregistrée) :", errEnvoi?.message);
      }

      try {
      const { error } = !finalRecruiterEmail ? { error: null } : await resend.emails.send({
        from: candidateSender,
        to: finalCandidateEmail,
        subject: `Confirmation de votre candidature : ${customSubject || jobTitle} chez ${company}`,
        html: `
          <div style="font-family: sans-serif; line-height: 1.5; color: #333;">
            <h2 style="color: #10E688;">Bonjour ${fullName},</h2>
            <p>Nous vous confirmons que votre candidature pour le poste de <strong>${customSubject || jobTitle}</strong> chez <strong>${company}</strong> a bien été transmise avec succès (avec ${allAttachments.length} pièce(s) jointe(s)).</p>
            <p>Le recruteur étudiera votre profil avec la plus grande attention. Vous serez recontacté(e) directement par e-mail si votre candidature est retenue.</p>
            <br/>
            <p style="border-top: 1px solid #eee; padding-top: 15px; font-size: 12px; color: #777;">
              Cordialement,<br/>
              L'équipe de recrutement Facilite
            </p>
          </div>
        `,
      });

      if (error) {
        console.error("[Resend] Échec e-mail candidat (candidature déjà enregistrée) :", handleResendError(error));
      }
      } catch (errEnvoi) {
        console.error("[Resend] Échec e-mail candidat (candidature déjà enregistrée) :", errEnvoi?.message);
      }

      // 7. Enregistrement automatique de l'e-mail dans la messagerie interne Supabase (messages)
      // Décision explicite : sans recruteur identifié, aucun message n'est créé
      // (ni ici ni au point 4 ci-dessus) — l'ancien fallback sender_id :
      // offerRecruiterId || user.id envoyait un message du candidat à lui-même
      // dans ce cas, un bug que ce garde corrige.
      if (publieurRecoitMessages) {
        try {
          const emailContentText = finalRecruiterEmail
            ? `📧 [E-mail de confirmation] Candidature transmise avec succès pour le poste de ${jobTitle} chez ${company}.\n\nLe recruteur (${finalRecruiterEmail}) étudiera votre profil avec attention.`
            : `Candidature enregistrée pour le poste de ${jobTitle} chez ${company}. Elle est dans la boîte de réception de l'offre sur Facilité ; aucun e-mail n'a été envoyé.`;
          const { error: confirmMsgError } = await supabase.from("messages").insert({
            sender_id: offerRecruiterId,
            receiver_id: user.id,
            conversation_id: conversationId,
            content: emailContentText,
            type_discussion: "OFFRE",
            job_offer_id: jobOfferId || null,
            created_at: new Date().toISOString()
          });
          if (confirmMsgError) {
            console.error("Erreur d'enregistrement du message de confirmation:", confirmMsgError.message);
          }
        } catch (msgErr) {
          console.error("Erreur de synchronisation de l'e-mail dans la messagerie Supabase:", msgErr?.message);
        }
      }
    };
    after(async () => {
      try {
        await apresReponse();
      } catch (err) {
        console.error("Erreur après candidature enregistrée :", err?.message);
      }
      for (const cv of aAnalyser) {
        try {
          await extractAndEmbedResume({ supabase, token, ...cv });
        } catch (err) {
          console.error("Erreur extraction/embedding CV (postuler):", err?.message);
        }
      }
    });

    return NextResponse.json({
      success: true,
      candidature,
      envoi: finalRecruiterEmail ? "email" : "aucune_adresse",
      reponseHorsApp: Boolean(finalRecruiterEmail) && !publieurRecoitMessages,
      message: finalRecruiterEmail
        ? undefined
        : "Candidature enregistrée dans la boîte de réception de l'offre sur Facilité. Aucun e-mail n'a été envoyé : cette offre n'a pas d'adresse de candidature valide.",
    });
  } catch (error) {
    console.error("[Quick Apply API Error]", error);
    return NextResponse.json(
      { error: "Une erreur interne est survenue lors du traitement de la candidature." },
      { status: 500 }
    );
  }
}
