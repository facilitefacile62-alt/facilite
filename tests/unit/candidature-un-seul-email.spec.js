const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Décision du 11/12/2026 : une candidature n'envoie plus qu'UN SEUL e-mail (au recruteur, avec le CV, via Resend). L'e-mail de confirmation au
 * candidat est supprimé pour économiser le quota gratuit de Resend (100 e-mails par jour). À la place : un message à l'écran « Votre candidature a bien
 * été envoyée », une notification dans Facilité (site et application) et la candidature visible dans « Mes candidatures ».
 */
const racine = path.join(__dirname, "../..");
const lire = (p) => fs.readFileSync(path.join(racine, p), "utf8").replace(/\r\n/g, "\n");

test("la route /api/postuler n'envoie qu'UN SEUL e-mail (le recruteur), via envoyerEmailAvecReprise (une reprise immédiate au plus, sur le même message)", () => {
  const r = lire("src/app/api/postuler/route.js");
  // L'envoi passe par src/lib/envoiCandidature.js (suivi et reprise) : la route n'appelle plus resend.emails.send directement.
  expect((r.match(/envoyerEmailAvecReprise\(resend,/g) || []).length).toBe(1);
  expect((r.match(/resend\.emails\.send\(/g) || []).length).toBe(0);
  expect(r).toContain("to: finalRecruiterEmail,");
  expect(r).toContain("attachments: allAttachments,");
  expect(r).not.toContain("candidateSender");
  expect(r).not.toContain("finalCandidateEmail");
  expect(r).not.toContain("Confirmation de votre candidature");
});

test("la route ne fabrique plus de faux message « [E-mail de confirmation] » au nom du recruteur", () => {
  const r = lire("src/app/api/postuler/route.js");
  expect(r).not.toContain("[E-mail de confirmation]");
  // Ce faux message déclenchait la notification « Le recruteur vous a répondu » (notify_candidate_recruiter_reply) juste après la candidature.
  expect(r).not.toContain("emailContentText");
});

test("les deux écrans de succès ne promettent plus d'e-mail : Mes candidatures + notification", () => {
  const site = lire("src/components/ApplyModal.jsx");
  const app = lire("mobile/src/components/CandidatureRapide.tsx");
  for (const t of [site, app]) {
    expect(t).not.toContain("e-mail de confirmation");
    expect(t).toContain("a bien été envoyée");
    expect(t).toContain("Mes candidatures");
    expect(t).toContain("notification");
  }
  expect(site).toContain('href="/candidat/candidatures"');
});

test("l'aide ne dit plus que le candidat reçoit un e-mail de confirmation", () => {
  const c = lire("src/lib/conseils.js");
  expect(c).not.toContain("vous recevez un e-mail de confirmation");
  expect(c).toContain("aucun e-mail de confirmation ne vous est envoyé");
});

test("la migration crée le type 'candidature_envoyee' et le déclencheur de notification du candidat", () => {
  const m = lire("supabase/migrations/20261211120000_notification_candidature_envoyee.sql");
  expect(m).toContain("'candidature_envoyee'");
  expect(m).toMatch(/CREATE OR REPLACE FUNCTION public\.notify_candidate_candidature_sent\(\)[\s\S]*SECURITY DEFINER[\s\S]*SET search_path = ''/);
  expect(m).toMatch(/AFTER INSERT ON public\.candidatures/);
  expect(m).toContain("'/candidat/candidatures'");
  // Toutes les valeurs déjà autorisées doivent rester dans la contrainte (sinon des lignes existantes seraient refusées).
  for (const t of ["jobs", "posts", "mentions", "candidature", "reponse", "badge", "message", "system", "document_access", "document_delivery",
    "support_escalade", "marketplace_signalement", "marketplace_commande", "livreur_statut", "chauffeur_statut", "voyage", "anniversaire"]) {
    expect(m).toContain(`'${t}'`);
  }
});

test("le site et l'application savent afficher le nouveau type de notification", () => {
  const h = lire("src/components/Header.jsx");
  expect(h).toContain('"candidature_envoyee"');
  expect(h).toContain('"Candidature envoyée"');
  expect(h).toContain("fa-paper-plane");
  const n = lire("mobile/src/lib/notifications.ts");
  expect(n).toContain("| 'candidature_envoyee'");
  expect(n).toContain("candidature_envoyee: '#10B981'");
});

test("l'autre route d'envoi (send-application, Extracteur) n'envoie déjà qu'un seul e-mail, au recruteur", () => {
  const r = lire("src/app/api/send-application/route.js");
  expect((r.match(/resend\.emails\.send\(/g) || []).length).toBe(1);
});
