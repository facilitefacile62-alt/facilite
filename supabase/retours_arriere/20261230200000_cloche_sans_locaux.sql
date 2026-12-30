-- Retour arrière : le déclencheur sans condition, comme avant.
DROP TRIGGER IF EXISTS trg_notify_candidate_recruiter_reply ON public.messages;
CREATE TRIGGER trg_notify_candidate_recruiter_reply
  AFTER INSERT ON public.messages
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_candidate_recruiter_reply();
