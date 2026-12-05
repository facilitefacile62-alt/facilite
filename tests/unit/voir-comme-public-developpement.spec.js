const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Mode « voir comme le public » (Expo Go seulement) : un compte administrateur est traité comme un utilisateur ordinaire, donc l'iPhone en test montre les
 * mêmes éléments en pause que l'application Android. Règle pure : mobile/src/lib/featureFlagsLogique.ts (roleEffectif) ; branchement : mobile/src/lib/featureFlags.ts.
 */
const logique = () => import("../../mobile/src/lib/featureFlagsLogique.ts");
const EN_PAUSE = ["feat_app_extracteur", "feat_app_fonctionnalites", "feat_app_diagnostic_cv", "feat_app_boite_idees", "feat_app_creer_cv", "feat_app_modeles_cv", "feat_scanner_document", "feat_paiements_application", "feat_app_inscription", "nav_marketplace_livreur", "feat_marketplace_commandes"];

test.describe("voir comme le public", () => {
  test("l'administrateur voit toujours tout quand le mode est coupé (build, ou développement avec EXPO_PUBLIC_VOIR_COMME_ADMIN=1)", async () => {
    const { roleEffectif, fonctionnaliteAutorisee, PAR_DEFAUT } = await logique();
    const role = roleEffectif({ connecte: true, admin: true, recruteur: false }, false);
    expect(role).toBe("admin");
    for (const id of EN_PAUSE) expect(fonctionnaliteAutorisee(id, role, PAR_DEFAUT), id).toBe(true);
  });
  test("mode actif : l'administrateur voit exactement ce que voit un utilisateur, les fonctions en pause restent cachées", async () => {
    const { roleEffectif, fonctionnaliteAutorisee, PAR_DEFAUT } = await logique();
    const role = roleEffectif({ connecte: true, admin: true, recruteur: false }, true);
    expect(role).toBe("user");
    for (const id of EN_PAUSE) expect(fonctionnaliteAutorisee(id, role, PAR_DEFAUT), id).toBe(false);
    const utilisateur = roleEffectif({ connecte: true, admin: false, recruteur: false }, true);
    for (const id of Object.keys(PAR_DEFAUT)) expect(fonctionnaliteAutorisee(id, role, PAR_DEFAUT), id).toBe(fonctionnaliteAutorisee(id, utilisateur, PAR_DEFAUT));
  });
  test("le mode ne change rien pour les autres rôles", async () => {
    const { roleEffectif } = await logique();
    for (const mode of [true, false]) {
      expect(roleEffectif({ connecte: false, admin: false, recruteur: false }, mode)).toBe("visitor");
      expect(roleEffectif({ connecte: false, admin: true, recruteur: true }, mode)).toBe("visitor");
      expect(roleEffectif({ connecte: true, admin: false, recruteur: true }, mode)).toBe("recruiter");
      expect(roleEffectif({ connecte: true, admin: false, recruteur: false }, mode)).toBe("user");
    }
  });
  test("le mode n'existe qu'en développement : __DEV__ est faux dans tout build, donc l'administrateur garde son accès complet", async () => {
    const source = fs.readFileSync(path.join(__dirname, "../../mobile/src/lib/featureFlags.ts"), "utf8");
    expect(source).toMatch(/const VOIR_COMME_PUBLIC = __DEV__ && process\.env\.EXPO_PUBLIC_VOIR_COMME_ADMIN !== '1';/);
    expect(source).toMatch(/roleEffectif\(\{ connecte: !!user, admin: isAdmin, recruteur: isRecruiter \}, VOIR_COMME_PUBLIC\)/);
  });
});
