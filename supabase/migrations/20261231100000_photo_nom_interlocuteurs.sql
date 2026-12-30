-- Messagerie : voir le nom et la photo de la personne qui m'écrit (profils et photos restent privés pour les autres).
-- Règle : nom complet et photo seulement si elle m'a écrit (ou si son profil est public). Sinon prénom + initiale, sans photo.
-- Additive : une fonction et une règle de lecture ; aucune donnée modifiée. Retour arrière dans supabase/retours_arriere/.

-- Une entreprise (recruteur premium) et une boutique ont un nom et un logo publics : ils priment sur la personne.
-- nom : complet si visible ; nom_court : prénom + initiale (nom masqué, utilisé dans Locaux).
CREATE OR REPLACE FUNCTION public.interlocuteurs_conversations(p_conversation_ids uuid[])
RETURNS TABLE(conversation_id uuid, user_id uuid, nom text, nom_court text, avatar_url text,
              entreprise text, logo_entreprise text, boutique text, logo_boutique text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
  SELECT c.id, p.id,
    CASE WHEN v.visible THEN NULLIF(btrim(p.full_name), '') ELSE n.court END,
    n.court,
    CASE WHEN v.visible THEN p.avatar_url END,
    r.company_name, r.logo_url, s.nom, s.logo_photo
  FROM public.conversations c
  JOIN public.profiles p
    ON p.id = CASE WHEN c.user_1_id = auth.uid() THEN c.user_2_id ELSE c.user_1_id END
  CROSS JOIN LATERAL (
    SELECT p.is_public IS TRUE OR EXISTS (
      SELECT 1 FROM public.messages m WHERE m.sender_id = p.id AND m.receiver_id = auth.uid()
    ) AS visible
  ) v
  CROSS JOIN LATERAL (
    SELECT NULLIF(btrim(split_part(btrim(p.full_name), ' ', 1)
      || CASE WHEN position(' ' IN btrim(p.full_name)) > 0
              THEN ' ' || upper(left(btrim(substring(btrim(p.full_name) FROM position(' ' IN btrim(p.full_name)) + 1)), 1)) || '.'
              ELSE '' END), '') AS court
  ) n
  LEFT JOIN LATERAL (
    SELECT NULLIF(btrim(company_name), '') AS company_name, logo_url
    FROM public.recruiter_profiles
    -- Recruteur premium seulement : vérifié, pas administrateur, formule payante active.
    WHERE recruiter_profiles.user_id = p.id
      AND public.publieur_recoit_les_candidatures(p.id)
      AND EXISTS (SELECT 1 FROM public.recruiter_plans f WHERE f.user_id = p.id AND f.active)
    LIMIT 1
  ) r ON true
  LEFT JOIN LATERAL (
    SELECT marketplace_stores.nom, logo_photo FROM public.marketplace_stores
    WHERE owner_id = p.id AND actif = true ORDER BY created_at DESC LIMIT 1
  ) s ON true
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
