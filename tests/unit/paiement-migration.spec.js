const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Migration 20261228230000 (commandes de paiement FStore) : contrôles statiques du SQL, SANS le jouer.
 * Ils garantissent que le code et la migration disent la même chose (colonnes, statuts, transitions) et que les tables restent
 * fermées aux applications. La migration n'est appliquée qu'après un « go migration » écrit.
 */
const lire = (p) => fs.readFileSync(path.join(__dirname, "../..", p), "utf8");
const MIGRATION = "supabase/migrations/20261228230000_commandes_paiement.sql";
const RETOUR = "supabase/retours_arriere/20261228230000_commandes_paiement.sql";
const sansCommentaires = (sql) => sql.replace(/--.*$/gm, "");

test.describe("migration commandes_paiement : forme et sécurité", () => {
  const sql = sansCommentaires(lire(MIGRATION));

  test("deux tables neuves, RLS active, aucune policy, aucun droit pour les applications", () => {
    for (const table of ["commandes_paiement", "commandes_paiement_evenements", "paiement_reglages_frais"]) {
      expect(sql).toMatch(new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${table}\\b`));
      expect(sql).toMatch(new RegExp(`ALTER TABLE public\\.${table} ENABLE ROW LEVEL SECURITY`));
      expect(sql).toMatch(new RegExp(`REVOKE ALL ON public\\.${table} FROM PUBLIC, anon, authenticated`));
      expect(sql).toMatch(new RegExp(`GRANT ALL ON public\\.${table} TO service_role`));
    }
    expect(sql).not.toMatch(/CREATE POLICY/i);
    expect(sql).not.toMatch(/GRANT[^;]*\bTO\b[^;]*\b(anon|authenticated|PUBLIC)\b/i);
  });

  test("additive : aucune table existante n'est modifiée ni supprimée", () => {
    expect(sql).not.toMatch(/ALTER TABLE public\.(?!commandes_paiement\b|commandes_paiement_evenements\b|paiement_reglages_frais\b)/i);
    expect(sql).not.toMatch(/\b(DROP TABLE|TRUNCATE|DELETE FROM|UPDATE public\.)/i);
    expect(sql).not.toMatch(/\bDROP (COLUMN|CONSTRAINT)\b/i);
  });

  test("montant et devise : XOF seulement, total = montant + frais, montant strictement positif", () => {
    expect(sql).toMatch(/devise TEXT NOT NULL DEFAULT 'XOF' CHECK \(devise = 'XOF'\)/);
    expect(sql).toMatch(/montant_xof INTEGER NOT NULL CHECK \(montant_xof > 0\)/);
    expect(sql).toMatch(/frais_xof INTEGER NOT NULL DEFAULT 0 CHECK \(frais_xof >= 0\)/);
    expect(sql).toMatch(/CHECK \(total_xof = montant_xof \+ frais_xof\)/);
  });

  test("un même transactionId du fournisseur ne peut payer qu'une commande ; le journal déduplique par clé d'idempotence", () => {
    expect(sql).toMatch(/CREATE UNIQUE INDEX IF NOT EXISTS commandes_paiement_transaction_unique\s+ON public\.commandes_paiement \(fournisseur, transaction_fournisseur_id\)\s+WHERE transaction_fournisseur_id IS NOT NULL/);
    expect(sql).toMatch(/idempotency_key TEXT NOT NULL UNIQUE/);
  });

  test("le compte supprimé détache la commande (SET NULL) : la comptabilité est conservée", () => {
    expect(sql).toMatch(/user_id UUID REFERENCES auth\.users\(id\) ON DELETE SET NULL/);
  });

  test("le déclencheur de garde a un chemin de recherche figé, n'est pas SECURITY DEFINER et n'est exécutable par personne", () => {
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\.commandes_paiement_garde\(\)[\s\S]*?SET search_path = ''/);
    expect(sql).not.toMatch(/SECURITY DEFINER/i);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.commandes_paiement_garde\(\) FROM PUBLIC, anon, authenticated/);
    expect(sql).toMatch(/CREATE TRIGGER commandes_paiement_garde\s+BEFORE UPDATE ON public\.commandes_paiement/);
  });
});

test.describe("migration commandes_paiement : accord avec le code", () => {
  const sql = sansCommentaires(lire(MIGRATION));

  test("chaque colonne que le code lit ou écrit existe dans la migration", () => {
    const code = lire("src/lib/paiement/commandes.js");
    const colonnesCommande = ["id", "user_id", "service_id", "service_libelle", "montant_xof", "frais_xof", "total_xof", "devise", "fournisseur", "statut", "details",
      "callback_token_hash", "reference_fournisseur", "transaction_fournisseur_id", "expire_le", "paye_le", "livraison_statut", "created_at", "updated_at"];
    for (const colonne of colonnesCommande) {
      expect(code, `le code n'utilise plus ${colonne}`).toContain(colonne);
      expect(sql, `la migration n'a pas ${colonne}`).toMatch(new RegExp(`\\b${colonne}\\b`));
    }
    for (const colonne of ["idempotency_key", "commande_id", "fournisseur", "transaction_fournisseur_id", "status", "orange_transaction_id", "reference", "raw_payload"]) {
      expect(sql, `le journal n'a pas ${colonne}`).toMatch(new RegExp(`\\b${colonne}\\b`));
    }
    expect(code).toContain('TABLE_COMMANDES = "commandes_paiement"');
    expect(code).toContain('TABLE_JOURNAL = "commandes_paiement_evenements"');
  });

  test("les statuts de la base sont exactement ceux du code", async () => {
    const { TOUS_LES_STATUTS } = await import("../../src/lib/paiement/statuts.js");
    const liste = sql.match(/statut TEXT NOT NULL DEFAULT 'creee' CHECK \(statut IN \(([^)]*)\)\)/)[1].match(/'([a-z_]+)'/g).map((x) => x.replace(/'/g, ""));
    expect(liste).toEqual(TOUS_LES_STATUTS);
    const livraison = sql.match(/livraison_statut TEXT CHECK \(livraison_statut IS NULL OR livraison_statut IN \(([^)]*)\)\)/)[1].match(/'([a-z_]+)'/g).map((x) => x.replace(/'/g, ""));
    const { LIVRAISON } = await import("../../src/lib/paiement/statuts.js");
    expect(livraison).toEqual(Object.values(LIVRAISON));
  });

  test("les transitions du déclencheur sont exactement celles de statuts.js", async () => {
    const { transitionAutorisee, TOUS_LES_STATUTS } = await import("../../src/lib/paiement/statuts.js");
    const corps = sql.match(/IF NEW\.statut IS DISTINCT FROM OLD\.statut AND NOT \(([\s\S]*?)\) THEN\s+RAISE EXCEPTION 'transition_interdite'/)[1];
    const paires = new Set();
    for (const [, de, vers] of corps.matchAll(/OLD\.statut (?:=|IN) (\([^)]*\)|'[a-z_]+') AND NEW\.statut (?:=|IN) (\([^)]*\)|'[a-z_]+')/g).map((m) => [m[0], m[1], m[2]])) {
      const lister = (t) => t.match(/'([a-z_]+)'/g).map((x) => x.replace(/'/g, ""));
      for (const a of lister(de)) for (const b of lister(vers)) paires.add(`${a}>${b}`);
    }
    const attendues = new Set();
    for (const a of TOUS_LES_STATUTS) for (const b of TOUS_LES_STATUTS) if (a !== b && transitionAutorisee(a, b)) attendues.add(`${a}>${b}`);
    expect([...paires].sort()).toEqual([...attendues].sort());
  });

  test("le retour arrière supprime les deux tables, le déclencheur et la fonction, dans le bon ordre", () => {
    const retour = sansCommentaires(lire(RETOUR));
    const ordre = ["DROP TABLE IF EXISTS public.paiement_reglages_frais", "DROP TABLE IF EXISTS public.commandes_paiement_evenements", "DROP TRIGGER IF EXISTS commandes_paiement_garde", "DROP FUNCTION IF EXISTS public.commandes_paiement_garde()", "DROP TABLE IF EXISTS public.commandes_paiement;"];
    let position = -1;
    for (const instruction of ordre) {
      const suivante = retour.indexOf(instruction);
      expect(suivante, instruction).toBeGreaterThan(position);
      position = suivante;
    }
    expect(retour).not.toMatch(/auth\.|jetons|formation|marketplace/i);
  });
});
