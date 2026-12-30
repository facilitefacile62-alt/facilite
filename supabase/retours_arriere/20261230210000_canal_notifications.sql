-- Retour arrière : le serveur renvoie alors tout sur « general » (il tolère l'absence de la colonne).
DROP FUNCTION IF EXISTS public.declarer_canal_push(text, text);
ALTER TABLE public.push_tokens DROP COLUMN IF EXISTS canal;
