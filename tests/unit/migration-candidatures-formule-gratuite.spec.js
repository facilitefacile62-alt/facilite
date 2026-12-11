const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Migration 20261211100000 (formule Gratuit : plus de NOUVELLES candidatures dans Facilité) — contrôles statiques du fichier SQL et du code qui l'accompagne.
 * Rien n'est exécuté en base ici : la migration est appliquée seulement sur « go » de l'utilisateur, après les 13 invariants.
 */
const racine = path.join(__dirname, "../..");
const lire = (p) => fs.readFileSync(path.join(racine, p), "utf8").replace(/\r\n/g, "\n");
const SQL = lire("supabase/migrations/20261211100000_candidatures_formule_gratuite.sql");
const sansCommentaires = (s) => s.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
const CODE_SQL = sansCommentaires(SQL);

test("toute fonction de la migration est SECURITY DEFINER à search_path vide, et fermée au navigateur (sauf finaliser_candidatures_en_attente, déjà appelable par le candidat)", () => {
  const fonctions = [...CODE_SQL.matchAll(/CREATE OR REPLACE FUNCTION public\.(\w+)\(/g)].map((m) => m[1]);
  expect(fonctions.sort()).toEqual(
    [
      "finaliser_candidatures_en_attente",
      "poser_candidatures_dans_facilite",
      "recruteur_en_formule_gratuite",
      "refuser_candidature_recruteur_gratuit",
      "resynchroniser_candidatures_dans_facilite",
    ].sort()
  );
  for (const nom of fonctions) {
    const debut = CODE_SQL.indexOf(`CREATE OR REPLACE FUNCTION public.${nom}(`);
    const entete = CODE_SQL.slice(debut, debut + 700);
    expect(entete, nom).toContain("SECURITY DEFINER");
    expect(entete, nom).toContain("SET search_path = ''");
    if (nom !== "finaliser_candidatures_en_attente") {
      expect(CODE_SQL, nom).toMatch(new RegExp(`REVOKE ALL ON FUNCTION public\\.${nom}\\([^)]*\\) FROM PUBLIC, anon, authenticated;`));
    }
  }
  // aucun droit accordé à un client sur les nouvelles fonctions
  expect(CODE_SQL).not.toMatch(/GRANT EXECUTE ON FUNCTION public\.(recruteur_en_formule_gratuite|poser_candidatures|resynchroniser_candidatures|refuser_candidature)/);
});

test("le drapeau est lu mais jamais écrit par un client : colonne NOT NULL défaut true, aucun GRANT INSERT/UPDATE de colonne", () => {
  expect(CODE_SQL).toContain("ADD COLUMN IF NOT EXISTS candidatures_dans_facilite boolean NOT NULL DEFAULT true");
  expect(CODE_SQL).not.toMatch(/GRANT\s+(INSERT|UPDATE|ALL)/i);
  expect(CODE_SQL).toContain("BEFORE INSERT OR UPDATE OF recruiter_id ON public.job_offers");
  expect(CODE_SQL).toContain("NEW.candidatures_dans_facilite := NOT COALESCE(public.recruteur_en_formule_gratuite(NEW.recruiter_id), false)");
});

test("recruteur gratuit = badge verified_recruiter, pas administrateur, aucune formule ACTIVE ; les autres publieurs ne sont pas touchés", () => {
  const debut = CODE_SQL.indexOf("CREATE OR REPLACE FUNCTION public.recruteur_en_formule_gratuite");
  const corps = CODE_SQL.slice(debut, CODE_SQL.indexOf("$$;", debut + 50));
  expect(corps).toContain("p.badges ? 'verified_recruiter'");
  expect(corps).toContain("r.role = 'admin' AND r.status = 'active'");
  expect(corps).toContain("rp.active");
  expect(corps).toContain("p_user_id IS NOT NULL");
});

test("la garde refuse l'INSERT vers un recruteur gratuit (offre ou candidature spontanée), avec un HINT lisible par /api/postuler, avant le contrôle des doublons", () => {
  expect(CODE_SQL).toContain("BEFORE INSERT ON public.candidatures");
  expect(CODE_SQL).toContain("HINT = 'candidatures_hors_facilite'");
  expect(CODE_SQL).toContain("v_recruteur := NEW.recruiter_id");
  expect(CODE_SQL).toContain("SELECT jo.recruiter_id INTO v_recruteur FROM public.job_offers jo WHERE jo.id = NEW.job_offer_id");
  // ordre alphabétique des déclencheurs BEFORE : « trg_candidature_r… » passe avant « trg_candidature_u… »
  expect("trg_candidature_recruteur_gratuit" < "trg_candidature_unique_par_offre").toBe(true);
});

test("les candidatures DÉJÀ reçues restent visibles : get_recruiter_candidatures n'est pas touchée, aucune suppression ni masquage de données", () => {
  expect(CODE_SQL).not.toContain("get_recruiter_candidatures");
  expect(CODE_SQL).not.toMatch(/\bDELETE\s+FROM\b/i);
  expect(CODE_SQL).not.toMatch(/\bDROP\s+(TABLE|COLUMN)\b/i);
  expect(CODE_SQL).not.toMatch(/UPDATE\s+public\.candidatures\b/i);
});

test("la finalisation des candidatures en attente applique la même règle sans erreur (sinon une seule intention bloquerait toutes les autres)", () => {
  const debut = CODE_SQL.indexOf("CREATE OR REPLACE FUNCTION public.finaliser_candidatures_en_attente()");
  const corps = CODE_SQL.slice(debut, CODE_SQL.indexOf("\n$$;", debut));
  const verif = corps.indexOf("public.recruteur_en_formule_gratuite(");
  const insertion = corps.indexOf("INSERT INTO public.candidatures");
  expect(verif).toBeGreaterThan(-1);
  expect(verif).toBeLessThan(insertion); // la vérification précède l'INSERT
  expect(corps).toContain("'offre_indisponible'");
  // recopie fidèle de l'original : mêmes garde-fous (utilisateur connecté, e-mail confirmé, CV jamais inventé)
  for (const trait of ["auth.uid()", "email_confirmed_at IS NOT NULL", "'necessite_action'", "EXCEPTION WHEN unique_violation"]) expect(corps, trait).toContain(trait);
});

test("synchronisation : plan ou badge qui change → offres du recruteur remises à jour ; remplissage initial ; date de bascule journalisée une seule fois", () => {
  expect(CODE_SQL).toContain("AFTER INSERT OR UPDATE OR DELETE ON public.recruiter_plans");
  expect(CODE_SQL).toContain("AFTER UPDATE OF badges ON public.profiles");
  expect(CODE_SQL).toContain("WHEN (OLD.badges IS DISTINCT FROM NEW.badges)");
  expect(CODE_SQL).toContain("SET candidatures_dans_facilite = false");
  expect(CODE_SQL).toContain("IF NOT EXISTS (SELECT 1 FROM public.security_logs WHERE event_type = 'recruiter_free_plan_bascule')");
  expect(CODE_SQL).toContain("'bascule_at', now()");
});

test("code qui accompagne : colonnes de liste et de fiche, deux lectures de l'app, réponse de /api/postuler sans parler de formule ni de prix", () => {
  const colonnes = lire("src/lib/colonnesOffres.js");
  expect(colonnes.split('"candidatures_dans_facilite"').length - 1).toBe(2); // liste + fiche
  expect(lire("mobile/src/lib/useOffreDetail.ts")).toContain("created_at, candidatures_dans_facilite')");
  expect(lire("mobile/src/lib/useOffresReelles.ts")).toContain("status, candidatures_dans_facilite')");

  const route = lire("src/app/api/postuler/route.js");
  const debut = route.indexOf('candidatureError.hint === "candidatures_hors_facilite"');
  expect(debut).toBeGreaterThan(-1);
  const bloc = route.slice(debut, debut + 450);
  expect(bloc).toContain("status: 409");
  expect(bloc).toContain('code: "candidatures_hors_facilite"');
  expect(bloc.toLowerCase()).not.toMatch(/formule|essentiel|prix|fcfa|payer/);
  expect(debut).toBeLessThan(route.indexOf('candidatureError.code === "23505"')); // avant le cas du doublon
});

test("délimiteurs de corps de fonction intacts : chaque « $$ » ouvrant a son « $$ » fermant (une recopie par script les avait réduits à « $ »)", () => {
  expect(SQL).not.toMatch(/^AS \$\s*$/m);
  expect(SQL).not.toMatch(/^\$;\s*$/m);
  const delimiteurs = SQL.match(/\$\$/g) || [];
  expect(delimiteurs.length % 2).toBe(0);
  // 5 fonctions + le bloc DO = 6 corps, donc 12 délimiteurs
  expect(delimiteurs).toHaveLength(12);
});
