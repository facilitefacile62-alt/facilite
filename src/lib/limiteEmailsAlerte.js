/**
 * Les e-mails d'alerte partagent le quota d'envoi avec les e-mails de candidature (Resend gratuit : 100 par jour) : un par problème et par heure,
 * et un plafond par jour. Le compteur est partagé entre les serveurs (Upstash) ; à défaut, il est tenu en mémoire par ce serveur.
 * La cloche et Sentry notent toujours tout : seul l'e-mail est limité.
 */
export const PLAFOND_ALERTES_PAR_JOUR = 10;
const HEURE_S = 3600;
const DELAI_COMPTEUR_MS = 1500;

/** Même problème = même titre, aux identifiants et aux nombres près. */
export function cleProbleme(titre) {
  return String(titre || "")
    .toLowerCase()
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "#")
    .replace(/\d+/g, "#")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
}

const jourDe = (maintenant) => new Date(maintenant).toISOString().slice(0, 10); // Dakar est à l'heure UTC

const memoire = { problemes: new Map(), jour: "", envoyes: 0 };

function compterEnMemoire(cle, maintenant) {
  if (memoire.jour !== jourDe(maintenant)) {
    memoire.jour = jourDe(maintenant);
    memoire.envoyes = 0;
    memoire.problemes.clear();
  }
  if (maintenant - (memoire.problemes.get(cle) ?? -Infinity) < HEURE_S * 1000) return { envoyer: false, motif: "déjà signalé il y a moins d'une heure" };
  if (memoire.envoyes >= PLAFOND_ALERTES_PAR_JOUR) return { envoyer: false, motif: "plafond du jour atteint" };
  memoire.problemes.set(cle, maintenant);
  memoire.envoyes += 1;
  return { envoyer: true, dernier: memoire.envoyes === PLAFOND_ALERTES_PAR_JOUR };
}

async function compterDansRedis(redis, cle, maintenant) {
  const nouveau = await redis.set(`alerte-email:probleme:${cle}`, 1, { nx: true, ex: HEURE_S });
  if (!nouveau) return { envoyer: false, motif: "déjà signalé il y a moins d'une heure" };
  const compteurDuJour = `alerte-email:jour:${jourDe(maintenant)}`;
  const envoyes = await redis.incr(compteurDuJour);
  if (envoyes === 1) await redis.expire(compteurDuJour, 48 * HEURE_S);
  if (envoyes > PLAFOND_ALERTES_PAR_JOUR) return { envoyer: false, motif: "plafond du jour atteint" };
  return { envoyer: true, dernier: envoyes === PLAFOND_ALERTES_PAR_JOUR };
}

async function redisDuProjet() {
  const { UPSTASH_REDIS_REST_URL: url, UPSTASH_REDIS_REST_TOKEN: token } = process.env;
  if (!url || !token) return null;
  const { Redis } = await import("@upstash/redis");
  return new Redis({ url, token });
}

/** Rend { envoyer, motif?, dernier? } et ne lève jamais. `redis: null` force le compteur en mémoire. */
export async function autoriserEmailAlerte(titre, { redis, maintenant = Date.now(), delaiMs = DELAI_COMPTEUR_MS } = {}) {
  const cle = cleProbleme(titre);
  let minuteur;
  try {
    const client = redis === undefined ? await redisDuProjet() : redis;
    if (client) {
      return await Promise.race([
        compterDansRedis(client, cle, maintenant),
        new Promise((_, rejeter) => {
          minuteur = setTimeout(() => rejeter(new Error("compteur partagé trop lent")), delaiMs);
        }),
      ]);
    }
  } catch (err) {
    console.warn("[Alertes e-mail] Compteur partagé indisponible :", err?.message);
  } finally {
    clearTimeout(minuteur);
  }
  return compterEnMemoire(cle, maintenant);
}
