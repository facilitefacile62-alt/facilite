-- Retour arrière de 20261207100000_formules_recruteurs.sql.
-- ATTENTION : les formules actives et l'historique des demandes sont SUPPRIMÉS. À lancer APRÈS le retour arrière de 20261211100000_candidatures_formule_gratuite.sql
-- (qui dépend de recruiter_plans).

drop function if exists public.changer_formule_recruteur(uuid, text, boolean, uuid);
drop function if exists public.traiter_demande_formule_recruteur(uuid, boolean, uuid, text);
drop function if exists public.creer_demande_formule_recruteur(uuid, text);
drop table if exists public.recruiter_plan_requests;
drop table if exists public.recruiter_plans;
