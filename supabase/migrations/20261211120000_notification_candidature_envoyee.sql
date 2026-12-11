-- NOTIFICATION « Candidature envoyée » pour le CANDIDAT (décision du 11/12/2026).
--
-- Une candidature n'envoie plus qu'UN SEUL e-mail (celui du recruteur, avec le CV, via Resend). L'e-mail de confirmation au candidat est supprimé
-- (il consommait le quota gratuit de Resend : 100 e-mails par jour). Il est remplacé par :
--   - un message à l'écran « Votre candidature a bien été envoyée » (site et application) ;
--   - cette notification, gratuite, dans Facilité (site et application) : elle reprend le titre de l'offre ;
--   - la candidature visible dans « Mes candidatures ».
--
-- Déclencheur de base plutôt qu'un appel dans la route : même schéma que notify_recruiter_new_candidature() (20260814060000) et même raison — SECURITY DEFINER,
-- parce que l'INSERT est fait par le candidat (authenticated), qui n'a AUCUN droit d'écriture sur notifications ; il couvre aussi la finalisation d'une
-- candidature en attente d'e-mail confirmé (finaliser_candidatures_en_attente), qui n'envoie aucun e-mail.
--
-- Nouveau type de notification : 'candidature_envoyee' (le type existant 'candidature' veut dire « nouvelle candidature REÇUE » côté recruteur).
--
-- Retour arrière : DROP TRIGGER trg_notify_candidate_candidature_sent ON public.candidatures ; DROP FUNCTION public.notify_candidate_candidature_sent() ;
-- puis redéfinir notifications_type_check sans 'candidature_envoyee' (après avoir supprimé les lignes de ce type).

ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_type_check
  CHECK (type = ANY (ARRAY[
    'jobs', 'posts', 'mentions', 'candidature', 'reponse',
    'badge', 'message', 'system', 'document_access', 'document_delivery',
    'support_escalade', 'marketplace_signalement', 'marketplace_commande',
    'livreur_statut', 'chauffeur_statut', 'voyage', 'anniversaire',
    'candidature_envoyee'
  ]));

CREATE OR REPLACE FUNCTION public.notify_candidate_candidature_sent()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.user_id IS NOT NULL THEN
    INSERT INTO public.notifications (user_id, actor_id, type, content, link)
    VALUES (
      NEW.user_id,
      NULL,
      'candidature_envoyee',
      'Votre candidature pour « ' || COALESCE(NULLIF(btrim(NEW.job_title), ''), 'cette offre') || ' »'
        || CASE WHEN NULLIF(btrim(COALESCE(NEW.company, '')), '') IS NOT NULL THEN ' chez ' || btrim(NEW.company) ELSE '' END
        || ' a bien été envoyée.',
      '/candidat/candidatures'
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_candidate_candidature_sent ON public.candidatures;
CREATE TRIGGER trg_notify_candidate_candidature_sent
  AFTER INSERT ON public.candidatures
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_candidate_candidature_sent();
