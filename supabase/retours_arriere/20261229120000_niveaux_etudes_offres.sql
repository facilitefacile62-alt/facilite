-- Retour arrière de 20261229120000. ATTENTION : efface les niveaux cochés et les précisions saisis depuis la migration.
-- Revenir d'abord au code précédent (le code actuel lit ces colonnes), puis exécuter ce fichier.
BEGIN;

DROP TRIGGER IF EXISTS trg_nettoyer_niveaux_offre ON public.job_offers;
DROP FUNCTION IF EXISTS public.nettoyer_niveaux_offre();

-- La fonction de modération reprend sa version d'avant (sans les deux colonnes).
CREATE OR REPLACE FUNCTION public.reset_job_offer_moderation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF public.current_user_role() = 'admin' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.status := 'pending_review';
    NEW.status_updated_at := now();
    RETURN NEW;
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'Seul un administrateur peut changer le statut de modération.';
  END IF;

  IF (NEW.title, NEW.description, NEW.location, NEW.company, NEW.contract_type,
      NEW.salary_range, NEW.min_education_level, NEW.deadline, NEW.image_url)
     IS DISTINCT FROM
     (OLD.title, OLD.description, OLD.location, OLD.company, OLD.contract_type,
      OLD.salary_range, OLD.min_education_level, OLD.deadline, OLD.image_url)
  THEN
    NEW.status := 'pending_review';
    NEW.status_updated_at := now();
  END IF;

  RETURN NEW;
END;
$function$;

ALTER TABLE public.job_offers
  DROP CONSTRAINT IF EXISTS job_offers_education_levels_connus,
  DROP CONSTRAINT IF EXISTS job_offers_education_other_longueur,
  DROP COLUMN IF EXISTS education_levels,
  DROP COLUMN IF EXISTS education_other;

COMMIT;
