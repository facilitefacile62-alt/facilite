-- SUIVI DE L'ENVOI DE L'E-MAIL AU RECRUTEUR (décision du 11/12/2026 — bug « emailDelivered:false » ignoré).
--
-- Avant : /api/postuler renvoyait emailDelivered:false quand Resend refusait l'e-mail au recruteur, mais le site et l'application ne le lisaient pas : le candidat
-- voyait « succès » alors que le recruteur n'avait rien reçu. Désormais : la candidature reste enregistrée, l'envoi est retenté automatiquement (tâche planifiée
-- /api/cron/relance-envois-candidature), le candidat voit « Candidature enregistrée, envoi au recruteur en cours », et l'administrateur est prévenu si l'envoi échoue
-- définitivement.
--
-- Cette migration :
--   1. ajoute à candidatures le suivi de l'envoi (état, nombre d'essais, dernière étiquette d'erreur, prochaine tentative, pièces à rejoindre) ;
--   2. verrouille ces colonnes : SEUL le serveur (clé d'administration) peut les écrire ; un candidat qui insérerait lui-même une ligne « en_attente » ferait envoyer
--      par la tâche planifiée un e-mail vers une adresse de son choix depuis le domaine de Facilité ;
--   3. remplace la notification « candidature envoyée » de 20261211120000 (qui partait à l'INSERT, donc avant de savoir si l'e-mail était parti) : elle part
--      maintenant quand l'envoi est CONFIRMÉ ; un échec définitif prévient le candidat ('candidature_echec') et les administrateurs ('system').
--
-- Valeur par défaut 'non_suivi' : les candidatures existantes et celles créées sans e-mail (finaliser_candidatures_en_attente) ne sont JAMAIS reprises par la tâche.
--
-- Retour arrière : DROP TRIGGER trg_garder_envoi_recruteur ON public.candidatures ; DROP TRIGGER trg_notify_candidate_candidature_sent ON public.candidatures ;
-- DROP FUNCTION public.garder_envoi_recruteur() ; remettre la fonction et le déclencheur AFTER INSERT de 20261211120000 ; retirer les colonnes envoi_* ;
-- redéfinir notifications_type_check sans 'candidature_echec' (après avoir supprimé les lignes de ce type).

ALTER TABLE public.candidatures
  ADD COLUMN IF NOT EXISTS envoi_recruteur text NOT NULL DEFAULT 'non_suivi',
  ADD COLUMN IF NOT EXISTS envoi_tentatives integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS envoi_derniere_erreur text,
  ADD COLUMN IF NOT EXISTS envoi_prochaine_tentative timestamptz,
  ADD COLUMN IF NOT EXISTS envoi_pieces jsonb;

ALTER TABLE public.candidatures DROP CONSTRAINT IF EXISTS candidatures_envoi_recruteur_check;
ALTER TABLE public.candidatures ADD CONSTRAINT candidatures_envoi_recruteur_check
  CHECK (envoi_recruteur IN ('non_suivi', 'en_attente', 'envoye', 'a_reessayer', 'echec_definitif'));

-- La tâche planifiée ne lit que les lignes à reprendre : index partiel, quasi vide en régime normal.
CREATE INDEX IF NOT EXISTS candidatures_envoi_a_traiter_idx
  ON public.candidatures (envoi_prochaine_tentative)
  WHERE envoi_recruteur IN ('en_attente', 'a_reessayer');

-- ---------------------------------------------------------------------------------------------------------------------
-- Garde-fou : hors clé d'administration (rôle service_role), toute écriture sur envoi_* est neutralisée.
--   INSERT : la ligne naît « non_suivi » quoi que le client envoie ; UPDATE : les colonnes gardent leur valeur d'avant.
-- Ce n'est pas une SECURITY DEFINER : elle ne fait que corriger la ligne en cours d'écriture.
-- ---------------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.garder_envoi_recruteur()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    IF TG_OP = 'INSERT' THEN
      NEW.envoi_recruteur := 'non_suivi';
      NEW.envoi_tentatives := 0;
      NEW.envoi_derniere_erreur := NULL;
      NEW.envoi_prochaine_tentative := NULL;
      NEW.envoi_pieces := NULL;
    ELSE
      NEW.envoi_recruteur := OLD.envoi_recruteur;
      NEW.envoi_tentatives := OLD.envoi_tentatives;
      NEW.envoi_derniere_erreur := OLD.envoi_derniere_erreur;
      NEW.envoi_prochaine_tentative := OLD.envoi_prochaine_tentative;
      NEW.envoi_pieces := OLD.envoi_pieces;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_garder_envoi_recruteur ON public.candidatures;
CREATE TRIGGER trg_garder_envoi_recruteur
  BEFORE INSERT OR UPDATE ON public.candidatures
  FOR EACH ROW
  EXECUTE FUNCTION public.garder_envoi_recruteur();

-- ---------------------------------------------------------------------------------------------------------------------
-- Notifications : un nouveau type pour l'échec, et la fonction de 20261211120000 réécrite (même nom, même trigger remplacé).
-- ---------------------------------------------------------------------------------------------------------------------
ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_type_check
  CHECK (type = ANY (ARRAY[
    'jobs', 'posts', 'mentions', 'candidature', 'reponse',
    'badge', 'message', 'system', 'document_access', 'document_delivery',
    'support_escalade', 'marketplace_signalement', 'marketplace_commande',
    'livreur_statut', 'chauffeur_statut', 'voyage', 'anniversaire',
    'candidature_envoyee', 'candidature_echec'
  ]));

CREATE OR REPLACE FUNCTION public.notify_candidate_candidature_sent()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_titre TEXT;
  v_societe TEXT;
  v_admin RECORD;
BEGIN
  IF NEW.user_id IS NULL THEN
    RETURN NEW;
  END IF;

  v_titre := COALESCE(NULLIF(btrim(NEW.job_title), ''), 'cette offre');
  v_societe := CASE WHEN NULLIF(btrim(COALESCE(NEW.company, '')), '') IS NOT NULL THEN ' chez ' || btrim(NEW.company) ELSE '' END;

  IF NEW.envoi_recruteur = 'envoye' AND OLD.envoi_recruteur IS DISTINCT FROM 'envoye' THEN
    INSERT INTO public.notifications (user_id, actor_id, type, content, link)
    VALUES (NEW.user_id, NULL, 'candidature_envoyee', 'Votre candidature pour « ' || v_titre || ' »' || v_societe || ' a bien été envoyée.', '/candidat/candidatures');

  ELSIF NEW.envoi_recruteur = 'echec_definitif' AND OLD.envoi_recruteur IS DISTINCT FROM 'echec_definitif' THEN
    INSERT INTO public.notifications (user_id, actor_id, type, content, link)
    VALUES (
      NEW.user_id, NULL, 'candidature_echec',
      'Votre candidature pour « ' || v_titre || ' »' || v_societe || ' est enregistrée, mais elle n''a pas pu être transmise au recruteur. Nous avons été prévenus.',
      '/candidat/candidatures'
    );

    -- Un administrateur doit l'apprendre sans surveiller un écran : la notification part à chacun d'eux (même schéma que l'escalade humaine, 20260830180000).
    FOR v_admin IN
      SELECT ur.user_id FROM public.user_roles ur
      WHERE ur.role = 'admin' AND ur.status = 'active'
    LOOP
      INSERT INTO public.notifications (user_id, actor_id, type, content, link)
      VALUES (
        v_admin.user_id, NEW.user_id, 'system',
        'Candidature NON transmise au recruteur après ' || NEW.envoi_tentatives || ' essai(s) : ' || COALESCE(NULLIF(btrim(NEW.full_name), ''), 'un candidat')
          || ' → « ' || v_titre || ' »' || v_societe || ' (cause : ' || COALESCE(NEW.envoi_derniere_erreur, 'inconnue') || ').',
        '/admin'
      );
    END LOOP;
  END IF;

  RETURN NEW;
END;
$$;

-- Le déclencheur de 20261211120000 partait à l'INSERT : il est remplacé par un déclencheur sur le changement d'état de l'envoi.
DROP TRIGGER IF EXISTS trg_notify_candidate_candidature_sent ON public.candidatures;
CREATE TRIGGER trg_notify_candidate_candidature_sent
  AFTER UPDATE OF envoi_recruteur ON public.candidatures
  FOR EACH ROW
  WHEN (OLD.envoi_recruteur IS DISTINCT FROM NEW.envoi_recruteur)
  EXECUTE FUNCTION public.notify_candidate_candidature_sent();
