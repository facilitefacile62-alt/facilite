-- Message enregistré d'une story : adresse du stockage remplacée par ffacilite.com/media/… (rien d'autre ; « actif » n'est pas touché).
-- À APPLIQUER seulement APRÈS le déploiement de /media. Retour arrière : supabase/retours_arriere/20261230100000_story_message_adresse_publique.sql
UPDATE public.stories
SET message_whatsapp = replace(message_whatsapp,
  'https://ocfhzwwjvljintabxxlg.supabase.co/storage/v1/object/public/modeles-documents/',
  'https://ffacilite.com/media/modeles-documents/')
WHERE message_whatsapp LIKE '%https://ocfhzwwjvljintabxxlg.supabase.co/storage/v1/object/public/modeles-documents/%';
