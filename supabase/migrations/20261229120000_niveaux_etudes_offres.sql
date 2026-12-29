-- Offres : plusieurs niveaux d'études + précision libre. ADDITIVE : min_education_level reste intacte, aucune ligne existante n'est modifiée.
-- NON APPLIQUÉE : attend le « go migration ». À appliquer AVANT de déployer le code qui lit ces colonnes.
-- Retour arrière : supabase/retours_arriere/20261229120000_niveaux_etudes_offres.sql
BEGIN;

ALTER TABLE public.job_offers
  ADD COLUMN IF NOT EXISTS education_levels text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS education_other text;

-- Valeurs connues seulement (mêmes codes que src/lib/niveauxOffre.js), et précision de 300 caractères au plus.
ALTER TABLE public.job_offers
  ADD CONSTRAINT job_offers_education_levels_connus CHECK (
    education_levels <@ ARRAY['AUCUN','CEP','BFEM','BAC','BAC2','BAC3','BAC4','BAC5','DOCTORAT','PRO','AUTRE']::text[]
    AND cardinality(education_levels) <= 11
  ),
  ADD CONSTRAINT job_offers_education_other_longueur CHECK (education_other IS NULL OR char_length(education_other) <= 300);

COMMENT ON COLUMN public.job_offers.education_levels IS 'Niveaux d''études demandés (plusieurs). Vide = voir min_education_level (anciennes offres).';
COMMENT ON COLUMN public.job_offers.education_other IS 'Précision libre quand « AUTRE » est coché, 300 caractères au plus.';

-- Les droits d'écriture de job_offers sont accordés colonne par colonne : sans ceux-ci, le recruteur ne pourrait pas enregistrer.
GRANT INSERT (education_levels, education_other) ON public.job_offers TO authenticated;
GRANT UPDATE (education_levels, education_other) ON public.job_offers TO authenticated;

-- Nettoyage côté serveur, quel que soit le client : ni caractères de contrôle, ni chevrons, ni précision sans « AUTRE ».
CREATE OR REPLACE FUNCTION public.nettoyer_niveaux_offre()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.education_levels IS NULL THEN
    NEW.education_levels := '{}';
  END IF;
  IF NOT ('AUTRE' = ANY (NEW.education_levels)) THEN
    NEW.education_other := NULL;
  ELSE
    NEW.education_other := NULLIF(btrim(regexp_replace(COALESCE(NEW.education_other, ''), '[[:cntrl:]<>[:space:]]+', ' ', 'g')), '');
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.nettoyer_niveaux_offre() FROM PUBLIC, anon, authenticated;

-- Nom avant « trg_reset… » : la modération compare des valeurs déjà nettoyées.
DROP TRIGGER IF EXISTS trg_nettoyer_niveaux_offre ON public.job_offers;
CREATE TRIGGER trg_nettoyer_niveaux_offre
  BEFORE INSERT OR UPDATE OF education_levels, education_other ON public.job_offers
  FOR EACH ROW
  EXECUTE FUNCTION public.nettoyer_niveaux_offre();

-- Modération : sans ces deux colonnes dans la comparaison, un recruteur pourrait écrire n'importe quel texte APRÈS l'approbation de son offre.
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
      NEW.salary_range, NEW.min_education_level, NEW.deadline, NEW.image_url,
      NEW.education_levels, NEW.education_other)
     IS DISTINCT FROM
     (OLD.title, OLD.description, OLD.location, OLD.company, OLD.contract_type,
      OLD.salary_range, OLD.min_education_level, OLD.deadline, OLD.image_url,
      OLD.education_levels, OLD.education_other)
  THEN
    NEW.status := 'pending_review';
    NEW.status_updated_at := now();
  END IF;

  RETURN NEW;
END;
$function$;

COMMIT;
