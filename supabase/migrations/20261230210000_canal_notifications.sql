-- Canal Android que l'appareil déclare posséder (bannière). Additif : une colonne vide et une fonction ; les fonctions utilisées par les applications
-- 2.0.5 et 2.0.6 ne changent pas, leurs jetons gardent canal = NULL et reçoivent comme avant. NON APPLIQUÉE sans « go migration ».
ALTER TABLE public.push_tokens ADD COLUMN IF NOT EXISTS canal text CHECK (canal IN ('alertes'));

CREATE OR REPLACE FUNCTION public.declarer_canal_push(p_jeton text, p_canal text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  UPDATE public.push_tokens SET canal = p_canal WHERE jeton = p_jeton AND user_id = auth.uid();
$$;

REVOKE ALL ON FUNCTION public.declarer_canal_push(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declarer_canal_push(text, text) TO authenticated;
