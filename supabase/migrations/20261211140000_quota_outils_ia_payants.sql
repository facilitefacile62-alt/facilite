-- Décision du 11/12/2026 : les outils IA « payants » (écriture magique de CV et de lettres, remplissage automatique du créateur de CV, scan et amélioration
-- d'articles de la boutique) sont limités à 3 utilisations par jour et par compte. L'import et le scan de CV restent gratuits, avec leur propre limite
-- (compteur existant `ai_usage_daily` / `increment_ai_usage`, 40 par jour).
--
-- Compteur SÉPARÉ de l'existant (`ai_usage_daily`) : si les deux partageaient la même ligne, trois essais d'outils payants consommeraient aussi les 40 appels
-- d'import de CV, et inversement. Même patron que `increment_ai_usage` : incrément atomique (ON CONFLICT DO UPDATE ... WHERE) donc aucune course entre deux
-- appels simultanés d'un même compte ; accessible au seul serveur (service_role), jamais au navigateur.
--
-- Le plafond (3) n'est PAS dans la base : il est passé en paramètre par le code (src/lib/aiQuota.js, OUTILS_IA_QUOTA_JOUR) — le changer ne demande aucune migration.
--
-- Retour en arrière (si besoin) : DROP FUNCTION public.increment_ai_outil_usage(UUID, INT); DROP TABLE public.ai_outils_usage_daily;
-- (rien d'autre n'en dépend ; le code retombe alors sur « autorisé » car il laisse passer si le compteur est indisponible).

CREATE TABLE IF NOT EXISTS public.ai_outils_usage_daily (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  usage_date DATE NOT NULL DEFAULT CURRENT_DATE,
  call_count INT NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, usage_date)
);

-- RLS activé et fermé à tous (policy « false ») : la table n'est lisible et modifiable que par le serveur (service_role contourne la RLS) ou par la fonction
-- ci-dessous — jamais directement depuis le navigateur. Même réglage que `ai_usage_daily` après les correctifs du linter de sécurité (20260802200000).
ALTER TABLE public.ai_outils_usage_daily ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Deny public access" ON public.ai_outils_usage_daily;
CREATE POLICY "Deny public access" ON public.ai_outils_usage_daily FOR ALL TO PUBLIC USING (false);

CREATE OR REPLACE FUNCTION public.increment_ai_outil_usage(p_user_id UUID, p_max_daily INT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  rows_affected INT;
BEGIN
  INSERT INTO public.ai_outils_usage_daily (user_id, usage_date, call_count)
  VALUES (p_user_id, CURRENT_DATE, 1)
  ON CONFLICT (user_id, usage_date) DO UPDATE
    SET call_count = public.ai_outils_usage_daily.call_count + 1
    WHERE public.ai_outils_usage_daily.call_count < p_max_daily;

  GET DIAGNOSTICS rows_affected = ROW_COUNT;
  RETURN rows_affected > 0;
END;
$$;

REVOKE ALL ON FUNCTION public.increment_ai_outil_usage(UUID, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_ai_outil_usage(UUID, INT) TO service_role;
