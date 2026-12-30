-- RETOUR ARRIÈRE de 20261228230000_commandes_paiement.sql (à n'utiliser qu'en cas de problème).
--
-- AVANT de l'exécuter, compter ce qu'il contient (deux commandes payées, c'est de l'argent encaissé : à conserver ailleurs) :
--   SELECT statut, count(*) FROM public.commandes_paiement GROUP BY statut ORDER BY 1;
-- Si des commandes « payee » existent, les exporter d'abord (sauvegarde de la base), puis seulement ensuite supprimer.
--
-- Le site fonctionne sans ces tables : l'interrupteur PAIEMENT_FSTORE_ACTIF éteint (valeur par défaut) cache tout le parcours FStore, et rien
-- d'autre ne les lit. Les jetons, la formation CV et le Marketplace ne sont pas touchés.
--
-- Ordre : réglages de frais, journal (dépend de la commande), puis déclencheur et fonction, puis la table des commandes.

DROP TABLE IF EXISTS public.paiement_reglages_frais;
DROP TABLE IF EXISTS public.commandes_paiement_evenements;
DROP TRIGGER IF EXISTS commandes_paiement_garde ON public.commandes_paiement;
DROP FUNCTION IF EXISTS public.commandes_paiement_garde();
DROP TABLE IF EXISTS public.commandes_paiement;
