const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Suppression de compte, côté application : la demande se fait sur la page du site ; l'application confirme, se déconnecte,
 * et propose d'annuler à la connexion suivante.
 */
const racine = path.join(__dirname, "../..");
const lire = (p) => fs.readFileSync(path.join(racine, p), "utf8").replace(/\r\n/g, "\n");
const logique = () => require("../../mobile/src/lib/suppressionCompte");

test.describe("Suppression de compte dans l'application", () => {
  test("seul le message de la page de suppression est lu, et la date est lisible", () => {
    const { lirePrevueLe, dateCourte, MESSAGE_APP_SUPPRESSION } = logique();
    expect(lirePrevueLe(JSON.stringify({ type: MESSAGE_APP_SUPPRESSION, prevueLe: "2027-01-11T10:00:00Z" }))).toBe("2027-01-11T10:00:00Z");
    for (const autre of ["", "ok", "{", "null", JSON.stringify({ type: "autre", prevueLe: "x" }), JSON.stringify({ type: MESSAGE_APP_SUPPRESSION })]) {
      expect(lirePrevueLe(autre)).toBeNull();
    }
    expect(dateCourte("2027-01-11T10:00:00Z")).toBe("11/01/2027");
    expect(dateCourte("faux")).toBe("");
  });

  test("la page web n'est écoutée que pour la suppression, depuis notre site, puis l'application se déconnecte", () => {
    const w = lire("mobile/src/app/web/[cle].tsx");
    expect(w).toContain("onMessage={cle === 'suppression-compte' ? surMessageSuppression : undefined}");
    expect(w).toContain("e.nativeEvent.url.startsWith(SITE_URL) ? lirePrevueLe(e.nativeEvent.data) : null");
    expect(w).toContain("void signOut();");
  });

  test("à la connexion, l'avis propose d'annuler ; il lit le profil de la base, pas la copie du téléphone", () => {
    const a = lire("mobile/src/components/AvisSuppressionPrevue.tsx");
    expect(a).toContain("supabase.rpc('cancel_own_account_deletion')");
    expect(a).toContain("profilChargePour === id");
    expect(lire("mobile/src/app/_layout.tsx")).toContain("<AvisSuppressionPrevue />");
  });
});
