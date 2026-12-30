-- Messagerie : voir le nom et la photo de la personne qui m'écrit (profils et photos restent privés pour les autres).
-- Règle : nom complet et photo seulement si elle m'a écrit (ou si son profil est public). Sinon prénom + initiale, sans photo.
-- Additive : une fonction et une règle de lecture ; aucune donnée modifiée. Retour arrière dans supabase/retours_arriere/.

CREATE OR REPLACE FUNCTION public.interlocuteurs_conversations(p_conversation_ids uuid[])
RETURNS TABLE(conversation_id uuid, user_id uuid, nom text, avatar_url text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
  SELECT c.id, p.id,
    CASE WHEN v.visible THEN NULLIF(btrim(p.full_name), '')
         ELSE NULLIF(btrim(split_part(btrim(p.full_name), ' ', 1)
              || CASE WHEN position(' ' IN btrim(p.full_name)) > 0
                      THEN ' ' || upper(left(btrim(substring(btrim(p.full_name) FROM position(' ' IN btrim(p.full_name)) + 1)), 1)) || '.'
                      ELSE '' END), '')
    END,
    CASE WHEN v.visible THEN p.avatar_url END
  FROM public.conversations c
  JOIN public.profiles p
    ON p.id = CASE WHEN c.user_1_id = auth.uid() THEN c.user_2_id ELSE c.user_1_id END
  CROSS JOIN LATERAL (
    SELECT p.is_public IS TRUE OR EXISTS (
      SELECT 1 FROM public.messages m WHERE m.sender_id = p.id AND m.receiver_id = auth.uid()
    ) AS visible
  ) v
  WHERE c.id = ANY (p_conversation_ids)
    AND auth.uid() IN (c.user_1_id, c.user_2_id)
    AND p.deleted_at IS NULL;
$$;

REVOKE ALL ON FUNCTION public.interlocuteurs_conversations(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.interlocuteurs_conversations(uuid[]) TO authenticated;

DROP POLICY IF EXISTS "Lecture de l'avatar de qui m'a ecrit" ON storage.objects;
CREATE POLICY "Lecture de l'avatar de qui m'a ecrit" ON storage.objects
FOR SELECT TO authenticated
USING (
  bucket_id = 'avatars'
  AND EXISTS (
    SELECT 1 FROM public.messages m
    WHERE m.receiver_id = auth.uid() AND m.sender_id::text = (storage.foldername(objects.name))[1]
  )
);
