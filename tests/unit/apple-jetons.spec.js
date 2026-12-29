const { test, expect } = require("@playwright/test");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

/**
 * Révocation de « Se connecter avec Apple » à la suppression du compte. Aucun appel à Apple ni à la base : clés fabriquées ici, appels simulés.
 */
const jetons = () => import("../../src/lib/apple/jetons.js");
const purge = () => import("../../src/lib/suppressionCompte/purge.js");

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const { privateKey, publicKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
const ENV = {
  APPLE_PRIVATE_KEY: privateKey.export({ type: "pkcs8", format: "pem" }).replace(/\n/g, "\\n"),
  APPLE_KEY_ID: "CLEDESSAI0",
  APPLE_TEAM_ID: "EQUIPE0000",
};
const lireJwt = (partie) => JSON.parse(Buffer.from(partie, "base64url").toString("utf8"));
const reponse = (status, corps) => ({ ok: status === 200, status, json: async () => corps });
const idToken = (sub) => `x.${Buffer.from(JSON.stringify({ sub })).toString("base64url")}.y`;
const personne = { id: A, identities: [{ provider: "apple", identity_data: { sub: "apple-de-A" } }] };

function baseJetons(lignes = {}) {
  return {
    lignes,
    from: () => ({
      upsert: async (l) => ((lignes[l.user_id] = l), { error: null }),
      select: () => ({ eq: (_c, id) => ({ maybeSingle: async () => ({ data: lignes[id] || null, error: null }) }) }),
    }),
  };
}

test("sans les trois variables, ou avec une clé illisible, rien n'est configuré ; les noms manquants sont listés sans valeur", async () => {
  const j = await jetons();
  expect(j.configurationApple({})).toBeNull();
  expect(j.variablesAppleManquantes({})).toEqual(["APPLE_TEAM_ID", "APPLE_KEY_ID", "APPLE_PRIVATE_KEY"]);
  for (const nom of Object.keys(ENV)) {
    expect(j.configurationApple({ ...ENV, [nom]: "" })).toBeNull();
    expect(j.variablesAppleManquantes({ ...ENV, [nom]: "  " })).toEqual([nom]);
  }
  expect(j.configurationApple({ ...ENV, APPLE_PRIVATE_KEY: "pas-une-cle" })).toBeNull();
  expect(j.configurationApple({ ...ENV, APPLE_TOKEN_ENCRYPTION_KEY: "court" })).toBeNull();
  expect(j.variablesAppleManquantes(ENV)).toEqual([]);
});

test("la clé collée dans Vercel est acceptée avec des « \\n », avec de vraies lignes ou sans en-tête ; la clé de chiffrement en découle", async () => {
  const j = await jetons();
  const pem = privateKey.export({ type: "pkcs8", format: "pem" });
  const sansEntete = pem.replace(/-----[A-Z ]+-----/g, "").replace(/\s+/g, "");
  const reference = j.configurationApple(ENV);
  expect(reference.cle).toHaveLength(32);
  for (const valeur of [pem, pem.replace(/\n/g, "\\n"), sansEntete]) {
    const config = j.configurationApple({ ...ENV, APPLE_PRIVATE_KEY: valeur });
    expect(config).not.toBeNull();
    expect(config.cle.equals(reference.cle)).toBe(true);
  }
  const autre = j.configurationApple({ ...ENV, APPLE_TOKEN_ENCRYPTION_KEY: crypto.randomBytes(32).toString("base64") });
  expect(autre.cle.equals(reference.cle)).toBe(false);
});

test("le secret client est signé par la clé Apple, pour l'application iPhone, et expire vite", async () => {
  const j = await jetons();
  const [entete, corps, signature] = j.secretClient(j.configurationApple(ENV)).split(".");
  expect(lireJwt(entete)).toEqual({ alg: "ES256", kid: "CLEDESSAI0" });
  const c = lireJwt(corps);
  expect(c).toMatchObject({ iss: "EQUIPE0000", sub: "com.ffacilite.mobile", aud: "https://appleid.apple.com" });
  expect(c.exp - c.iat).toBeLessThanOrEqual(300);
  expect(crypto.verify("sha256", Buffer.from(`${entete}.${corps}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url"))).toBe(true);
});

test("le jeton est chiffré, lié au compte, et refuse toute modification", async () => {
  const j = await jetons();
  const { cle } = j.configurationApple(ENV);
  const paquet = j.chiffrer("jeton-secret", cle, A);
  expect(paquet).not.toContain("jeton-secret");
  expect(j.dechiffrer(paquet, cle, A)).toBe("jeton-secret");
  expect(() => j.dechiffrer(paquet, cle, B)).toThrow();
  expect(() => j.dechiffrer(paquet.slice(0, -2) + "AA", cle, A)).toThrow();
});

test("à la connexion : le code est échangé et seul le jeton chiffré est gardé ; le code d'une autre personne est refusé", async () => {
  const j = await jetons();
  const config = j.configurationApple(ENV);
  const base = baseJetons();
  const envois = [];
  const appel = (sub) => async (url, options) => (envois.push([url, new URLSearchParams(options.body)]), reponse(200, { refresh_token: "rafraichir", id_token: idToken(sub) }));

  expect(await j.enregistrerJetonApple({ admin: base, config, user: personne, code: "c1", appel: appel("quelqu-un-d-autre") })).toBe(false);
  expect(await j.enregistrerJetonApple({ admin: base, config, user: { id: A, identities: [] }, code: "c1", appel: appel("apple-de-A") })).toBe(false);
  expect(base.lignes).toEqual({});
  expect(await j.enregistrerJetonApple({ admin: base, config, user: personne, code: "c2", appel: appel("apple-de-A") })).toBe(true);
  expect(base.lignes[A].jeton_chiffre).not.toContain("rafraichir");
  const [url, champs] = envois.at(-1);
  expect(url).toBe("https://appleid.apple.com/auth/token");
  expect(champs.get("grant_type")).toBe("authorization_code");
  expect(champs.get("code")).toBe("c2");
});

test("à la suppression : le jeton gardé est révoqué ; sans jeton, aucun appel ; un refus d'Apple est une erreur", async () => {
  const j = await jetons();
  const config = j.configurationApple(ENV);
  const base = baseJetons({ [A]: { jeton_chiffre: j.chiffrer("rafraichir", config.cle, A) } });
  const envois = [];
  const appel = async (url, options) => (envois.push([url, new URLSearchParams(options.body)]), reponse(200, {}));

  expect(await j.revoquerJetonApple({ admin: base, config, userId: B, appel })).toBe(false);
  expect(envois).toHaveLength(0);
  expect(await j.revoquerJetonApple({ admin: base, config, userId: A, appel })).toBe(true);
  expect(envois[0][0]).toBe("https://appleid.apple.com/auth/revoke");
  expect(envois[0][1].get("token")).toBe("rafraichir");
  expect(envois[0][1].get("token_type_hint")).toBe("refresh_token");
  await expect(j.revoquerJetonApple({ admin: base, config, userId: A, appel: async () => reponse(400, { error: "invalid_client" }) })).rejects.toThrow(/invalid_client/);
});

/** Juste ce qu'il faut de base et de stockage pour la tâche de purge. */
function basePurge(deletedAt, supprimes) {
  const table = (nom) => {
    const reponses = { profiles: [{ id: A, is_test_account: false, deleted_at: deletedAt }] };
    const chaine = new Proxy({}, { get: (_c, cle) => (cle === "then" ? (ok) => ok({ data: reponses[nom] || [], error: null }) : () => chaine) });
    return chaine;
  };
  return {
    from: table,
    storage: { from: () => ({ list: async () => ({ data: [], error: null }) }), listBuckets: async () => ({ data: [], error: null }) },
    rpc: async () => ({ error: null }),
    auth: { admin: { getUserById: async () => ({ data: {} }), deleteUser: async (id) => (supprimes.push(id), { error: null }) } },
  };
}
const silence = { warn() {}, error() {}, log() {} };
const panne = async () => {
  throw new Error("Apple injoignable");
};

test("un échec de révocation ne bloque JAMAIS la suppression, et il est journalisé (journal et historique de sécurité)", async () => {
  const { purgerComptesDus } = await purge();
  const j = await jetons();
  const config = j.configurationApple(ENV);
  const jeton = { [A]: { jeton_chiffre: j.chiffrer("rafraichir", config.cle, A), client_id: "com.ffacilite.mobile" } };
  const pannes = {
    "Apple injoignable": panne,
    "Apple refuse": (userId) => j.revoquerJetonApple({ admin: baseJetons(jeton), config, userId, appel: async () => reponse(400, { error: "invalid_client" }) }),
    "jeton illisible": (userId) => j.revoquerJetonApple({ admin: baseJetons({ [A]: { jeton_chiffre: "a.b.c" } }), config, userId }),
    "table absente": (userId) =>
      j.revoquerJetonApple({ admin: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: { message: "relation absente" } }) }) }) }) }, config, userId }),
  };
  // Le jour même de l'échéance : aucune attente, aucun report.
  for (const [cas, revoquerApple] of Object.entries(pannes)) {
    const supprimes = [];
    const erreurs = [];
    const historique = [];
    const admin = { ...basePurge("2026-12-19T23:59:00Z", supprimes), rpc: async (nom, p) => (historique.push(p), { error: null }) };
    const journal = { warn() {}, log() {}, error: (...m) => erreurs.push(m.join(" ")) };
    const bilan = await purgerComptesDus({ admin, mode: "simulation", revoquerApple, maintenant: new Date("2026-12-20T00:00:00Z"), journal });
    expect(supprimes, cas).toEqual([A]);
    expect(bilan.purged, cas).toBe(1);
    expect(bilan.errors, cas).toBe(0);
    expect(erreurs.join("\n"), cas).toContain("Apple non révoqué");
    expect(erreurs.join("\n"), cas).not.toContain("rafraichir");
    expect(historique[0].p_details.apple_non_revoque, cas).toBe(true);
  }
});

test("Apple est révoqué AVANT la suppression du compte, et la route n'écrit que pour la personne connectée", async () => {
  const { purgerComptesDus } = await purge();
  const ordre = [];
  const admin = basePurge("2026-12-19T00:00:00Z", ordre);
  await purgerComptesDus({ admin, mode: "simulation", revoquerApple: async (id) => ordre.push(`apple:${id}`), maintenant: new Date("2026-12-20T00:00:00Z"), journal: silence });
  expect(ordre).toEqual([`apple:${A}`, A]);
  const route = fs.readFileSync(path.join(__dirname, "../../src/app/api/compte/apple/route.js"), "utf8");
  expect(route.indexOf("requireUser(req")).toBeLessThan(route.indexOf("getSupabaseAdmin()"));
  expect(route).not.toMatch(/corps\??\.(user|userId|user_id)/);
});

test("sans variables Apple : les comptes sont supprimés quand même, un avertissement est journalisé avec les NOMS seulement", async () => {
  const { purgerComptesDus } = await purge();
  const supprimes = [];
  const messages = [];
  const journal = { warn: (...m) => messages.push(m.join(" ")), error() {}, log() {} };
  const bilan = await purgerComptesDus({
    admin: basePurge("2026-12-19T00:00:00Z", supprimes),
    mode: "simulation",
    revoquerApple: null,
    variablesAppleManquantes: ["APPLE_TEAM_ID", "APPLE_KEY_ID", "APPLE_PRIVATE_KEY"],
    maintenant: new Date("2026-12-20T00:00:00Z"),
    journal,
  });
  expect(supprimes).toEqual([A]);
  expect(bilan.purged).toBe(1);
  expect(messages.join("\n")).toContain("variables absentes APPLE_TEAM_ID, APPLE_KEY_ID, APPLE_PRIVATE_KEY");
  expect(messages.join("\n")).not.toContain("BEGIN");
});

test("la route et la tâche planifiée n'écrivent jamais de valeur secrète dans le journal", () => {
  const route = fs.readFileSync(path.join(__dirname, "../../src/app/api/compte/apple/route.js"), "utf8");
  const cron = fs.readFileSync(path.join(__dirname, "../../src/app/api/cron/purge-deleted-accounts/route.js"), "utf8");
  expect(route).toContain("variablesAppleManquantes(process.env)");
  expect(cron).toContain("variablesAppleManquantes(process.env)");
  for (const code of [route, cron]) {
    expect(code).not.toMatch(/console\.(log|warn|error)\([^)]*process\.env\.APPLE/);
    expect(code).not.toMatch(/clePrivee|APPLE_PRIVATE_KEY\b[^;]*console/);
  }
});

test("le secret client porte l'identifiant demandé : l'app iPhone par défaut, l'identifiant de service du site sur demande", async () => {
  const j = await jetons();
  const config = j.configurationApple(ENV);
  expect(lireJwt(j.secretClient(config).split(".")[1]).sub).toBe("com.ffacilite.mobile");
  expect(lireJwt(j.secretClient(config, new Date(), j.CLIENT_APPLE_WEB).split(".")[1]).sub).toBe("com.ffacilite.web");
  expect(j.CLIENT_APPLE_WEB).toBe("com.ffacilite.web");
});

test("iPhone : le jeton est gardé avec com.ffacilite.mobile, et la révocation l'utilise", async () => {
  const j = await jetons();
  const config = j.configurationApple(ENV);
  const base = baseJetons();
  const envois = [];
  const appel = async (url, options) => (envois.push([url, new URLSearchParams(options.body)]), reponse(200, { refresh_token: "rafraichir", id_token: idToken("apple-de-A") }));
  expect(await j.enregistrerJetonApple({ admin: base, config, user: personne, code: "c", appel })).toBe(true);
  expect(base.lignes[A].client_id).toBe("com.ffacilite.mobile");
  await j.revoquerJetonApple({ admin: base, config, userId: A, appel });
  expect(envois.at(-1)[0]).toBe("https://appleid.apple.com/auth/revoke");
  expect(envois.at(-1)[1].get("client_id")).toBe("com.ffacilite.mobile");
});

test("site : le jeton est validé par Apple avec l'identifiant de service du SITE, gardé avec cet identifiant, et révoqué avec lui", async () => {
  const j = await jetons();
  const config = j.configurationApple(ENV);
  const base = baseJetons();
  const envois = [];
  const appel = async (url, options) => (envois.push([url, new URLSearchParams(options.body)]), reponse(200, { id_token: idToken("apple-de-A") }));
  expect(await j.enregistrerJetonAppleDuSite({ admin: base, config, user: personne, jetonActualisation: "rafraichir-site", appel })).toBe(true);
  // validation : échange du jeton d'actualisation, avec le client du site, secret signé pour le site
  const [urlValidation, champs] = envois[0];
  expect(urlValidation).toBe("https://appleid.apple.com/auth/token");
  expect(champs.get("grant_type")).toBe("refresh_token");
  expect(champs.get("client_id")).toBe("com.ffacilite.web");
  expect(lireJwt(champs.get("client_secret").split(".")[1]).sub).toBe("com.ffacilite.web");
  // gardé chiffré, avec l'identifiant utilisé
  expect(base.lignes[A].client_id).toBe("com.ffacilite.web");
  expect(base.lignes[A].jeton_chiffre).not.toContain("rafraichir-site");
  // révoqué avec le MÊME identifiant (pas celui de l'iPhone)
  expect(await j.revoquerJetonApple({ admin: base, config, userId: A, appel })).toBe(true);
  const [urlRevocation, revocation] = envois.at(-1);
  expect(urlRevocation).toBe("https://appleid.apple.com/auth/revoke");
  expect(revocation.get("client_id")).toBe("com.ffacilite.web");
  expect(revocation.get("token")).toBe("rafraichir-site");
  expect(lireJwt(revocation.get("client_secret").split(".")[1]).sub).toBe("com.ffacilite.web");
});

test("site : le jeton d'une autre personne, sans identité Apple, ou vide n'est pas gardé ; une ligne ancienne sans identifiant se révoque comme l'iPhone", async () => {
  const j = await jetons();
  const config = j.configurationApple(ENV);
  const base = baseJetons();
  const appel = (sub) => async () => reponse(200, { id_token: idToken(sub) });
  expect(await j.enregistrerJetonAppleDuSite({ admin: base, config, user: personne, jetonActualisation: "x", appel: appel("quelqu-un-d-autre") })).toBe(false);
  expect(await j.enregistrerJetonAppleDuSite({ admin: base, config, user: { id: A, identities: [] }, jetonActualisation: "x", appel: appel("apple-de-A") })).toBe(false);
  expect(await j.enregistrerJetonAppleDuSite({ admin: base, config, user: personne, jetonActualisation: "", appel: appel("apple-de-A") })).toBe(false);
  expect(base.lignes).toEqual({});
  // ligne enregistrée avant l'ajout de la colonne : pas d'identifiant → iPhone ; un identifiant inconnu ne devient jamais un client_id envoyé à Apple
  const envois = [];
  const garde = async (url, options) => (envois.push(new URLSearchParams(options.body)), reponse(200, {}));
  for (const client_id of [undefined, "n-importe-quoi"]) {
    const ancienne = baseJetons({ [A]: { jeton_chiffre: j.chiffrer("r", config.cle, A), client_id } });
    await j.revoquerJetonApple({ admin: ancienne, config, userId: A, appel: garde });
    expect(envois.at(-1).get("client_id")).toBe("com.ffacilite.mobile");
  }
});

test("migration et retour de connexion : la colonne client_id existe, le site garde le jeton sans jamais bloquer la connexion", () => {
  const lire = (p) => fs.readFileSync(path.join(__dirname, "../..", p), "utf8").replace(/\r\n/g, "\n");
  expect(lire("supabase/migrations/20261213120000_jetons_apple.sql")).toContain("client_id text NOT NULL DEFAULT 'com.ffacilite.mobile'");
  const route = lire("src/app/auth/callback/route.js");
  expect(route).toContain("enregistrerJetonAppleDuSite");
  expect(route).toContain("provider_refresh_token");
  // l'appel est dans un try/catch qui journalise le message seul (jamais le jeton)
  const i = route.indexOf("enregistrerJetonAppleDuSite({");
  expect(route.slice(i - 200, i + 600)).toMatch(/try \{[\s\S]*\} catch \(e\) \{\s*console\.error\("\[Jeton Apple\] Non enregistré \(site\) :", e\?\.message\);/);
  expect(route).not.toMatch(/console\.\w+\([^)]*jetonApple[^)]*\)/);
});
