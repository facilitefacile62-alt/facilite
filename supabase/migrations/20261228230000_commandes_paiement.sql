-- Commandes de paiement des services FStore (CV, lettres, demandes, traduction) : table générique, indépendante du moyen de paiement.
-- Migration ADDITIVE : trois tables neuves et un déclencheur de garde. Rien d'existant n'est modifié (ni jetons, ni formation CV, ni Marketplace).
-- NON APPLIQUÉE tant que le propriétaire n'a pas écrit « go migration ». Retour arrière : supabase/retours_arriere/20261228230000_commandes_paiement.sql
--
-- 1) commandes_paiement : une ligne par commande. Fermée aux applications (RLS active, aucune policy, aucun droit) : lue et écrite
--    UNIQUEMENT par le serveur (rôle service). Le montant, la devise et le libellé sont posés par le serveur à partir de son catalogue,
--    jamais depuis le navigateur ; ils ne peuvent plus changer ensuite (déclencheur). Une commande ne livre qu'une fois : le passage à
--    « payee » se fait par une transition atomique, et un même transactionId du fournisseur ne peut servir qu'UNE commande (index unique).
-- 2) commandes_paiement_evenements : journal des notifications reçues (clé d'idempotence UNIQUE : un événement rejoué n'est traité qu'une fois).
-- 3) paiement_reglages_frais : règle de frais de chaque moyen de paiement (inclus dans le prix, ou ajoutés au client), modifiable par un
--    administrateur SANS redéployer. Deux lignes de départ : orange-direct (frais inclus, 0 %) et saspay (frais ajoutés, 5,25 %).
--    Les frais d'une commande sont recopiés dans la commande à sa création : changer un réglage ne touche jamais les commandes déjà faites.
--
-- Statuts : creee, en_attente, payee, echouee, annulee, remboursee. Livraison (services faits à la main) : a_livrer puis livree.

-- 1) Commandes
CREATE TABLE IF NOT EXISTS public.commandes_paiement (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Conservée pour la comptabilité même si le compte est supprimé : la commande est alors détachée de la personne (comme orders / transactions).
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  service_id TEXT NOT NULL CHECK (char_length(service_id) BETWEEN 2 AND 60),
  service_libelle TEXT NOT NULL CHECK (char_length(service_libelle) BETWEEN 2 AND 120),
  montant_xof INTEGER NOT NULL CHECK (montant_xof > 0),
  frais_xof INTEGER NOT NULL DEFAULT 0 CHECK (frais_xof >= 0),
  total_xof INTEGER NOT NULL,
  devise TEXT NOT NULL DEFAULT 'XOF' CHECK (devise = 'XOF'),
  fournisseur TEXT NOT NULL CHECK (fournisseur IN ('orange-direct', 'saspay')),
  statut TEXT NOT NULL DEFAULT 'creee' CHECK (statut IN ('creee', 'en_attente', 'payee', 'echouee', 'annulee', 'remboursee')),
  -- Précisions données par la personne (note, langues…) : objet JSON court, nettoyé par le serveur.
  details JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(details) = 'object' AND octet_length(details::text) <= 2000),
  -- Empreinte SHA-256 du jeton secret placé dans l'adresse de rappel (le jeton lui-même n'est jamais stocké).
  callback_token_hash TEXT CHECK (callback_token_hash IS NULL OR callback_token_hash ~ '^[0-9a-f]{64}$'),
  -- Référence du code de paiement chez le fournisseur (qrId) et transaction qui a payé la commande.
  reference_fournisseur TEXT,
  transaction_fournisseur_id TEXT,
  expire_le TIMESTAMPTZ,
  paye_le TIMESTAMPTZ,
  -- Livraison à la main : « a_livrer » dès que la commande est payée, « livree » quand un administrateur l'a remise.
  livraison_statut TEXT CHECK (livraison_statut IS NULL OR livraison_statut IN ('a_livrer', 'livree')),
  livree_le TIMESTAMPTZ,
  livree_par UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  rembourse_le TIMESTAMPTZ,
  note_admin TEXT CHECK (note_admin IS NULL OR char_length(note_admin) <= 500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT commandes_paiement_total_coherent CHECK (total_xof = montant_xof + frais_xof),
  CONSTRAINT commandes_paiement_livraison_si_payee CHECK (livraison_statut IS NULL OR statut IN ('payee', 'remboursee')),
  CONSTRAINT commandes_paiement_date_paiement CHECK (statut NOT IN ('payee', 'remboursee') OR paye_le IS NOT NULL)
);

ALTER TABLE public.commandes_paiement ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.commandes_paiement FROM PUBLIC, anon, authenticated;
-- Le serveur (service_role) lit et écrit : droit explicite, car depuis le correctif DEFAULT PRIVILEGES (2026-08-07) une table neuve n'en reçoit aucun.
GRANT ALL ON public.commandes_paiement TO service_role;

-- Un même transactionId d'un fournisseur ne peut payer qu'UNE commande.
CREATE UNIQUE INDEX IF NOT EXISTS commandes_paiement_transaction_unique
  ON public.commandes_paiement (fournisseur, transaction_fournisseur_id)
  WHERE transaction_fournisseur_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS commandes_paiement_utilisateur ON public.commandes_paiement (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS commandes_paiement_ouvertes ON public.commandes_paiement (created_at DESC) WHERE statut IN ('creee', 'en_attente');
CREATE INDEX IF NOT EXISTS commandes_paiement_a_livrer ON public.commandes_paiement (paye_le DESC) WHERE livraison_statut = 'a_livrer';

-- Garde : les champs d'identité de la commande ne changent jamais, et le statut suit les transitions permises (src/lib/paiement/statuts.js).
-- user_id peut passer à NULL (suppression du compte par la clé étrangère), jamais d'une personne à une autre.
CREATE OR REPLACE FUNCTION public.commandes_paiement_garde()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $f$
BEGIN
  IF NEW.service_id IS DISTINCT FROM OLD.service_id
     OR NEW.service_libelle IS DISTINCT FROM OLD.service_libelle
     OR NEW.montant_xof IS DISTINCT FROM OLD.montant_xof
     OR NEW.frais_xof IS DISTINCT FROM OLD.frais_xof
     OR NEW.total_xof IS DISTINCT FROM OLD.total_xof
     OR NEW.devise IS DISTINCT FROM OLD.devise
     OR NEW.fournisseur IS DISTINCT FROM OLD.fournisseur
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'commande_immuable' USING ERRCODE = '23514';
  END IF;
  IF OLD.user_id IS NOT NULL AND NEW.user_id IS NOT NULL AND NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'commande_immuable' USING ERRCODE = '23514';
  END IF;
  IF NEW.statut IS DISTINCT FROM OLD.statut AND NOT (
       (OLD.statut = 'creee' AND NEW.statut IN ('en_attente', 'payee', 'echouee', 'annulee'))
    OR (OLD.statut = 'en_attente' AND NEW.statut IN ('payee', 'echouee', 'annulee'))
    OR (OLD.statut IN ('echouee', 'annulee') AND NEW.statut = 'payee')
    OR (OLD.statut = 'payee' AND NEW.statut = 'remboursee')
  ) THEN
    RAISE EXCEPTION 'transition_interdite' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$f$;
REVOKE ALL ON FUNCTION public.commandes_paiement_garde() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS commandes_paiement_garde ON public.commandes_paiement;
CREATE TRIGGER commandes_paiement_garde
  BEFORE UPDATE ON public.commandes_paiement
  FOR EACH ROW EXECUTE FUNCTION public.commandes_paiement_garde();

-- 2) Journal des notifications (même forme que orange_money_webhook_events ; clé d'idempotence UNIQUE = déduplication réelle)
CREATE TABLE IF NOT EXISTS public.commandes_paiement_evenements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key TEXT NOT NULL UNIQUE,
  commande_id UUID REFERENCES public.commandes_paiement(id) ON DELETE CASCADE,
  -- Moyen de paiement qui a envoyé la notification et sa transaction (colonne neutre ; orange_transaction_id garde le nom du traitement Orange commun).
  fournisseur TEXT,
  transaction_fournisseur_id TEXT,
  status TEXT,
  orange_transaction_id TEXT,
  reference TEXT,
  raw_payload JSONB NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS commandes_paiement_evenements_commande ON public.commandes_paiement_evenements (commande_id);
CREATE INDEX IF NOT EXISTS commandes_paiement_evenements_recu ON public.commandes_paiement_evenements (received_at DESC);

ALTER TABLE public.commandes_paiement_evenements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.commandes_paiement_evenements FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.commandes_paiement_evenements TO service_role;

-- 3) Réglages des frais par moyen de paiement
CREATE TABLE IF NOT EXISTS public.paiement_reglages_frais (
  fournisseur TEXT PRIMARY KEY CHECK (fournisseur IN ('orange-direct', 'saspay')),
  mode TEXT NOT NULL CHECK (mode IN ('inclus', 'ajoutes')),
  -- Pourcentage prélevé par le fournisseur sur le total encaissé : de 0 à 20 %, deux décimales au plus (5,25).
  pourcentage NUMERIC(5, 2) NOT NULL CHECK (pourcentage >= 0 AND pourcentage <= 20),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL
);
ALTER TABLE public.paiement_reglages_frais ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.paiement_reglages_frais FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.paiement_reglages_frais TO service_role;

INSERT INTO public.paiement_reglages_frais (fournisseur, mode, pourcentage)
VALUES ('orange-direct', 'inclus', 0), ('saspay', 'ajoutes', 5.25)
ON CONFLICT (fournisseur) DO NOTHING;
