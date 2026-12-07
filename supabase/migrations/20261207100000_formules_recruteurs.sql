-- Formules recruteur (Gratuit / Essentiel / Pro) : demandes d'un recruteur et activation MANUELLE par l'administrateur.
--
-- Contexte (07/12/2026) : aucune facturation n'est branchée. Le bouton « Choisir cette formule » de /devenir-recruteur envoie une demande à
-- l'administrateur (notification dans l'application + e-mail, ce dernier envoyé par la route serveur) ; l'administrateur active ou désactive
-- la formule depuis /admin/formules-recruteurs. Ni le comptage automatique des offres (1 / 5 / illimité) ni le paiement en ligne n'existent encore.
--
-- ACCÈS : mêmes principes que aide_video / assistant_faq. Les deux tables sont réservées à service_role : RLS activée, AUCUNE policy, AUCUN droit
-- pour anon / authenticated. Tout passe par des routes serveur qui identifient l'appelant (requireUser) et, côté administration, contrôlent le rôle
-- admin (isCallerAdmin) AVANT d'appeler les trois fonctions ci-dessous. Ces fonctions sont SECURITY DEFINER avec search_path vide et EXECUTE réservé
-- à service_role : un utilisateur connecté ne peut donc ni les appeler directement ni s'attribuer une formule.

-- Formule active d'un recruteur. Une ligne par recruteur ayant (eu) une formule payante ; pas de ligne = formule Gratuit.
-- « active = false » : formule désactivée par l'administrateur (le recruteur retombe sur Gratuit), l'historique est conservé.
CREATE TABLE IF NOT EXISTS public.recruiter_plans (
  user_id      uuid        PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  plan         text        NOT NULL CHECK (plan IN ('essentiel', 'pro')),
  active       boolean     NOT NULL DEFAULT true,
  activated_at timestamptz NOT NULL DEFAULT now(),
  activated_by uuid        REFERENCES auth.users (id) ON DELETE SET NULL,
  updated_at   timestamptz NOT NULL DEFAULT now()
);

-- Demandes envoyées par les recruteurs (« Choisir cette formule »).
CREATE TABLE IF NOT EXISTS public.recruiter_plan_requests (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid        NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  plan       text        NOT NULL CHECK (plan IN ('essentiel', 'pro')),
  status     text        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'activated', 'refused')),
  note       text,
  created_at timestamptz NOT NULL DEFAULT now(),
  handled_by uuid        REFERENCES auth.users (id) ON DELETE SET NULL,
  handled_at timestamptz
);

-- Anti-spam par contrainte : une seule demande « en attente » par recruteur (même principe que badge_requests).
CREATE UNIQUE INDEX IF NOT EXISTS idx_recruiter_plan_requests_one_pending
  ON public.recruiter_plan_requests (user_id)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_recruiter_plan_requests_status_created
  ON public.recruiter_plan_requests (status, created_at DESC);

ALTER TABLE public.recruiter_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recruiter_plan_requests ENABLE ROW LEVEL SECURITY;

-- Aucune policy, aucun GRANT à anon / authenticated : service_role uniquement.
REVOKE ALL ON public.recruiter_plans FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.recruiter_plan_requests FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------
-- 1. Un recruteur demande une formule. Renvoie { id, nouvelle } : nouvelle = false si une demande était déjà en attente
--    (le recruteur a seulement changé d'avis ou recliqué : pas de doublon). Prévient les administrateurs dans l'application.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.creer_demande_formule_recruteur(p_user_id uuid, p_plan text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_id uuid;
  v_plan_precedent text;
  v_nouvelle boolean := true;
  v_libelle text;
BEGIN
  IF p_plan IS NULL OR p_plan NOT IN ('essentiel', 'pro') THEN
    RAISE EXCEPTION 'Formule inconnue.';
  END IF;
  v_libelle := CASE p_plan WHEN 'essentiel' THEN 'Essentiel' ELSE 'Pro' END;

  SELECT id, plan INTO v_id, v_plan_precedent
  FROM public.recruiter_plan_requests
  WHERE user_id = p_user_id AND status = 'pending';

  IF v_id IS NOT NULL THEN
    v_nouvelle := false;
    IF v_plan_precedent = p_plan THEN
      RETURN jsonb_build_object('id', v_id, 'nouvelle', false, 'modifiee', false);
    END IF;
    UPDATE public.recruiter_plan_requests SET plan = p_plan WHERE id = v_id;
  ELSE
    BEGIN
      INSERT INTO public.recruiter_plan_requests (user_id, plan)
      VALUES (p_user_id, p_plan)
      RETURNING id INTO v_id;
    EXCEPTION WHEN unique_violation THEN
      -- Deux clics simultanés : l'autre a gagné, on reprend sa demande.
      SELECT id INTO v_id FROM public.recruiter_plan_requests WHERE user_id = p_user_id AND status = 'pending';
      RETURN jsonb_build_object('id', v_id, 'nouvelle', false, 'modifiee', false);
    END;
  END IF;

  INSERT INTO public.notifications (user_id, actor_id, type, content, link)
  SELECT ur.user_id, p_user_id, 'system',
         CASE WHEN v_nouvelle
              THEN 'Nouvelle demande de formule recruteur : ' || v_libelle || '.'
              ELSE 'Un recruteur a changé sa demande de formule : ' || v_libelle || '.' END,
         '/admin/formules-recruteurs'
  FROM public.user_roles ur
  WHERE ur.role = 'admin' AND ur.status = 'active';

  RETURN jsonb_build_object('id', v_id, 'nouvelle', v_nouvelle, 'modifiee', NOT v_nouvelle);
END;
$$;

-- ---------------------------------------------------------------------
-- 2. L'administrateur traite une demande : l'active (la formule du recruteur est alors posée) ou la refuse. À sens unique : pending -> activated / refused.
--    p_admin_id est fourni par la route, APRÈS son contrôle isCallerAdmin. Prévient le recruteur.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.traiter_demande_formule_recruteur(p_request_id uuid, p_accepter boolean, p_admin_id uuid, p_note text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid;
  v_plan text;
  v_libelle text;
  v_note text := NULLIF(btrim(COALESCE(p_note, '')), '');
BEGIN
  UPDATE public.recruiter_plan_requests
  SET status = CASE WHEN p_accepter THEN 'activated' ELSE 'refused' END,
      note = v_note,
      handled_by = p_admin_id,
      handled_at = now()
  WHERE id = p_request_id AND status = 'pending'
  RETURNING user_id, plan INTO v_user_id, v_plan;

  IF v_user_id IS NULL THEN
    RETURN false; -- introuvable ou déjà traitée
  END IF;
  v_libelle := CASE v_plan WHEN 'essentiel' THEN 'Essentiel' ELSE 'Pro' END;

  IF p_accepter THEN
    INSERT INTO public.recruiter_plans (user_id, plan, active, activated_at, activated_by, updated_at)
    VALUES (v_user_id, v_plan, true, now(), p_admin_id, now())
    ON CONFLICT (user_id) DO UPDATE
      SET plan = EXCLUDED.plan, active = true, activated_at = now(), activated_by = p_admin_id, updated_at = now();

    INSERT INTO public.notifications (user_id, actor_id, type, content, link)
    VALUES (v_user_id, p_admin_id, 'system', 'Votre formule ' || v_libelle || ' est activée.', '/recruteur');
  ELSE
    INSERT INTO public.notifications (user_id, actor_id, type, content, link)
    VALUES (v_user_id, p_admin_id, 'system',
            'Votre demande de formule ' || v_libelle || ' n’a pas été retenue.' || COALESCE(' Motif : ' || v_note, ''),
            '/devenir-recruteur');
  END IF;

  PERFORM public.log_security_event(
    CASE WHEN p_accepter THEN 'recruiter_plan_activated' ELSE 'recruiter_plan_request_refused' END,
    'info', p_admin_id, v_user_id,
    jsonb_build_object('plan', v_plan, 'request_id', p_request_id)
  );
  RETURN true;
END;
$$;

-- ---------------------------------------------------------------------
-- 3. L'administrateur active ou désactive directement la formule d'un recruteur (sans passer par une demande).
--    Activer clôt aussi la demande en attente de la même formule, s'il y en a une. Prévient le recruteur.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.changer_formule_recruteur(p_user_id uuid, p_plan text, p_actif boolean, p_admin_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_libelle text;
BEGIN
  IF p_plan IS NULL OR p_plan NOT IN ('essentiel', 'pro') THEN
    RAISE EXCEPTION 'Formule inconnue.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = p_user_id) THEN
    RETURN false;
  END IF;
  v_libelle := CASE p_plan WHEN 'essentiel' THEN 'Essentiel' ELSE 'Pro' END;

  INSERT INTO public.recruiter_plans (user_id, plan, active, activated_at, activated_by, updated_at)
  VALUES (p_user_id, p_plan, p_actif, now(), p_admin_id, now())
  ON CONFLICT (user_id) DO UPDATE
    SET plan = EXCLUDED.plan,
        active = EXCLUDED.active,
        activated_at = CASE WHEN EXCLUDED.active THEN now() ELSE public.recruiter_plans.activated_at END,
        activated_by = p_admin_id,
        updated_at = now();

  IF p_actif THEN
    UPDATE public.recruiter_plan_requests
    SET status = 'activated', handled_by = p_admin_id, handled_at = now()
    WHERE user_id = p_user_id AND status = 'pending' AND plan = p_plan;
  END IF;

  INSERT INTO public.notifications (user_id, actor_id, type, content, link)
  VALUES (p_user_id, p_admin_id, 'system',
          CASE WHEN p_actif THEN 'Votre formule ' || v_libelle || ' est activée.'
               ELSE 'Votre formule ' || v_libelle || ' a été désactivée : vous revenez à la formule Gratuit.' END,
          '/recruteur');

  PERFORM public.log_security_event(
    CASE WHEN p_actif THEN 'recruiter_plan_activated' ELSE 'recruiter_plan_deactivated' END,
    'info', p_admin_id, p_user_id,
    jsonb_build_object('plan', p_plan)
  );
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.creer_demande_formule_recruteur(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.traiter_demande_formule_recruteur(uuid, boolean, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.changer_formule_recruteur(uuid, text, boolean, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.creer_demande_formule_recruteur(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.traiter_demande_formule_recruteur(uuid, boolean, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.changer_formule_recruteur(uuid, text, boolean, uuid) TO service_role;
