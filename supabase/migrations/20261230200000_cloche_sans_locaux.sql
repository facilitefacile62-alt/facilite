-- Un message de LOCAUX n'ajoute plus « Le recruteur … vous a répondu » dans la cloche de Facilité.
-- Seul le déclencheur change (condition WHEN) ; la fonction et les données ne bougent pas. NON APPLIQUÉE sans « go migration ».
DROP TRIGGER IF EXISTS trg_notify_candidate_recruiter_reply ON public.messages;
CREATE TRIGGER trg_notify_candidate_recruiter_reply
  AFTER INSERT ON public.messages
  FOR EACH ROW
  WHEN (NEW.type_discussion IS DISTINCT FROM 'MARKETPLACE')
  EXECUTE FUNCTION public.notify_candidate_recruiter_reply();
