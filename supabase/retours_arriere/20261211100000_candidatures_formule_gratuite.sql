-- Retour arrière de 20261211100000_candidatures_formule_gratuite.sql.
-- Rend les candidatures à tous les recruteurs (plus de « formule Gratuit »). La ligne « recruiter_free_plan_bascule » du journal de sécurité est gardée (historique).
-- À lancer AVANT le retour arrière de 20261207100000_formules_recruteurs.sql. Si le code déployé lit encore job_offers.candidatures_dans_facilite, redéployer
-- l'ancien code AVANT de supprimer la colonne (sinon les listes d'offres échouent).

drop trigger if exists trg_candidature_recruteur_gratuit on public.candidatures;
drop trigger if exists trg_resynchroniser_candidatures_badge on public.profiles;
drop trigger if exists trg_resynchroniser_candidatures_formule on public.recruiter_plans;
drop trigger if exists trg_poser_candidatures_dans_facilite on public.job_offers;
drop function if exists public.refuser_candidature_recruteur_gratuit();
drop function if exists public.resynchroniser_candidatures_dans_facilite();
drop function if exists public.poser_candidatures_dans_facilite();
drop function if exists public.recruteur_en_formule_gratuite(uuid);
alter table public.job_offers drop column if exists candidatures_dans_facilite;

-- Version précédente de finaliser_candidatures_en_attente (reprise telle quelle de 20260912030000_candidature_email_obligatoire.sql) :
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
