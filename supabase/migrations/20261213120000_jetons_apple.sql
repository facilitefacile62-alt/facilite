-- Jeton Apple gardé pour pouvoir révoquer « Se connecter avec Apple » à la suppression du compte (exigence de l'App Store).
-- Chiffré par le serveur (AES-256-GCM) avant d'arriver ici. Aucune application ne lit ni n'écrit cette table : RLS sans aucune règle.
--
-- Retour arrière :
-- DROP TABLE IF EXISTS public.jetons_apple;

CREATE TABLE IF NOT EXISTS public.jetons_apple (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  jeton_chiffre text NOT NULL,
  -- Identifiant Apple (Services ID ou identifiant d'app) qui a reçu le jeton : la révocation doit se faire avec le MÊME (iPhone : com.ffacilite.mobile ; site : com.ffacilite.web).
  client_id text NOT NULL DEFAULT 'com.ffacilite.mobile',
  maj_le timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.jetons_apple ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.jetons_apple FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.jetons_apple TO service_role;
