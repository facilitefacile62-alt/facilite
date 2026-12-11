const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Règle des biens numériques (Apple 3.1.1 sur iPhone ET politique Paiements de Google Play sur Android, décision du 11/12/2026) : aucun écran de l'application ne
 * montre un prix, un bouton d'achat ou un lien de paiement pour les jetons, Premium, la formation, les modèles de CV, les PDF, les formules recruteur. Sur iPhone
 * comme sur Android, QUEL QUE SOIT l'interrupteur serveur feat_paiements_application et même pour un administrateur. Le site garde ses paiements.
 * (Le fichier garde son ancien nom « -ios » pour ne pas casser les références ; il vérifie les deux plateformes.)
 */
const logique = () => import("../../mobile/src/lib/biensNumeriquesLogique.ts");
const drapeaux = () => import("../../mobile/src/lib/featureFlagsLogique.ts");
const lire = (p) => fs.readFileSync(path.join(__dirname, "../..", p), "utf8");

const PLATEFORMES = ["ios", "android"];
const ETATS_INTERRUPTEUR = [true, false, undefined, null, "true", 1];

test.describe("règle des biens numériques : iPhone ET Android", () => {
  test("l'achat n'est JAMAIS autorisé, sur aucune plateforme, quelle que soit la valeur de l'interrupteur ; marqueur d'identité posé sur iOS ET sur Android", async () => {
    const { achatNumeriqueAutorise, marqueurAgentUtilisateur, MARQUEUR_APP_IOS } = await logique();
    for (const os of [...PLATEFORMES, "web", "windows", "", undefined]) {
      for (const ouvert of ETATS_INTERRUPTEUR) {
        expect(achatNumeriqueAutorise(os, ouvert), `${os} / ${ouvert}`).toBe(false);
      }
    }
    expect(marqueurAgentUtilisateur("ios")).toBe(MARQUEUR_APP_IOS);
    expect(marqueurAgentUtilisateur("android")).toBe("FaciliteApp/android"); // marqueur Android posé depuis le 11/12/2026 (le site s'en sert, voir marqueur-app-facilite.spec.js)
    expect(marqueurAgentUtilisateur("web")).toBeUndefined();
  });

  test("aucune exception administrateur : l'administrateur voit les interrupteurs ouverts mais l'achat reste interdit sur iPhone et sur Android", async () => {
    const { achatNumeriqueAutorise, ID_INTERRUPTEUR_PAIEMENTS } = await logique();
    const { fonctionnaliteAutorisee } = await drapeaux();
    // Même interrupteur OUVERT dans la table : un administrateur le voit ouvert, un utilisateur aussi — le verrou ne dépend ni de l'un ni de l'autre.
    const ouvert = { [ID_INTERRUPTEUR_PAIEMENTS]: { enabled: true, roles: { user: true, recruiter: true, visitor: true } } };
    expect(fonctionnaliteAutorisee(ID_INTERRUPTEUR_PAIEMENTS, "admin", ouvert)).toBe(true); // l'exception administrateur des interrupteurs existe toujours…
    expect(fonctionnaliteAutorisee(ID_INTERRUPTEUR_PAIEMENTS, "user", ouvert)).toBe(true);
    for (const os of PLATEFORMES) {
      for (const role of ["admin", "user", "recruiter", "visitor"]) {
        const valeurLue = fonctionnaliteAutorisee(ID_INTERRUPTEUR_PAIEMENTS, role, ouvert);
        expect(achatNumeriqueAutorise(os, valeurLue), `${os} / ${role}`).toBe(false); // … mais n'ouvre rien pour les biens numériques
      }
    }
    const src = lire("mobile/src/lib/biensNumeriquesLogique.ts");
    const code = src.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
    expect(code).not.toMatch(/\badmin\b|isAdmin|role/i);
    expect(code).not.toMatch(/import /); // logique PURE
    expect(code).toContain("export const achatNumeriqueAutorise = (_os: string, _interrupteurOuvert: boolean): boolean => false;");
  });

  test("pages de paiement du site (Premium, formation, facturation) bloquées sur iOS ET sur Android, interrupteur ouvert ou fermé ; les autres pages restent ouvertes", async () => {
    const { cleWebBloquee } = await logique();
    for (const cle of ["premium", "formations", "facturation"]) {
      for (const os of PLATEFORMES) {
        for (const ouvert of [true, false]) expect(cleWebBloquee(cle, os, ouvert), `${cle} / ${os} / ${ouvert}`).toBe(true);
      }
    }
    for (const cle of ["concours", "faq", "creer-cv", "profil", "recruteur", "marketplace-carte", undefined]) {
      for (const os of PLATEFORMES) {
        for (const ouvert of [true, false]) expect(cleWebBloquee(cle, os, ouvert), `${cle} / ${os} / ${ouvert}`).toBe(false);
      }
    }
  });

  test("un lien suivi dans une page du site ne mène jamais à une page de paiement de bien numérique (dont /devenir-recruteur), iPhone ET Android", async () => {
    const { navigationWebBloquee, estCheminPaiement, CHEMINS_WEB_PAIEMENT } = await logique();
    expect(CHEMINS_WEB_PAIEMENT).toContain("/devenir-recruteur");
    for (const url of [
      "https://ffacilite.com/premium",
      "https://ffacilite.com/premium?x=1#a",
      "https://ffacilite.com/formations/abc",
      "https://ffacilite.com/formation-redaction-cv",
      "https://ffacilite.com/candidat/facturation",
      "https://ffacilite.com/achat-cv/payer",
      "https://ffacilite.com/devenir-recruteur",
      "https://ffacilite.com/devenir-recruteur?formule=pro#tarifs",
      "https://ffacilite.com/devenir-recruteur/",
    ]) {
      expect(estCheminPaiement(url), url).toBe(true);
      for (const os of PLATEFORMES) {
        for (const ouvert of [true, false]) expect(navigationWebBloquee(url, os, ouvert), `${url} / ${os} / ${ouvert}`).toBe(true);
      }
    }
    for (const url of [
      "https://ffacilite.com/",
      "https://ffacilite.com/offres",
      "https://ffacilite.com/candidat/mes-cvs",
      "https://ffacilite.com/premiumx",
      "https://ffacilite.com/devenir-recruteurs",
      "https://ffacilite.com/recruteur",
      "https://ffacilite.com/marketplace",
      "https://ffacilite.com/faq?page=premium",
    ]) {
      for (const os of PLATEFORMES) expect(navigationWebBloquee(url, os, true), `${url} / ${os}`).toBe(false);
    }
  });

  test("le verrou ne vise que les biens NUMÉRIQUES : un parcours de biens physiques (commande livrée, Marketplace) ne passe pas par ces fonctions", () => {
    const logiqueSrc = lire("mobile/src/lib/biensNumeriquesLogique.ts");
    expect(logiqueSrc).toContain("NE CONCERNE PAS les biens PHYSIQUES");
    // Aucun écran de commande ou de Marketplace (paiement d'un bien physique) n'importe le verrou des biens numériques.
    for (const f of ["mobile/src/lib/commandes.ts", "mobile/src/app/marketplace/vendre/facturation.tsx"]) {
      const t = lire(f);
      if (f.endsWith("commandes.ts")) expect(t, f).not.toMatch(/biensNumeriques/);
      else expect(t, f).toContain("usePaiementsAutorises"); // la facturation de Locaux (jetons, Premium) EST un bien numérique : elle reste verrouillée
    }
  });

  test("le message neutre ne contient ni prix, ni mot d'achat, ni lien", async () => {
    const { MESSAGE_ACHAT_INDISPONIBLE } = await logique();
    expect(MESSAGE_ACHAT_INDISPONIBLE).toBe("Cette fonction n'est pas disponible sur cet appareil.");
    expect(MESSAGE_ACHAT_INDISPONIBLE).not.toMatch(/FCFA|\d|achat|payer|prix|site|http|ailleurs/i);
    const composant = lire("mobile/src/components/IndisponibleNeutre.tsx");
    expect(composant).not.toMatch(/FCFA|Linking|openURL|http|Acheter|Payer|MAXIT|Orange/);
  });

  test("écran de facturation (jetons, Premium) : message neutre ; bouton « Page de facturation » masqué", () => {
    const f = lire("mobile/src/app/marketplace/vendre/facturation.tsx");
    expect(f).toContain("achatsNumeriquesAutorises ? <FacturationContenu /> : <IndisponibleNeutre");
    const m = lire("mobile/src/app/marketplace/vendre/ma-boutique.tsx");
    expect(m).toMatch(/\{achatsNumeriquesAutorises \? \(\s*<View className="px-4 mt-3">\s*<BoutonAction\s+titre="Page de facturation"/);
  });

  test("achat de CV (aperçu et paiement) : message neutre ; onglet « Achat de CV » du Profil jamais affiché sans le verrou", () => {
    for (const f of ["mobile/src/app/mon-profil/achat-cv-apercu.tsx", "mobile/src/app/mon-profil/achat-cv-payer.tsx"]) {
      expect(lire(f), f).toMatch(/achatsNumeriquesAutorises \? <\w+Contenu \/> : <IndisponibleNeutre/);
    }
    const p = lire("mobile/src/app/(tabs)/profil.tsx");
    expect(p).toContain("...(achatsNumeriquesAutorises ? [{ id: 'achat-cv' as const");
    expect(p).toContain("onglet === 'achat-cv' && achatsNumeriquesAutorises");
  });

  test("menu : la tuile « Formation » (page payante) est masquée, les autres tuiles ne changent pas", () => {
    const s = lire("mobile/src/app/menu.tsx");
    expect(s).toMatch(/id: 'formation'[^\n]*paiementNumerique: true/);
    expect(s.match(/paiementNumerique: true/g)).toHaveLength(1);
    expect(s).toContain("(achatsNumeriquesAutorises || !tu.paiementNumerique)");
  });

  test("pages du site dans l'application : Premium et formation bloquées, aucun lien vers une page de paiement, marqueur dans l'identité du navigateur pour le reste", () => {
    const s = lire("mobile/src/app/web/[cle].tsx");
    expect(s).toContain("if (pageBloquee) return <IndisponibleNeutre />;");
    expect(s).toContain("const pageBloquee = usePageWebBloquee(cle);");
    expect(s).toContain("if (navigationBloquee(url)) return false;"); // aucun lien vers une page de paiement
    expect(s).toContain("applicationNameForUserAgent={agentUtilisateurApp}");
    const lib = lire("mobile/src/lib/biensNumeriques.ts");
    expect(lib).toContain("Platform.OS");
    expect(lib).toContain("useFonctionnalite(ID_INTERRUPTEUR_PAIEMENTS)");
    expect(lib).toContain("JAMAIS (iPhone, Android, administrateur compris)");
  });
});

test.describe("interrupteur feat_paiements_application", () => {
  test("fermé par défaut dans l'application (aussi tant que la table est illisible)", () => {
    expect(lire("mobile/src/lib/featureFlagsLogique.ts")).toContain("feat_paiements_application: coupe(),");
  });
  test("tous les écrans de paiement lisent l'interrupteur par le même hook (aucun écran ne garde l'ancienne constante)", () => {
    for (const f of ["mobile/src/app/(tabs)/profil.tsx", "mobile/src/app/menu.tsx", "mobile/src/app/marketplace/vendre/facturation.tsx", "mobile/src/app/marketplace/vendre/ma-boutique.tsx", "mobile/src/app/mon-profil/achat-cv-apercu.tsx", "mobile/src/app/mon-profil/achat-cv-payer.tsx"]) {
      const t = lire(f);
      expect(t, f).toContain("const achatsNumeriquesAutorises = usePaiementsAutorises();");
      expect(t, f).not.toMatch(/import \{ achatsNumeriquesAutorises \}/);
    }
    expect(lire("mobile/src/lib/biensNumeriques.ts")).not.toContain("export const achatsNumeriquesAutorises");
  });
  test("migration : onze lignes fermées propres à l'application, retour arrière présent, rien d'autre ; les interrupteurs partagés avec le site ne sont pas touchés", () => {
    const IDS = [
      "feat_paiements_application", "feat_scanner_document", "feat_app_extracteur", "feat_app_fonctionnalites", "feat_app_diagnostic_cv", "feat_app_boite_idees",
      "feat_app_creer_cv", "feat_app_modeles_cv", "feat_app_inscription", "feat_app_mot_de_passe_oublie", "feat_app_connexion_sans_mot_de_passe",
    ];
    const m = lire("supabase/migrations/20261026100000_interrupteurs_application_play_store.sql");
    const sql = m.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
    for (const id of IDS) expect(sql).toMatch(new RegExp(`\\('${id}', 'branch_candidat', '[^\\n]+', NULL, FALSE, '\\{"user": true, "visitor": true, "recruiter": true\\}'::jsonb\\)`));
    expect(sql.match(/FALSE/g)).toHaveLength(IDS.length);
    expect(sql).not.toMatch(/\bTRUE\b/);
    expect(sql).toContain("ON CONFLICT (id) DO NOTHING");
    expect(sql).not.toMatch(/\b(DROP|DELETE|UPDATE|ALTER|CREATE|GRANT|REVOKE)\b\s/);
    expect(sql).not.toMatch(/'nav_extracteur'|'nav_plus_fonctionnalites'|'feat_diagnostic_cv'|'nav_plus_boite_idees'/);
    const r = lire("docs/rollbacks/20261026100000_interrupteurs_application_play_store.down.sql");
    for (const id of IDS) expect(r).toContain(`'${id}'`);
  });
});
