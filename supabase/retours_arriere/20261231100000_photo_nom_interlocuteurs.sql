-- Retour arrière : les noms et photos des interlocuteurs redeviennent invisibles (l'application revient au texte générique).
DROP POLICY IF EXISTS "Lecture de l'avatar de qui m'a ecrit" ON storage.objects;
DROP FUNCTION IF EXISTS public.interlocuteurs_conversations(uuid[]);
