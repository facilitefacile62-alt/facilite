/**
 * « Se connecter avec Apple » : à la suppression d'un compte, Apple demande de révoquer l'autorisation donnée à l'application. Il faut pour cela le jeton
 * d'actualisation d'Apple, qui ne s'obtient qu'avec le code remis à la connexion (valable 5 minutes). On l'échange à ce moment-là, on le garde CHIFFRÉ
 * (table jetons_apple, lue par le serveur seul), et la purge le révoque avant de supprimer le compte. Variables : APPLE_TEAM_ID, APPLE_KEY_ID, APPLE_PRIVATE_KEY.
 */
import crypto from "node:crypto";

export const CLIENT_APPLE_IPHONE = "com.ffacilite.mobile";
/** Identifiant de service (Services ID) du SITE : un compte créé par « Continuer avec Apple » sur ffacilite.com dépend de CELUI-CI, pas de celui de l'app. */
export const CLIENT_APPLE_WEB = "com.ffacilite.web";
const CLIENTS_APPLE = [CLIENT_APPLE_IPHONE, CLIENT_APPLE_WEB];
const APPLE = "https://appleid.apple.com";

/** Noms (jamais les valeurs) des variables d'environnement qui manquent pour parler à Apple. Vide = tout est posé. */
export function variablesAppleManquantes(env) {
  return ["APPLE_TEAM_ID", "APPLE_KEY_ID", "APPLE_PRIVATE_KEY"].filter((nom) => !String(env[nom] || "").trim());
}

/** La clé « Sign in with Apple » (fichier .p8) collée dans Vercel : avec ses vraies lignes, avec des « \\n », ou sans l'en-tête. */
function lirePem(valeur) {
  const brut = String(valeur).trim().replace(/\\n/g, "\n");
  return brut.includes("BEGIN") ? brut : `-----BEGIN PRIVATE KEY-----\n${brut.replace(/\s+/g, "")}\n-----END PRIVATE KEY-----`;
}

/**
 * Null tant que les trois variables ne sont pas posées (ou si la clé est illisible) : rien n'est alors enregistré ni révoqué, et la suppression des
 * comptes continue comme avant. La clé qui chiffre le jeton gardé en base est dérivée de la clé Apple ; APPLE_TOKEN_ENCRYPTION_KEY (32 octets en
 * base64) la remplace si elle est posée.
 */
export function configurationApple(env) {
  if (variablesAppleManquantes(env).length > 0) return null;
  const clePrivee = lirePem(env.APPLE_PRIVATE_KEY);
  let cleLue;
  try {
    cleLue = crypto.createPrivateKey(clePrivee);
  } catch {
    return null;
  }
  let cle;
  if (env.APPLE_TOKEN_ENCRYPTION_KEY) {
    cle = Buffer.from(env.APPLE_TOKEN_ENCRYPTION_KEY, "base64");
    if (cle.length !== 32) return null;
  } else {
    // Dérivée du contenu de la clé (pas du texte collé) : les espaces ou fins de ligne ne la changent pas.
    cle = Buffer.from(crypto.hkdfSync("sha256", cleLue.export({ type: "pkcs8", format: "der" }), "facilite-jetons-apple", "chiffrement-v1", 32));
  }
  return { clePrivee, idCle: String(env.APPLE_KEY_ID).trim(), idEquipe: String(env.APPLE_TEAM_ID).trim(), cle };
}

const enBase64 = (objet) => Buffer.from(JSON.stringify(objet)).toString("base64url");

/** Le « client secret » demandé par Apple : un jeton signé avec la clé « Sign in with Apple », valable 5 minutes. */
export function secretClient(config, maintenant = new Date(), clientId = CLIENT_APPLE_IPHONE) {
  const iat = Math.floor(maintenant.getTime() / 1000);
  const base = `${enBase64({ alg: "ES256", kid: config.idCle })}.${enBase64({ iss: config.idEquipe, iat, exp: iat + 300, aud: APPLE, sub: clientId })}`;
  const signature = crypto.sign("sha256", Buffer.from(base), { key: config.clePrivee, dsaEncoding: "ieee-p1363" });
  return `${base}.${signature.toString("base64url")}`;
}

// Le numéro du compte est lié au chiffrement : un jeton recopié sur la ligne d'une autre personne ne se déchiffre pas.
export function chiffrer(texte, cle, userId) {
  const iv = crypto.randomBytes(12);
  const chiffre = crypto.createCipheriv("aes-256-gcm", cle, iv);
  chiffre.setAAD(Buffer.from(userId));
  const contenu = Buffer.concat([chiffre.update(texte, "utf8"), chiffre.final()]);
  return [iv, chiffre.getAuthTag(), contenu].map((b) => b.toString("base64url")).join(".");
}

export function dechiffrer(paquet, cle, userId) {
  const [iv, sceau, contenu] = paquet.split(".").map((p) => Buffer.from(p, "base64url"));
  const dechiffre = crypto.createDecipheriv("aes-256-gcm", cle, iv);
  dechiffre.setAAD(Buffer.from(userId));
  dechiffre.setAuthTag(sceau);
  return Buffer.concat([dechiffre.update(contenu), dechiffre.final()]).toString("utf8");
}

async function appelerApple(chemin, champs, config, appel, maintenant, clientId = CLIENT_APPLE_IPHONE) {
  const reponse = await appel(`${APPLE}/auth/${chemin}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: clientId, client_secret: secretClient(config, maintenant, clientId), ...champs }).toString(),
    signal: AbortSignal.timeout(8000),
  });
  if (!reponse.ok) {
    const corps = await reponse.json().catch(() => ({}));
    throw new Error(`Apple ${chemin} : ${reponse.status} ${corps.error || ""}`.trim());
  }
  return chemin === "token" ? reponse.json() : null;
}

/** Échange le code d'une connexion Apple et garde le jeton. False si le code n'appartient pas à l'identité Apple de ce compte. */
export async function enregistrerJetonApple({ admin, config, user, code, appel = fetch, maintenant = new Date(), clientId = CLIENT_APPLE_IPHONE }) {
  const identite = (user.identities || []).find((i) => i.provider === "apple");
  if (!identite) return false;
  const reponse = await appelerApple("token", { code, grant_type: "authorization_code" }, config, appel, maintenant, clientId);
  // id_token reçu d'Apple par cette même requête : on n'en lit que le titulaire.
  const titulaire = JSON.parse(Buffer.from(String(reponse.id_token).split(".")[1], "base64url").toString("utf8")).sub;
  if (!reponse.refresh_token || titulaire !== (identite.identity_data?.sub || identite.id)) return false;
  const { error } = await admin
    .from("jetons_apple")
    .upsert({ user_id: user.id, jeton_chiffre: chiffrer(reponse.refresh_token, config.cle, user.id), client_id: clientId, maj_le: maintenant.toISOString() }, { onConflict: "user_id" });
  if (error) throw new Error(error.message);
  return true;
}

/**
 * Connexion « Continuer avec Apple » depuis le SITE : Supabase échange lui-même le code avec l'identifiant de service du site et ne nous remet que le jeton
 * d'actualisation. Avant de le garder, on le fait valider par Apple (avec CE MÊME identifiant de service) : le titulaire doit être celui de ce compte, et un
 * jeton qui n'est pas d'Apple (connexion Google, par exemple) est simplement refusé. Il est gardé avec l'identifiant de service utilisé, pour la révocation.
 */
export async function enregistrerJetonAppleDuSite({ admin, config, user, jetonActualisation, appel = fetch, maintenant = new Date() }) {
  const identite = (user.identities || []).find((i) => i.provider === "apple");
  if (!identite || typeof jetonActualisation !== "string" || !jetonActualisation) return false;
  const reponse = await appelerApple("token", { refresh_token: jetonActualisation, grant_type: "refresh_token" }, config, appel, maintenant, CLIENT_APPLE_WEB);
  const titulaire = JSON.parse(Buffer.from(String(reponse.id_token).split(".")[1], "base64url").toString("utf8")).sub;
  if (titulaire !== (identite.identity_data?.sub || identite.id)) return false;
  const { error } = await admin
    .from("jetons_apple")
    .upsert({ user_id: user.id, jeton_chiffre: chiffrer(jetonActualisation, config.cle, user.id), client_id: CLIENT_APPLE_WEB, maj_le: maintenant.toISOString() }, { onConflict: "user_id" });
  if (error) throw new Error(error.message);
  return true;
}

/** Révoque le jeton gardé pour ce compte. False s'il n'y en a pas ; lève une erreur si Apple refuse ou ne répond pas. */
export async function revoquerJetonApple({ admin, config, userId, appel = fetch, maintenant = new Date() }) {
  const { data, error } = await admin.from("jetons_apple").select("jeton_chiffre, client_id").eq("user_id", userId).maybeSingle();
  if (error) throw new Error(`lecture du jeton Apple : ${error.message}`);
  if (!data) return false;
  const jeton = dechiffrer(data.jeton_chiffre, config.cle, userId);
  // Révoque avec l'identifiant de service qui a reçu le jeton (site ou iPhone) ; une ligne ancienne sans identifiant vient de l'app.
  const clientId = CLIENTS_APPLE.includes(data.client_id) ? data.client_id : CLIENT_APPLE_IPHONE;
  await appelerApple("revoke", { token: jeton, token_type_hint: "refresh_token" }, config, appel, maintenant, clientId);
  return true;
}
