UPDATE public.stories
SET message_whatsapp = replace(message_whatsapp,
  'https://ffacilite.com/media/modeles-documents/',
  'https://ocfhzwwjvljintabxxlg.supabase.co/storage/v1/object/public/modeles-documents/')
WHERE message_whatsapp LIKE '%https://ffacilite.com/media/modeles-documents/%';
