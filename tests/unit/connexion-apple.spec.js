const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Connexion iPhone : « Continuer avec Apple » est obligatoire dès que l'application propose « Continuer avec Google » (règle de l'App Store).
 * Le bouton est le bouton officiel d'Apple, affiché seulement sur iPhone, présent partout où Google l'est, et la connexion passe par un jeton d'identité + nonce.
 */
const messages = () => import("../../mobile/src/lib/connexionApplicationLogique.ts");
const lire = (p) => fs.readFileSync(path.join(__dirname, "../..", p), "utf8").replace(/\r\n/g, "\n");

test.describe("messages d'erreur Apple : français, neutres", () => {
  test("nos messages connus sont affichés, tout autre texte devient un message générique", async () => {
    const { messageErreurApple, MESSAGE_APPLE_ECHEC } = await messages();
    expect(messageErreurApple(new Error("Réponse Apple incomplète."))).toBe("Réponse Apple incomplète.");
    expect(messageErreurApple(new Error("Invalid nonce: token rejected by supabase"))).toBe(MESSAGE_APPLE_ECHEC);
    expect(messageErreurApple("boom")).toBe(MESSAGE_APPLE_ECHEC);
    expect(messageErreurApple(undefined)).toBe(MESSAGE_APPLE_ECHEC);
  });
  test("Apple déjà relié à un autre compte Facilité : message dédié, en français", async () => {
    const { messageErreurApple, MESSAGE_APPLE_DEJA_UTILISE } = await messages();
    const e = Object.assign(new Error("Identity is already linked to another user"), { code: "identity_already_exists" });
    expect(messageErreurApple(e)).toBe(MESSAGE_APPLE_DEJA_UTILISE);
    expect(MESSAGE_APPLE_DEJA_UTILISE).toBe("Ce compte Apple est déjà relié à un autre compte Facilité.");
    expect(messageErreurApple(new Error("Identity is already linked"))).toBe(MESSAGE_APPLE_DEJA_UTILISE);
  });
  test("fermer la fenêtre d'Apple affiche un message clair, en français, dans les trois écrans", async () => {
    const { MESSAGE_APPLE_ANNULEE } = await messages();
    expect(MESSAGE_APPLE_ANNULEE).toBe("Connexion avec Apple annulée.");
    for (const f of ["mobile/src/app/(auth)/login.tsx", "mobile/src/app/(auth)/connexion-email.tsx", "mobile/src/app/(auth)/register.tsx"]) {
      expect(lire(f), f).toMatch(/if \(!\(await seConnecterAvecApple\(\)\)\) set(Erreur|ErrorMessage)\(MESSAGE_APPLE_ANNULEE\);/);
      expect(lire(f), f).toContain("messageErreurApple(");
    }
  });
  test("le message générique est en français et sans mot technique", async () => {
    const { MESSAGE_APPLE_ECHEC } = await messages();
    expect(MESSAGE_APPLE_ECHEC).toBe("La connexion avec Apple a échoué. Réessayez.");
    expect(MESSAGE_APPLE_ECHEC).not.toMatch(/invalid|error|failed|token|supabase|nonce/i);
  });
});

test.describe("le bouton est partout où Google est proposé", () => {
  test("la page de connexion, l'écran e-mail et l'inscription affichent le bouton Apple", () => {
    for (const f of ["mobile/src/app/(auth)/login.tsx", "mobile/src/app/(auth)/connexion-email.tsx", "mobile/src/app/(auth)/register.tsx"]) {
      const c = lire(f);
      expect(c, f).toContain("<BoutonApple");
      expect(c, f).toContain("seConnecterAvecApple");
    }
  });
  test("la page de connexion le met juste sous Google, à la même taille (50 px, coins de 14)", () => {
    const c = lire("mobile/src/app/(auth)/login.tsx");
    const google = c.indexOf("Continuer avec Google</Text>");
    const apple = c.indexOf("<BoutonApple");
    expect(google).toBeGreaterThan(0);
    expect(apple).toBeGreaterThan(google);
    expect(c).toContain("hauteur={50} rayon={14}");
    expect(c.indexOf("OU</Text>")).toBeGreaterThan(apple);
  });
  test("c'est le bouton officiel d'Apple, libellé « Continuer », et il n'apparaît que sur iPhone", () => {
    const c = lire("mobile/src/components/ChampsAuth.tsx");
    expect(c).toContain("AppleAuthentication.AppleAuthenticationButton");
    expect(c).toContain("AppleAuthenticationButtonType.CONTINUE");
    expect(c).toContain("AppleAuthenticationButtonStyle.WHITE_OUTLINE");
    expect(c).toContain("if (!disponible) return null;");
    const a = lire("mobile/src/lib/apple.ts");
    expect(a).toContain("if (Platform.OS !== 'ios') return false;");
    expect(a).toContain("AppleAuthentication.isAvailableAsync()");
  });
});

test.describe("la connexion elle-même", () => {
  test("jeton d'identité Apple donné à Supabase, avec un nonce aléatoire dont Apple ne reçoit que l'empreinte", () => {
    const a = lire("mobile/src/lib/apple.ts");
    expect(a).toContain("Crypto.randomUUID()");
    expect(a).toContain("CryptoDigestAlgorithm.SHA256");
    expect(a).toContain("nonce: nonceHache");
    expect(a).toContain("signInWithIdToken({ provider: 'apple', token: identifiant.jeton, nonce: identifiant.nonce })");
  });
  test("fermer la fenêtre d'Apple n'est pas une erreur ; un jeton absent en est une, en français", () => {
    const a = lire("mobile/src/lib/apple.ts");
    expect(a).toContain("ERR_REQUEST_CANCELED");
    expect(a).toContain("return false;");
    expect(a).toContain("throw new Error('Réponse Apple incomplète.');");
  });
  test("le nom donné par Apple à la première connexion ne bloque jamais la connexion", () => {
    const a = lire("mobile/src/lib/apple.ts");
    expect(a).toMatch(/try \{[\s\S]*updateUser[\s\S]*\} catch \{/);
  });
});

test.describe("rattacher Apple à un compte déjà ouvert (téléphone seul)", () => {
  test("lierCompteApple rattache l'identité au compte actuel avec le jeton et le nonce, sans créer de second compte", () => {
    const a = lire("mobile/src/lib/apple.ts");
    expect(a).toContain("export async function lierCompteApple(): Promise<boolean>");
    expect(a).toContain("linkIdentity({ provider: 'apple', token: identifiant.jeton, nonce: identifiant.nonce })");
    expect(a).not.toMatch(/lierCompteApple[sS]*signInWithIdToken/);
  });
  test("le nom donné par Apple n'écrase jamais un nom déjà saisi", () => {
    const a = lire("mobile/src/lib/apple.ts");
    expect(a).toContain("if (typeof nomExistant === 'string' && nomExistant.trim()) return;");
    expect(a).toContain("memoriserNomApple(identifiant, data?.user?.user_metadata?.full_name)");
  });
  test("l'écran « Confirmez votre compte pour postuler » propose Apple sous Google, avant « ou », à la même taille", () => {
    const c = lire("mobile/src/app/confirmer-compte.tsx");
    const google = c.indexOf("Continuer avec Google</Text>");
    const apple = c.indexOf("<BoutonApple");
    const ou = c.indexOf(">ou</Text>");
    expect(google).toBeGreaterThan(0);
    expect(apple).toBeGreaterThan(google);
    expect(ou).toBeGreaterThan(apple);
    expect(c).toContain("hauteur={56} rayon={18}");
    expect(c).toContain("lierCompteApple");
    expect(c).not.toContain("seConnecterAvecApple");
  });
  test("fermer la fenêtre d'Apple y affiche un message clair ; le succès dit « Compte Apple confirmé »", () => {
    const c = lire("mobile/src/app/confirmer-compte.tsx");
    expect(c).toContain("if (!(await lierCompteApple()))");
    expect(c).toContain("setErreurApple(MESSAGE_APPLE_ANNULEE);");
    expect(c).toContain("setErreurApple(messageErreurApple(e));");
    expect(c).toContain("'Compte Apple confirmé'");
  });
});

test.describe("configuration iOS", () => {
  test("la capacité « Se connecter avec Apple » et le module sont déclarés", () => {
    const app = JSON.parse(lire("mobile/app.json")).expo;
    expect(app.ios.usesAppleSignIn).toBe(true);
    expect(app.plugins).toContain("expo-apple-authentication");
    const pkg = JSON.parse(lire("mobile/package.json"));
    expect(pkg.dependencies["expo-apple-authentication"]).toBeTruthy();
  });
});
