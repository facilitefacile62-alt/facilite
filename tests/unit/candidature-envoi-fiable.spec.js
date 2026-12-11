const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Bug « emailDelivered:false » (décision du 11/12/2026) : si l'e-mail au recruteur échoue, le candidat ne voit JAMAIS « succès ». La candidature reste enregistrée,
 * l'envoi est retenté automatiquement, le candidat voit un message honnête, l'administrateur est prévenu si l'envoi échoue définitivement.
 */
const racine = path.join(__dirname, "../..");
const lire = (p) => fs.readFileSync(path.join(racine, p), "utf8").replace(/\r\n/g, "\n");
const lib = () => import("../../src/lib/envoiCandidature.js");

test.describe("classerErreurEnvoi / etatApresEchec", () => {
  test("quota, limite de débit, panne : passagers ; adresse ou pièce refusée : définitif", async () => {
    const { classerErreurEnvoi } = await lib();
    expect(classerErreurEnvoi({ name: "daily_quota_exceeded" })).toMatchObject({ definitive: false, quota: true, code: "quota" });
    expect(classerErreurEnvoi({ name: "monthly_quota_exceeded" })).toMatchObject({ definitive: false, quota: true });
    expect(classerErreurEnvoi({ name: "rate_limit_exceeded", statusCode: 429 })).toMatchObject({ definitive: false, quota: false, code: "limite_de_debit" });
    expect(classerErreurEnvoi({ statusCode: 429 }).definitive).toBe(false);
    expect(classerErreurEnvoi({ name: "application_error", statusCode: 500 })).toMatchObject({ definitive: false, code: "service_indisponible" });
    expect(classerErreurEnvoi({ name: "exception_reseau" }).definitive).toBe(false);
    expect(classerErreurEnvoi({ name: "invalid_api_key", statusCode: 401 })).toMatchObject({ definitive: false, code: "configuration_envoi" });
    expect(classerErreurEnvoi({ name: "validation_error", statusCode: 422 })).toMatchObject({ definitive: true, code: "adresse_ou_piece_refusee" });
    expect(classerErreurEnvoi({ name: "invalid_to_address" }).definitive).toBe(true);
    // L'étiquette n'est jamais le texte brut du fournisseur (elle est lisible par le candidat).
    expect(classerErreurEnvoi({ name: "validation_error", message: "secret interne" }).code).not.toContain("secret");
  });

  test("après un échec passager : à réessayer ; après un échec définitif ou MAX_TENTATIVES : echec_definitif", async () => {
    const { etatApresEchec, MAX_TENTATIVES } = await lib();
    const passager = { name: "application_error", statusCode: 500 };
    expect(etatApresEchec({ tentativesFaites: 1, erreur: passager })).toMatchObject({ statut: "a_reessayer" });
    expect(typeof etatApresEchec({ tentativesFaites: 1, erreur: passager }).prochaine).toBe("string");
    expect(etatApresEchec({ tentativesFaites: MAX_TENTATIVES - 1, erreur: passager }).statut).toBe("a_reessayer");
    expect(etatApresEchec({ tentativesFaites: MAX_TENTATIVES, erreur: passager })).toMatchObject({ statut: "echec_definitif", prochaine: null });
    expect(etatApresEchec({ tentativesFaites: 1, erreur: { name: "validation_error", statusCode: 422 } }).statut).toBe("echec_definitif");
    expect(MAX_TENTATIVES).toBe(4);
  });

  test("ce que voit le candidat : envoye, en_cours ou echec — jamais « envoye » tant que l'e-mail n'est pas parti", async () => {
    const { envoiPourCandidat } = await lib();
    expect(envoiPourCandidat("envoye")).toBe("envoye");
    expect(envoiPourCandidat("a_reessayer")).toBe("en_cours");
    expect(envoiPourCandidat("en_attente")).toBe("en_cours");
    expect(envoiPourCandidat("echec_definitif")).toBe("echec");
    expect(envoiPourCandidat(undefined)).toBe("en_cours");
  });

  test("délais de reprise croissants", async () => {
    const { delaiAvantReprise } = await lib();
    expect(delaiAvantReprise(1)).toBeLessThan(delaiAvantReprise(2));
    expect(delaiAvantReprise(2)).toBeLessThan(delaiAvantReprise(3));
    expect(delaiAvantReprise(9)).toBe(delaiAvantReprise(3));
  });
});

test.describe("envoyerEmailAvecReprise", () => {
  const sansPause = { pause: async () => {} };
  const faux = (reponses) => {
    let n = 0;
    return { appels: () => n, emails: { send: async () => { const r = reponses[Math.min(n, reponses.length - 1)]; n += 1; if (r instanceof Error) throw r; return r; } } };
  };

  test("succès au premier essai : un seul appel", async () => {
    const { envoyerEmailAvecReprise } = await lib();
    const resend = faux([{ error: null }]);
    expect(await envoyerEmailAvecReprise(resend, {}, sansPause)).toEqual({ ok: true });
    expect(resend.appels()).toBe(1);
  });

  test("échec passager puis succès : une seule reprise immédiate", async () => {
    const { envoyerEmailAvecReprise } = await lib();
    const resend = faux([{ error: { name: "application_error", statusCode: 500 } }, { error: null }]);
    expect((await envoyerEmailAvecReprise(resend, {}, sansPause)).ok).toBe(true);
    expect(resend.appels()).toBe(2);
  });

  test("quota atteint ou erreur définitive : AUCUNE reprise immédiate", async () => {
    const { envoyerEmailAvecReprise } = await lib();
    for (const erreur of [{ name: "daily_quota_exceeded", statusCode: 429 }, { name: "validation_error", statusCode: 422 }]) {
      const resend = faux([{ error: erreur }]);
      const r = await envoyerEmailAvecReprise(resend, {}, sansPause);
      expect(r.ok).toBe(false);
      expect(r.erreur).toEqual(erreur);
      expect(resend.appels()).toBe(1);
    }
  });

  test("une exception réseau ne fait jamais planter l'envoi : { ok:false }", async () => {
    const { envoyerEmailAvecReprise } = await lib();
    const resend = faux([new Error("ECONNRESET")]);
    const r = await envoyerEmailAvecReprise(resend, {}, sansPause);
    expect(r.ok).toBe(false);
    expect(r.erreur.name).toBe("exception_reseau");
    expect(resend.appels()).toBe(2);
  });
});

test("cheminPieceAutorise : seulement dans le dossier du candidat, jamais ../", async () => {
  const { cheminPieceAutorise } = await lib();
  const u = "11111111-1111-1111-1111-111111111111";
  expect(cheminPieceAutorise(`${u}/cvs/1_cv.pdf`, u)).toBe(true);
  expect(cheminPieceAutorise(`22222222-2222-2222-2222-222222222222/cvs/1_cv.pdf`, u)).toBe(false);
  expect(cheminPieceAutorise(`${u}/../autre/cv.pdf`, u)).toBe(false);
  expect(cheminPieceAutorise(`${u}`, u)).toBe(false);
  expect(cheminPieceAutorise(null, u)).toBe(false);
  expect(cheminPieceAutorise(`${u}/x.pdf`, "")).toBe(false);
});

test("la route /api/postuler dit la vérité : envoi suivi, 'envoi' dans la réponse, jamais « succès » si l'e-mail n'est pas parti", () => {
  const r = lire("src/app/api/postuler/route.js");
  expect(r).toContain("envoyerEmailAvecReprise(resend,");
  expect(r).toContain("etatApresEchec(");
  expect(r).toContain("return NextResponse.json({ success: true, candidature, emailDelivered, envoi });");
  expect(r).toContain('const emailDelivered = envoi === "envoye";');
  expect(r).not.toContain("let emailDelivered = true;");
  // Suivi écrit par le serveur seulement, filtré par la candidature ET son propriétaire.
  expect(r).toContain('.eq("id", candidature.id).eq("user_id", user.id)');
  // Sans suivi (rien ne réessaiera), on ne promet pas « en cours ».
  expect(r).toContain('envoi = suiviActif && note ? envoiPourCandidat(etat.statut) : "echec";');
});

test("les trois écrans qui postuler via /api/postuler lisent `envoi` (site, Extracteur, application)", () => {
  const site = lire("src/components/ApplyModal.jsx");
  expect(site).toContain("result.envoi");
  expect(site).toContain("Candidature enregistrée");
  expect(site).toContain("envoi au recruteur");
  const ext = lire("src/app/candidat/extracteur/page.js");
  expect(ext).toContain("data.envoi");
  expect(ext).toContain("Candidature enregistrée");
  const lib_ = lire("mobile/src/lib/candidature.ts");
  expect(lib_).toContain("resultat.envoi");
  expect(lib_).toContain("StatutEnvoiCandidature");
  const app = lire("mobile/src/components/CandidatureRapide.tsx");
  expect(app).toContain("statutEnvoi === 'envoye'");
  expect(app).toContain("Candidature enregistrée");
});

test("la tâche planifiée : CRON_SECRET, bearerValide, lot borné, verrou, pièces limitées au dossier du candidat, alerte à l'administrateur", () => {
  const c = lire("src/app/api/cron/relance-envois-candidature/route.js");
  expect(c).toContain("CRON_SECRET");
  expect(c).toContain("bearerValide(");
  expect(c).toContain("const LOT_MAX = 15;");
  expect(c).toContain('.eq("envoi_tentatives", ligne.envoi_tentatives)');
  expect(c).toContain("cheminPieceAutorise(piece?.chemin, ligne.user_id)");
  expect(c).toContain('"echec_definitif"');
  expect(c).toContain("alerterAdministrateur(");
  expect(c).toContain("ADMIN_ALERT_EMAIL");
  const v = JSON.parse(lire("vercel.json"));
  expect(v.crons.some((x) => x.path === "/api/cron/relance-envois-candidature")).toBe(true);
  // Plan Hobby : au plus un passage par jour (une expression plus fréquente ferait échouer le déploiement).
  const passage = v.crons.find((x) => x.path === "/api/cron/relance-envois-candidature");
  expect(passage.schedule).toMatch(/^\d+ \d+ \* \* \*$/);
});

test("la migration : colonnes de suivi, état 'non_suivi' par défaut, garde-fou serveur seulement, notifications d'envoi et d'échec", () => {
  const m = lire("supabase/migrations/20261211130000_candidature_envoi_recruteur.sql");
  expect(m).toContain("envoi_recruteur text NOT NULL DEFAULT 'non_suivi'");
  expect(m).toContain("'non_suivi', 'en_attente', 'envoye', 'a_reessayer', 'echec_definitif'");
  expect(m).toMatch(/CREATE TRIGGER trg_garder_envoi_recruteur\s+BEFORE INSERT OR UPDATE ON public\.candidatures/);
  expect(m).toContain("auth.role() IS DISTINCT FROM 'service_role'");
  // Un candidat ne peut pas se mettre lui-même « en_attente » (il ferait envoyer un e-mail vers l'adresse de son choix).
  expect(m).toContain("NEW.envoi_recruteur := 'non_suivi';");
  expect(m).toContain("NEW.envoi_recruteur := OLD.envoi_recruteur;");
  expect(m).toContain("AFTER UPDATE OF envoi_recruteur ON public.candidatures");
  expect(m).toContain("'candidature_envoyee'");
  expect(m).toContain("'candidature_echec'");
  expect(m).toContain("FROM public.user_roles ur");
  expect(m).toMatch(/notify_candidate_candidature_sent\(\)[\s\S]*SECURITY DEFINER[\s\S]*SET search_path = ''/);
  // Les types déjà autorisés restent autorisés.
  for (const t of ["jobs", "posts", "mentions", "candidature", "reponse", "badge", "message", "system", "document_access", "document_delivery",
    "support_escalade", "marketplace_signalement", "marketplace_commande", "livreur_statut", "chauffeur_statut", "voyage", "anniversaire"]) {
    expect(m).toContain(`'${t}'`);
  }
});

test("le site et l'application savent afficher le type 'candidature_echec'", () => {
  expect(lire("src/components/Header.jsx")).toContain('"candidature_echec"');
  expect(lire("mobile/src/lib/notifications.ts")).toContain("| 'candidature_echec'");
});
