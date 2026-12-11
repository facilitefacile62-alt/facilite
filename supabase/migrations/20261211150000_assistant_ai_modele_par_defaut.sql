-- Le défaut de la colonne `assistant_ai_config.selected_model` (créée par 20260821130000_assistant_ai_studio.sql) était 'deepseek-chat', un ancien alias que DeepSeek
-- a annoncé arrêté le 24/07/2026 (il n'est plus dans la liste des modèles de l'API ; vérifié le 11/12/2026 : il répond encore, servi par 'deepseek-flash').
-- Le défaut devient le nom actuel, 'deepseek-flash'.
--
-- Aucune donnée n'est modifiée : l'unique ligne (id = 1) vaut déjà 'gemini-3.6-flash' (le serveur l'impose à chaque enregistrement, voir
-- src/app/api/admin/ai-studio/route.js), donc ce défaut ne s'applique à aucune ligne existante — il ne servirait qu'à une insertion sans valeur.
--
-- Retour en arrière : ALTER TABLE public.assistant_ai_config ALTER COLUMN selected_model SET DEFAULT 'deepseek-chat';

ALTER TABLE public.assistant_ai_config ALTER COLUMN selected_model SET DEFAULT 'deepseek-flash';
