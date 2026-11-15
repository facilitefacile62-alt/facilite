-- Profil Locaux (mise en page façon TikTok) : une couverture et une photo de profil PAR COMPTE, propres à Locaux.
--
-- Le profil de Locaux est séparé de celui de Facilité (profiles.cover_url / avatar_url restent ceux de Facilité, voir 814b94e8) : deux colonnes en plus gardent le CHEMIN des images
-- de Locaux dans les buckets privés « covers » et « avatars » (mêmes policies : chacun écrit dans son propre dossier). Une seule couverture et une seule photo par compte :
-- toujours le même nom de fichier ({id}/locaux-cover.jpg et {id}/locaux-avatar.jpg), remplacé à chaque changement.
--
-- Aucune écriture directe (invariant 1) : les colonnes ne se modifient que par definir_image_profil_locaux, qui vérifie que le chemin est bien celui du dossier de l'appelant.
-- Tant que cette migration n'est pas appliquée, l'application ne propose pas de changer l'image d'un visiteur (la ligne du profil n'a pas ces colonnes).

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS locaux_cover_url TEXT CHECK (locaux_cover_url IS NULL OR char_length(locaux_cover_url) <= 300),
  ADD COLUMN IF NOT EXISTS locaux_avatar_url TEXT CHECK (locaux_avatar_url IS NULL OR char_length(locaux_avatar_url) <= 300);

CREATE OR REPLACE FUNCTION public.definir_image_profil_locaux(p_type TEXT, p_chemin TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_moi UUID := auth.uid();
BEGIN
  IF v_moi IS NULL THEN
    RAISE EXCEPTION 'Connexion requise.';
  END IF;
  IF p_type IS NULL OR p_type NOT IN ('cover', 'avatar') THEN
    RAISE EXCEPTION 'Type d''image invalide.';
  END IF;
  IF p_chemin IS NOT NULL AND p_chemin <> v_moi::text || '/locaux-' || p_type || '.jpg' THEN
    RAISE EXCEPTION 'Image invalide.';
  END IF;

  IF p_type = 'cover' THEN
    UPDATE public.profiles SET locaux_cover_url = p_chemin WHERE id = v_moi;
  ELSE
    UPDATE public.profiles SET locaux_avatar_url = p_chemin WHERE id = v_moi;
  END IF;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profil introuvable.';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.definir_image_profil_locaux(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.definir_image_profil_locaux(TEXT, TEXT) TO authenticated;
