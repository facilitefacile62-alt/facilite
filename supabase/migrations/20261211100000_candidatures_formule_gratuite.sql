-- Formule Gratuit : un recruteur vérifié SANS formule payante ne reçoit plus de NOUVELLES candidatures dans Facilité (décision du 11/12/2026).
--
-- Règle de l'utilisateur : le recruteur gratuit publie gratuitement avec le publieur, mais les candidats le joignent par le contact de l'offre
-- (e-mail, WhatsApp ou lien). Recevoir les candidatures dans Facilité et les filtrer demande Essentiel ou Pro.
-- Les candidatures DÉJÀ reçues restent visibles : get_recruiter_candidatures() n'est PAS modifiée. La règle ne joue que pour les candidatures
-- créées à partir de l'application de cette migration (date de bascule = moment de l'application, journalisée en fin de fichier dans security_logs).
--
-- Qui est « recruteur gratuit » : badge verified_recruiter, pas administrateur, aucune ligne ACTIVE dans recruiter_plans. Les autres publieurs
-- (comptes sans badge, administrateur, offres importées sans recruiter_id) ne sont PAS touchés : leurs candidatures arrivent comme avant.
--
-- Quatre morceaux :
--   1. recruteur_en_formule_gratuite(uuid) : la définition ci-dessus, en un seul endroit (réservée aux déclencheurs et à service_role).
--   2. job_offers.candidatures_dans_facilite : drapeau LU par le site et l'app pour n'afficher que le contact externe. Les clients ne peuvent ni
--      l'écrire (aucun GRANT INSERT/UPDATE sur cette colonne) ni le fausser : un déclencheur le recalcule à l'insertion, et il est resynchronisé
--      quand la formule ou le badge du recruteur change.
--   3. Garde sur candidatures : un INSERT vers un recruteur gratuit est refusé, quel que soit le chemin (site, app, appel direct de l'API) ;
--      la finalisation des candidatures en attente d'e-mail confirmé (finaliser_candidatures_en_attente) applique la même règle sans erreur.
--   4. Remplissage initial des offres existantes + journal de la bascule.
--
-- Ordre de mise en ligne : appliquer cette migration AVANT de déployer le code qui lit la colonne (une colonne absente ferait échouer les listes).

-- ---------------------------------------------------------------------
-- 1. Qui est en formule Gratuit ?
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.recruteur_en_formule_gratuite(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p_user_id IS NOT NULL
     AND COALESCE((SELECT p.badges ? 'verified_recruiter' FROM public.profiles p WHERE p.id = p_user_id), false)
     AND NOT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = p_user_id AND r.role = 'admin' AND r.status = 'active')
     AND NOT EXISTS (SELECT 1 FROM public.recruiter_plans rp WHERE rp.user_id = p_user_id AND rp.active);
$$;

-- Aucun appel direct depuis le navigateur : seuls les déclencheurs ci-dessous (qui s'exécutent avec les droits du propriétaire) et service_role.
REVOKE ALL ON FUNCTION public.recruteur_en_formule_gratuite(uuid) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. Le drapeau lu par le site et l'app
-- ---------------------------------------------------------------------
-- true = les candidats peuvent postuler dans Facilité (comportement actuel) ; false = contact externe seulement.
-- Défaut true : offres importées, offres de l'administrateur et de tout publieur non concerné restent inchangées.
ALTER TABLE public.job_offers
  ADD COLUMN IF NOT EXISTS candidatures_dans_facilite boolean NOT NULL DEFAULT true;

COMMENT ON COLUMN public.job_offers.candidatures_dans_facilite IS
  'false = le recruteur est en formule Gratuit : pas de « Postuler via Facilité », seulement le contact de l''offre. Calculé par déclencheur, jamais écrit par un client.';

-- Aucun GRANT de colonne : les droits INSERT/UPDATE de anon/authenticated sont déjà posés colonne par colonne (voir docs/grants-matrix.md),
-- cette colonne n'y figure pas. La lecture suit le droit SELECT de la table, comme les autres colonnes.

-- 2a. À l'insertion d'une offre (et si son recruteur change) : on calcule le drapeau, on ignore toute valeur envoyée par le client.
CREATE OR REPLACE FUNCTION public.poser_candidatures_dans_facilite()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  NEW.candidatures_dans_facilite := NOT COALESCE(public.recruteur_en_formule_gratuite(NEW.recruiter_id), false);
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.poser_candidatures_dans_facilite() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_poser_candidatures_dans_facilite ON public.job_offers;
CREATE TRIGGER trg_poser_candidatures_dans_facilite
  BEFORE INSERT OR UPDATE OF recruiter_id ON public.job_offers
  FOR EACH ROW
  EXECUTE FUNCTION public.poser_candidatures_dans_facilite();

-- 2b. Quand la formule (recruiter_plans) ou le badge (profiles.badges) d'un recruteur change : on remet ses offres à jour.
--     AFTER : la fonction de la section 1 voit alors le nouvel état.
CREATE OR REPLACE FUNCTION public.resynchroniser_candidatures_dans_facilite()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid;
  v_ouvert boolean;
BEGIN
  IF TG_TABLE_NAME = 'recruiter_plans' THEN
    v_user := CASE WHEN TG_OP = 'DELETE' THEN OLD.user_id ELSE NEW.user_id END;
  ELSE
    v_user := NEW.id; -- profiles
  END IF;

  v_ouvert := NOT COALESCE(public.recruteur_en_formule_gratuite(v_user), false);
  UPDATE public.job_offers
  SET candidatures_dans_facilite = v_ouvert
  WHERE recruiter_id = v_user
    AND candidatures_dans_facilite IS DISTINCT FROM v_ouvert;

  RETURN NULL; -- déclencheur AFTER : la valeur de retour est ignorée
END;
$$;

REVOKE ALL ON FUNCTION public.resynchroniser_candidatures_dans_facilite() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_resynchroniser_candidatures_formule ON public.recruiter_plans;
CREATE TRIGGER trg_resynchroniser_candidatures_formule
  AFTER INSERT OR UPDATE OR DELETE ON public.recruiter_plans
  FOR EACH ROW
  EXECUTE FUNCTION public.resynchroniser_candidatures_dans_facilite();

DROP TRIGGER IF EXISTS trg_resynchroniser_candidatures_badge ON public.profiles;
CREATE TRIGGER trg_resynchroniser_candidatures_badge
  AFTER UPDATE OF badges ON public.profiles
  FOR EACH ROW
  WHEN (OLD.badges IS DISTINCT FROM NEW.badges)
  EXECUTE FUNCTION public.resynchroniser_candidatures_dans_facilite();

-- ---------------------------------------------------------------------
-- 3. Garde : plus de nouvelle candidature vers un recruteur gratuit
-- ---------------------------------------------------------------------
-- Candidature sur une offre : le recruteur est celui de l'offre. Candidature spontanée (pas d'offre) : celui qu'elle vise (recruiter_id).
-- Aucun recruteur identifié (flux historique, offre importée) : rien à vérifier, la candidature passe comme avant.
-- Le message et le HINT sont lus par /api/postuler pour répondre au candidat sans le laisser croire à une panne.
CREATE OR REPLACE FUNCTION public.refuser_candidature_recruteur_gratuit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_recruteur uuid;
BEGIN
  IF NEW.job_offer_id IS NOT NULL THEN
    SELECT jo.recruiter_id INTO v_recruteur FROM public.job_offers jo WHERE jo.id = NEW.job_offer_id;
  ELSE
    v_recruteur := NEW.recruiter_id;
  END IF;

  IF v_recruteur IS NOT NULL AND public.recruteur_en_formule_gratuite(v_recruteur) THEN
    RAISE EXCEPTION 'Ce recruteur ne reçoit pas les candidatures dans Facilité : contactez-le directement.'
      USING ERRCODE = 'P0001', HINT = 'candidatures_hors_facilite';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.refuser_candidature_recruteur_gratuit() FROM PUBLIC, anon, authenticated;

-- Nom en « r » : se déclenche avant trg_candidature_unique_par_offre (ordre alphabétique des déclencheurs BEFORE).
DROP TRIGGER IF EXISTS trg_candidature_recruteur_gratuit ON public.candidatures;
CREATE TRIGGER trg_candidature_recruteur_gratuit
  BEFORE INSERT ON public.candidatures
  FOR EACH ROW
  EXECUTE FUNCTION public.refuser_candidature_recruteur_gratuit();

-- 3b. Candidatures mises en attente avant la confirmation de l'e-mail (finaliser_candidatures_en_attente) : même règle.
--     Fonction recopiée telle quelle depuis 20260912030000_candidature_email_obligatoire.sql, avec UNE vérification ajoutée avant l'INSERT.
--     Droits d'exécution inchangés (CREATE OR REPLACE les conserve).
CREATE OR REPLACE FUNCTION public.finaliser_candidatures_en_attente()
RETURNS TABLE(intention_id UUID, resultat TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_email TEXT;
  v_email_confirme BOOLEAN;
  v_full_name TEXT;
  v_intention RECORD;
  v_resume_id UUID;
  v_resume_url TEXT;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Connexion requise.';
  END IF;

  SELECT email, (email_confirmed_at IS NOT NULL) INTO v_email, v_email_confirme
  FROM auth.users WHERE id = v_user_id;

  IF v_email IS NULL OR NOT v_email_confirme THEN
    RETURN; -- Email toujours pas confirmé : rien à finaliser pour l'instant.
  END IF;

  SELECT full_name INTO v_full_name FROM public.profiles WHERE id = v_user_id;

  FOR v_intention IN
    SELECT * FROM public.candidature_intentions
    WHERE user_id = v_user_id AND status = 'pending'
    ORDER BY created_at ASC
  LOOP
    -- Offre "vraie" (job_offer_id, UUID) : revérifie qu'elle existe encore,
    -- qu'elle est active et pas expirée. Flux historique (job_id entier,
    -- offres statiques sans table dédiée) : rien à revérifier, ce flux n'a
    -- jamais eu de notion d'expiration.
    IF v_intention.job_offer_id IS NOT NULL THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.job_offers
        WHERE id = v_intention.job_offer_id
          AND is_active = true
          AND lower(coalesce(status, '')) NOT IN ('expired', 'closed', 'archived', 'archive', 'expiree', 'expirée')
          AND (deadline IS NULL OR deadline >= CURRENT_DATE)
      ) THEN
        UPDATE public.candidature_intentions
        SET status = 'offre_indisponible', resolved_at = now()
        WHERE id = v_intention.id;

        intention_id := v_intention.id;
        resultat := 'offre_indisponible';
        RETURN NEXT;
        CONTINUE;
      END IF;
    END IF;

    -- Recruteur passé en formule Gratuit depuis l'intention (décision du 11/12/2026) : la candidature ne peut plus être créée dans Facilité.
    -- Sans cette vérification, le déclencheur trg_candidature_recruteur_gratuit lèverait une erreur et bloquerait TOUTES les intentions
    -- en attente de ce candidat. Statut réutilisé : offre_indisponible (aucune nouvelle valeur à ajouter à la contrainte).
    IF public.recruteur_en_formule_gratuite(
         CASE WHEN v_intention.job_offer_id IS NOT NULL
              THEN (SELECT jo.recruiter_id FROM public.job_offers jo WHERE jo.id = v_intention.job_offer_id)
              ELSE v_intention.recruiter_id END
       ) THEN
      UPDATE public.candidature_intentions
      SET status = 'offre_indisponible', resolved_at = now()
      WHERE id = v_intention.id;

      intention_id := v_intention.id;
      resultat := 'offre_indisponible';
      RETURN NEXT;
      CONTINUE;
    END IF;

    -- CV le plus récent au dossier du candidat — jamais inventé.
    SELECT id, file_url INTO v_resume_id, v_resume_url
    FROM public.resumes
    WHERE user_id = v_user_id AND file_url IS NOT NULL AND btrim(file_url) IS DISTINCT FROM ''
    ORDER BY created_at DESC
    LIMIT 1;

    IF v_resume_id IS NULL THEN
      UPDATE public.candidature_intentions
      SET status = 'necessite_action', resolved_at = now()
      WHERE id = v_intention.id;

      intention_id := v_intention.id;
      resultat := 'necessite_action';
      RETURN NEXT;
      CONTINUE;
    END IF;

    BEGIN
      INSERT INTO public.candidatures
        (user_id, job_id, job_offer_id, recruiter_id, job_title, company, full_name, email, recruiter_email, cv_url, status)
      VALUES (
        v_user_id, v_intention.job_id, v_intention.job_offer_id, v_intention.recruiter_id,
        v_intention.job_title, v_intention.company,
        coalesce(v_full_name, 'Candidat Facilité'),
        v_email, v_intention.recruiter_email, v_resume_url, 'pending'
      );

      UPDATE public.candidature_intentions
      SET status = 'completed', resolved_at = now()
      WHERE id = v_intention.id;

      intention_id := v_intention.id;
      resultat := 'completed';
      RETURN NEXT;
    EXCEPTION WHEN unique_violation THEN
      -- Déjà postulé entre-temps (trg_candidature_unique_par_offre,
      -- 20260827130000) : pas une erreur, rien de plus à faire ici.
      UPDATE public.candidature_intentions
      SET status = 'completed', resolved_at = now()
      WHERE id = v_intention.id;

      intention_id := v_intention.id;
      resultat := 'completed';
      RETURN NEXT;
    END;
  END LOOP;

  RETURN;
END;
$$;

-- ---------------------------------------------------------------------
-- 4. Offres déjà publiées + journal de la bascule
-- ---------------------------------------------------------------------
UPDATE public.job_offers jo
SET candidatures_dans_facilite = false
WHERE jo.recruiter_id IS NOT NULL
  AND jo.candidatures_dans_facilite IS DISTINCT FROM false
  AND public.recruteur_en_formule_gratuite(jo.recruiter_id);

-- Date exacte de bascule : une seule ligne, écrite à la première application (relire cette migration ne la déplace pas).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.security_logs WHERE event_type = 'recruiter_free_plan_bascule') THEN
    PERFORM public.log_security_event(
      'recruiter_free_plan_bascule', 'info', NULL, NULL,
      jsonb_build_object(
        'bascule_at', now(),
        'offres_fermees', (SELECT count(*) FROM public.job_offers WHERE candidatures_dans_facilite = false)
      )
    );
  END IF;
END;
$$;
