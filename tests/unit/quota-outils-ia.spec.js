const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Décision du 11/12/2026 : les outils IA payants (écriture magique de CV et de lettres, remplissage automatique du créateur de CV, scan et amélioration
 * d'articles de la boutique) sont limités à 3 utilisations par jour et par compte, avec un compteur SÉPARÉ. L'import et le scan de CV restent gratuits
 * (compteur ordinaire de 40 par jour) ; l'assistant vocal, qui est une aide, reçoit lui aussi le compteur ordinaire.
 */
const racine = path.join(__dirname, "../..");
const lire = (p) => fs.readFileSync(path.join(racine, p), "utf8").replace(/\r\n/g, "\n");
// Le vrai client Supabase ne se charge pas dans le processus de test (module de l'authentification, « Unexpected module status 3 ») et n'a rien à faire ici :
// on le remplace par une fonction qui échoue si elle est appelée, et chaque test injecte son faux client.
const cheminAdmin = require.resolve("../../src/lib/supabaseAdmin.js");
require.cache[cheminAdmin] = {
  id: cheminAdmin,
  filename: cheminAdmin,
  loaded: true,
  exports: {
    getSupabaseAdmin() {
      throw new Error("getSupabaseAdmin ne doit pas être appelé : un faux client est injecté");
    },
  },
};
const lib = () => import("../../src/lib/aiQuota.js");

/** Faux client Supabase : mémorise l'appel et renvoie la réponse programmée. */
function fauxAdmin(reponse) {
  const appels = [];
  return {
    appels,
    rpc: async (nom, args) => {
      appels.push({ nom, args });
      if (reponse instanceof Error) throw reponse;
      return reponse;
    },
  };
}

test.describe("compteur des outils IA payants : 3 par jour et par compte", () => {
  test("le plafond est de 3 et le compteur appelé est le compteur SÉPARÉ (pas celui des 40 d'import)", async () => {
    const { checkAiOutilQuota, OUTILS_IA_QUOTA_JOUR } = await lib();
    expect(OUTILS_IA_QUOTA_JOUR).toBe(3);
    const admin = fauxAdmin({ data: true, error: null });
    expect(await checkAiOutilQuota("u-1", admin)).toBe(true);
    expect(admin.appels).toEqual([{ nom: "increment_ai_outil_usage", args: { p_user_id: "u-1", p_max_daily: 3 } }]);
  });

  test("la 4e utilisation (réponse « faux » du compteur) est refusée", async () => {
    const { checkAiOutilQuota } = await lib();
    expect(await checkAiOutilQuota("u-1", fauxAdmin({ data: false, error: null }))).toBe(false);
    // Toute réponse autre que « vrai » est un refus (jamais un laisser-passer par défaut).
    expect(await checkAiOutilQuota("u-1", fauxAdmin({ data: null, error: null }))).toBe(false);
  });

  test("compteur indisponible (erreur de la base ou exception réseau) : on laisse passer, comme le compteur ordinaire", async () => {
    const { checkAiOutilQuota } = await lib();
    const sauve = console.error;
    console.error = () => {};
    try {
      expect(await checkAiOutilQuota("u-1", fauxAdmin({ data: null, error: { message: "boom" } }))).toBe(true);
      expect(await checkAiOutilQuota("u-1", fauxAdmin(new Error("réseau")))).toBe(true);
    } finally {
      console.error = sauve;
    }
  });

  test("limite atteinte : réponse 429 lisible, texte neutre, lue par `error` comme par `message`", async () => {
    const { refuserSiQuotaOutilsIaAtteint, MESSAGE_QUOTA_OUTILS_IA } = await lib();
    expect(await refuserSiQuotaOutilsIaAtteint("u-1", fauxAdmin({ data: true, error: null }))).toBeNull();
    const reponse = await refuserSiQuotaOutilsIaAtteint("u-1", fauxAdmin({ data: false, error: null }));
    expect(reponse.status).toBe(429);
    const corps = await reponse.json();
    expect(corps.success).toBe(false);
    expect(corps.error).toBe(MESSAGE_QUOTA_OUTILS_IA);
    expect(corps.message).toBe(MESSAGE_QUOTA_OUTILS_IA);
    expect(corps.code).toBe("quota_outils_ia");
  });

  test("le message ne parle ni de jetons, ni de prix, ni d'un autre endroit où continuer (règle anti-steering)", async () => {
    const { MESSAGE_QUOTA_OUTILS_IA } = await lib();
    expect(MESSAGE_QUOTA_OUTILS_IA).toBe("Vous avez atteint la limite de 3 utilisations par jour des outils IA. Réessayez demain.");
    expect(MESSAGE_QUOTA_OUTILS_IA).not.toMatch(/jeton|prix|FCFA|payer|acheter|site|web|navigateur|ailleurs|abonnement|premium/i);
  });

  test("le compteur ordinaire (40 par jour) n'a pas changé", async () => {
    const { AI_DAILY_QUOTA } = await lib();
    expect(AI_DAILY_QUOTA).toBe(40);
  });
});

test.describe("les routes", () => {
  const AVEC_QUOTA_PAYANT = [
    { fichier: "src/app/api/magique/route.js", avant: "const texteNettoye = texte.trim();", apres: "const systemPrompt =" },
    { fichier: "src/app/api/nlp/route.js", avant: "rawText = texteBrut.trim();", apres: "const defaultInstruction" },
    { fichier: "src/app/api/marketplace/optimize-product/route.js", avant: "Veuillez renseigner au moins un mot-clé ou titre d'article.", apres: "const systemPrompt =" },
  ];

  for (const { fichier, avant, apres } of AVEC_QUOTA_PAYANT) {
    test(`${fichier} : quota compté APRÈS l'authentification et la validation, AVANT l'appel IA`, () => {
      const r = lire(fichier);
      expect((r.match(/refuserSiQuotaOutilsIaAtteint\(user\.id\)/g) || []).length).toBe(1);
      expect(r).toMatch(/import \{ refuserSiQuotaOutilsIaAtteint \} from ['"]@\/lib\/aiQuota['"];/);
      const iAuth = r.indexOf("requireUser(req)");
      const iValide = r.indexOf(avant);
      const iQuota = r.indexOf("refuserSiQuotaOutilsIaAtteint(user.id)");
      const iIa = r.indexOf(apres, iQuota);
      expect(iAuth).toBeGreaterThan(-1);
      expect(iValide).toBeGreaterThan(iAuth);
      expect(iQuota).toBeGreaterThan(iValide);
      expect(iIa).toBeGreaterThan(iQuota);
      expect(r).toContain("if (quotaOutilsIa) return quotaOutilsIa;");
    });
  }

  test("scan-product : connexion obligatoire, puis quota de 3 par jour compté après la validation de l'image et avant l'analyse", () => {
    const r = lire("src/app/api/marketplace/scan-product/route.js");
    // Plus d'authentification facultative : aucun « if (utilisateurId) », aucune lecture manuelle de l'en-tête.
    expect(r).not.toContain("utilisateurId");
    expect(r).not.toMatch(/startsWith\("Bearer "\)/);
    const iAuth = r.indexOf("await requireUser(req)");
    const iImage = r.indexOf("Veuillez fournir une image de produit à analyser.");
    const iQuota = r.indexOf("refuserSiQuotaOutilsIaAtteint(user.id)");
    const iAnalyse = r.indexOf("analyserAvecGeminiVision(base64Image, mimeType, indiceTexte)");
    expect(iAuth).toBeGreaterThan(-1);
    expect(iImage).toBeGreaterThan(iAuth);
    expect(iQuota).toBeGreaterThan(iImage);
    expect(iAnalyse).toBeGreaterThan(iQuota);
    expect(r).toContain("if (authError) return authError;");
    expect(r).toContain("if (quotaOutilsIa) return quotaOutilsIa;");
    expect((r.match(/refuserSiQuotaOutilsIaAtteint\(/g) || []).length).toBe(1);
  });

  test("l'import et le scan de CV restent gratuits : aucune de ces routes n'a la limite de 3 par jour", () => {
    for (const f of ["src/app/api/parse-document/route.js", "src/app/api/process-resume/route.js", "src/app/api/documents/classify/route.js", "src/app/api/voice-assistant/route.js"]) {
      expect(lire(f)).not.toContain("refuserSiQuotaOutilsIaAtteint");
      expect(lire(f)).not.toContain("checkAiOutilQuota");
    }
    for (const f of ["src/app/api/parse-document/route.js", "src/app/api/process-resume/route.js"]) {
      expect(lire(f)).toContain("checkAiQuota(");
    }
  });

  test("documents/classify (import de CV) : compteur ordinaire de 40 par jour, et limite atteinte = repli sur l'heuristique, jamais un échec", () => {
    const r = lire("src/app/api/documents/classify/route.js");
    expect(r).toContain('import { checkAiQuota } from "@/lib/aiQuota";');
    expect(r).toContain("let aiResult = (await checkAiQuota(user.id)) ? await classifyWithAI(extractedText, file.name) : null;");
    // La suite du code classe déjà par heuristique quand l'IA ne donne rien.
    expect(r).toMatch(/if \(!docType\) \{\s*docType = classifyWithHeuristics\(/);
  });

  test("voice-assistant : compteur ordinaire de 40 par jour (plus aucun plafond quotidien avant), 429 lisible", () => {
    const r = lire("src/app/api/voice-assistant/route.js");
    expect(r).toContain("import { checkAiQuota } from '@/lib/aiQuota';");
    expect(r).toContain("if (!(await checkAiQuota(user.id))) {");
    expect(r).toMatch(/limite quotidienne d'utilisation de l'assistant[^"]*"\s*\}, \{ status: 429 \}/);
    // après la validation du message, avant le moindre appel IA ou synthèse
    expect(r.indexOf("checkAiQuota(user.id)")).toBeGreaterThan(r.indexOf('error: "Message invalide"'));
    expect(r.indexOf("checkAiQuota(user.id)")).toBeLessThan(r.indexOf("synthesizeSpeech(summaryText"));
  });

  test("l'aperçu « candidats à fort potentiel » (aucun appel IA) n'est pas limité", () => {
    const r = lire("src/app/api/recruteur/offres/[id]/candidats-potentiels/route.js");
    expect(r).not.toContain("refuserSiQuotaOutilsIaAtteint");
    expect(r).not.toContain("checkAiOutilQuota");
  });
});

test.describe("la migration (fichier seul, non appliquée)", () => {
  const sql = lire("supabase/migrations/20261211140000_quota_outils_ia_payants.sql");

  test("table propre, RLS fermée à tous, fonction réservée au serveur", () => {
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS public.ai_outils_usage_daily");
    expect(sql).toContain("PRIMARY KEY (user_id, usage_date)");
    expect(sql).toContain("ALTER TABLE public.ai_outils_usage_daily ENABLE ROW LEVEL SECURITY;");
    expect(sql).toContain('CREATE POLICY "Deny public access" ON public.ai_outils_usage_daily FOR ALL TO PUBLIC USING (false);');
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.increment_ai_outil_usage(UUID, INT) FROM PUBLIC, anon, authenticated;");
    expect(sql).toContain("GRANT EXECUTE ON FUNCTION public.increment_ai_outil_usage(UUID, INT) TO service_role;");
  });

  test("fonction atomique (une seule instruction conditionnelle), SECURITY DEFINER à search_path vide", () => {
    expect(sql).toContain("SECURITY DEFINER");
    expect(sql).toContain("SET search_path = ''");
    expect(sql).toMatch(/ON CONFLICT \(user_id, usage_date\) DO UPDATE\s+SET call_count = public\.ai_outils_usage_daily\.call_count \+ 1\s+WHERE public\.ai_outils_usage_daily\.call_count < p_max_daily;/);
    // le plafond n'est pas figé dans la base
    expect(sql).not.toMatch(/call_count\s*<\s*3\b/);
  });

  test("elle ne touche ni au compteur ordinaire ni à aucune autre table", () => {
    expect(sql).not.toMatch(/ALTER TABLE public\.ai_usage_daily/);
    expect(sql).not.toMatch(/(?:DROP|ALTER) FUNCTION public\.increment_ai_usage\b/);
    const sansCommentaires = sql.replace(/--.*$/gm, "");
    expect(sansCommentaires).not.toMatch(/\b(?:DELETE FROM|TRUNCATE|UPDATE\s+public\.)/i);
  });
});
