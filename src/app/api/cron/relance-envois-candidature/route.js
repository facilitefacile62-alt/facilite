import { NextResponse } from "next/server";
import { Resend } from "resend";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { bearerValide } from "@/lib/cronAuth";
import { construireEmailRecruteur } from "@/lib/emailCandidature";
import { MAX_TENTATIVES, cheminPieceAutorise, envoyerEmailAvecReprise, etatApresEchec } from "@/lib/envoiCandidature";

export const runtime = "nodejs";
// Un e-mail avec pièces jointes par ligne (réseau Resend + téléchargement du CV) : la limite par défaut (10 s) ne suffirait pas.
export const maxDuration = 60;

// Au plus ce nombre de candidatures par passage : le quota gratuit de Resend est de 100 e-mails par jour, et une reprise ne doit pas le vider.
const LOT_MAX = 15;
// Un nouvel essai n'est jamais lancé avant ce délai (une autre exécution ou la requête d'origine peut encore être en cours).
const VERROU_MS = 30 * 60 * 1000;

const resend = new Resend(process.env.RESEND_API_KEY || "re_dummy_key");

/**
 * Reprise des e-mails de candidature que Resend n'a pas pu envoyer (décision du 11/12/2026, voir src/lib/envoiCandidature.js) — Vercel Cron, voir vercel.json.
 *
 * Reprend les candidatures dont candidatures.envoi_recruteur vaut « a_reessayer », ou « en_attente » depuis plus de 20 minutes (fonction interrompue), dont l'heure de
 * reprise est passée. Chaque ligne est « verrouillée » avant l'envoi (heure de reprise repoussée de 30 minutes, condition sur le nombre d'essais), donc deux passages
 * simultanés n'envoient jamais deux fois. Après MAX_TENTATIVES essais, ou dès une erreur définitive, la ligne passe à « echec_definitif » : un déclencheur de base prévient
 * alors le candidat et les administrateurs (notifications), et un e-mail d'alerte part à l'administrateur.
 *
 * Plan Vercel Hobby : un seul passage par jour (le quota gratuit de Resend se renouvelle chaque jour, le passage du matin tombe donc au bon moment). Sur le plan Pro,
 * il suffira de rapprocher les passages dans vercel.json.
 *
 * Protégée par CRON_SECRET (Bearer, comparaison en temps constant). Les lignes lues viennent de la base (colonnes écrites par le seul serveur, voir le déclencheur
 * garder_envoi_recruteur) et les pièces jointes ne sont lues QUE dans le dossier du candidat (user_id / ...).
 */
export async function GET(req) {
  const secrets = [process.env.CRON_SECRET];
  if (!secrets.some(Boolean)) {
    console.error("[Cron Relance envois] CRON_SECRET manquant côté serveur.");
    return NextResponse.json({ error: "Cron non configuré." }, { status: 503 });
  }
  if (!bearerValide(req.headers.get("authorization"), secrets)) {
    return NextResponse.json({ error: "Non autorisé." }, { status: 401 });
  }

  let admin;
  try {
    admin = getSupabaseAdmin();
  } catch (configError) {
    console.error("[Cron Relance envois] Configuration manquante :", configError.message);
    return NextResponse.json({ error: configError.message }, { status: 502 });
  }

  const maintenant = new Date();
  const { data: lignes, error } = await admin
    .from("candidatures")
    .select("id, user_id, full_name, email, job_title, company, cover_letter, recruiter_email, envoi_recruteur, envoi_tentatives, envoi_pieces")
    .in("envoi_recruteur", ["a_reessayer", "en_attente"])
    .lte("envoi_prochaine_tentative", maintenant.toISOString())
    .order("envoi_prochaine_tentative", { ascending: true })
    .limit(LOT_MAX);

  if (error) {
    console.error("[Cron Relance envois] Lecture impossible :", error.message);
    return NextResponse.json({ error: "Lecture impossible." }, { status: 502 });
  }

  const bilan = { examinees: (lignes || []).length, envoyees: 0, a_reessayer: 0, echecs_definitifs: 0, ignorees: 0 };

  for (const ligne of lignes || []) {
    const resultat = await reprendreUneCandidature(admin, ligne);
    bilan[resultat] += 1;
  }

  return NextResponse.json(bilan);
}

function configEnvoiRecruteur() {
  const isProd = process.env.NODE_ENV === "production";
  const recruiterSender = process.env.RESEND_FROM_RECRUITER || (isProd ? "Facilite Recrutement <recrutement@ffacilite.com>" : "Facilite Recrutement <onboarding@resend.dev>");
  const isOnboarding = recruiterSender.includes("onboarding@resend.dev");
  const testRecipient = isOnboarding ? process.env.RESEND_TEST_RECIPIENT || process.env.RESEND_VERIFIED_EMAIL || null : null;
  return { recruiterSender, testRecipient };
}

async function reprendreUneCandidature(admin, ligne) {
  // Verrou : l'écriture ne réussit que si le nombre d'essais n'a pas bougé depuis la lecture.
  const { data: verrou, error: verrouError } = await admin
    .from("candidatures")
    .update({ envoi_prochaine_tentative: new Date(Date.now() + VERROU_MS).toISOString() })
    .eq("id", ligne.id)
    .eq("user_id", ligne.user_id)
    .eq("envoi_tentatives", ligne.envoi_tentatives)
    .in("envoi_recruteur", ["a_reessayer", "en_attente"])
    .select("id");
  if (verrouError || !verrou || verrou.length === 0) return "ignorees";

  const tentativesFaites = (ligne.envoi_tentatives || 0) + 1;
  const terminer = async (champs) => {
    const { error: majError } = await admin.from("candidatures").update(champs).eq("id", ligne.id).eq("user_id", ligne.user_id);
    if (majError) console.error("[Cron Relance envois] Mise à jour impossible :", ligne.id, majError.message);
  };
  const echecDefinitif = async (code) => {
    await terminer({ envoi_recruteur: "echec_definitif", envoi_tentatives: tentativesFaites, envoi_derniere_erreur: code, envoi_prochaine_tentative: null });
    await alerterAdministrateur(ligne, code, tentativesFaites);
    return "echecs_definitifs";
  };

  const { recruiterSender, testRecipient } = configEnvoiRecruteur();
  const destinataire = testRecipient || ligne.recruiter_email;
  if (!destinataire) return echecDefinitif("adresse_recruteur_absente");

  // Pièces : uniquement dans le dossier du candidat, jamais un chemin pris tel quel.
  const pieces = Array.isArray(ligne.envoi_pieces) ? ligne.envoi_pieces : [];
  const attachments = [];
  const nomsPieces = [];
  for (const piece of pieces) {
    if (!cheminPieceAutorise(piece?.chemin, ligne.user_id)) continue;
    const { data: fichier, error: telechargementError } = await admin.storage.from("resumes").download(piece.chemin);
    if (telechargementError || !fichier) continue;
    const nom = piece.nom || String(piece.chemin).split("/").pop() || "CV.pdf";
    attachments.push({ filename: nom, content: Buffer.from(await fichier.arrayBuffer()) });
    nomsPieces.push(nom);
  }
  if (attachments.length === 0) return echecDefinitif("pieces_introuvables");

  let telephone = "";
  let ville = "";
  try {
    const { data: profil } = await admin.from("profiles").select("phone, city").eq("id", ligne.user_id).maybeSingle();
    telephone = typeof profil?.phone === "string" ? profil.phone : "";
    ville = typeof profil?.city === "string" ? profil.city : "";
  } catch {
    // Profil illisible : l'e-mail part sans téléphone ni ville.
  }

  const email = construireEmailRecruteur({
    telephone,
    ville,
    nomCandidat: ligne.full_name,
    emailCandidat: ligne.email,
    poste: ligne.job_title,
    entreprise: ligne.company,
    message: ligne.cover_letter || "",
    nomsPieces,
    expediteur: recruiterSender,
  });

  const envoi = await envoyerEmailAvecReprise(resend, { ...email, to: destinataire, attachments });
  if (envoi.ok) {
    await terminer({ envoi_recruteur: "envoye", envoi_tentatives: tentativesFaites, envoi_derniere_erreur: null, envoi_prochaine_tentative: null });
    return "envoyees";
  }

  const etat = etatApresEchec({ tentativesFaites, erreur: envoi.erreur });
  if (etat.statut === "echec_definitif") return echecDefinitif(etat.code);
  await terminer({ envoi_recruteur: "a_reessayer", envoi_tentatives: tentativesFaites, envoi_derniere_erreur: etat.code, envoi_prochaine_tentative: etat.prochaine });
  return "a_reessayer";
}

/** E-mail d'alerte à l'administrateur (en plus de sa notification dans Facilité) : au plus un par échec définitif, jamais bloquant. */
async function alerterAdministrateur(ligne, code, tentatives) {
  try {
    const cle = process.env.RESEND_API_KEY;
    if (!cle || cle === "re_dummy_key") return;
    const isProd = process.env.NODE_ENV === "production";
    const sender = process.env.RESEND_FROM_ALERTS || (isProd ? "Facilite Alertes <alertes@ffacilite.com>" : "Facilite <onboarding@resend.dev>");
    const isOnboarding = sender.includes("onboarding@resend.dev");
    const adminEmail = process.env.ADMIN_ALERT_EMAIL || "facilitefacile62@gmail.com";
    const recipient = isOnboarding ? process.env.RESEND_TEST_RECIPIENT || process.env.RESEND_VERIFIED_EMAIL || adminEmail : adminEmail;
    await resend.emails.send({
      from: sender,
      to: recipient,
      subject: `[Facilite] Candidature non transmise au recruteur (${code})`,
      text: `Une candidature n'a pas pu être envoyée au recruteur après ${tentatives} essai(s) (limite : ${MAX_TENTATIVES}).\n\nCandidature : ${ligne.id}\nOffre : ${ligne.job_title} — ${ligne.company}\nCause : ${code}\n\nElle reste enregistrée dans « Mes candidatures » du candidat, qui a été prévenu dans Facilité. Une notification vous attend aussi dans Facilité.`,
    });
  } catch (err) {
    console.error("[Cron Relance envois] Alerte e-mail impossible :", err?.message);
  }
}
