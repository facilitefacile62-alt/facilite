-- Jetons de notification (un par appareil). NON APPLIQUÉE tant que le propriétaire n'a pas dit « go migration ».
-- Aucune application ne lit ni n'écrit la table : RLS sans aucune règle, droits retirés. L'application passe par les deux fonctions ci-dessous ;
-- le serveur (service_role) lit les jetons pour envoyer et supprime ceux qu'Expo déclare invalides. Le compte supprimé emporte ses jetons (CASCADE).
CREATE TABLE IF NOT EXISTS public.push_tokens (
  jeton text PRIMARY KEY CHECK (jeton ~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,200}\]$'),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  plateforme text NOT NULL CHECK (plateforme IN ('android', 'ios')),
  cree_le timestamptz NOT NULL DEFAULT now(),
  vu_le timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS push_tokens_user_id_idx ON public.push_tokens (user_id);
ALTER TABLE public.push_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.push_tokens FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.push_tokens TO service_role;

-- Un appareil = un jeton : s'il appartenait à un autre compte (changement de compte sur le téléphone), il change de propriétaire.
CREATE OR REPLACE FUNCTION public.enregistrer_jeton_push(p_jeton text, p_plateforme text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'connexion requise' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.push_tokens (jeton, user_id, plateforme) VALUES (p_jeton, auth.uid(), p_plateforme)
  ON CONFLICT (jeton) DO UPDATE SET user_id = auth.uid(), plateforme = excluded.plateforme, vu_le = now();
  -- 10 appareils au plus par compte : les plus anciens sont retirés.
  DELETE FROM public.push_tokens WHERE user_id = auth.uid()
    AND jeton NOT IN (SELECT jeton FROM public.push_tokens WHERE user_id = auth.uid() ORDER BY vu_le DESC LIMIT 10);
END;
$$;

CREATE OR REPLACE FUNCTION public.retirer_jeton_push(p_jeton text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  DELETE FROM public.push_tokens WHERE jeton = p_jeton AND user_id = auth.uid();
$$;

REVOKE ALL ON FUNCTION public.enregistrer_jeton_push(text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.retirer_jeton_push(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.enregistrer_jeton_push(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.retirer_jeton_push(text) TO authenticated;
