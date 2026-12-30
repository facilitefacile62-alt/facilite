import { evaluerReponseFournisseur } from "./evaluation.js";
import { traiterNotificationFournisseur } from "./notificationFournisseur.js";
import { controlerAdresse, RESEAUX_SASPAY, saspayApi } from "./saspayApi.js";
import { normaliserTelephoneSn } from "./telephone.js";

// Fournisseur « SasPay » (Wave, Orange Money et autres moyens proposés sur sa page de paiement) : même interface que Orange direct.
// Les échanges avec SasPay sont dans saspayApi.js ; ici, uniquement la mécanique commune. Derrière DEUX interrupteurs, éteints par défaut :
// PAIEMENT_FSTORE_ACTIF (tout FStore) et SASPAY_ENABLED (ce moyen de paiement). Site web seulement.
//
// Variables d'environnement lues ici (NOMS seulement, jamais de valeur dans le code ni dans les journaux) :
//   SASPAY_ENABLED                 « true » pour ouvrir ce moyen de paiement
//   SASPAY_MODE                    « production » pour l'argent réel ; toute autre valeur (ou absente) = sandbox
//   SASPAY_BASE_URL                adresse de base de l'API (https://sandbox-api.saspay.me en test)
//   SASPAY_SANDBOX_SECRET_KEY      clé secrète du compte sandbox (type Secret dans Vercel)
//   SASPAY_LIVE_SECRET_KEY         clé secrète réelle, lue seulement en mode production
//   SASPAY_WEBHOOK_SIGNING_SECRET  secret de signature du webhook (affiché une seule fois par SasPay)

export function configDepuis(env) {
  const production = env.SASPAY_MODE === "production" && env.SASPAY_ENABLED === "true";
  return {
    mode: env.SASPAY_MODE === "production" ? "production" : "sandbox",
    active: env.SASPAY_ENABLED === "true",
    baseUrl: env.SASPAY_BASE_URL || null,
    cleSecrete: (production ? env.SASPAY_LIVE_SECRET_KEY : env.SASPAY_SANDBOX_SECRET_KEY) || null,
    secretSignature: env.SASPAY_WEBHOOK_SIGNING_SECRET || null,
  };
}

/** Vrai seulement si l'adresse, la clé et le secret de signature forment une configuration permise (voir controlerAdresse). */
function configurationPermise(env) {
  try {
    const config = configDepuis(env);
    controlerAdresse(config);
    return Boolean(config.secretSignature);
  } catch {
    return false;
  }
}

export function creerFournisseurSaspay({ api = saspayApi, env = process.env } = {}) {
  const adaptateurNotification = {
    nom: "Webhook SasPay",
    fournisseurId: "saspay",
    lireNotification: (evenement, entetes) => api.lireNotification(evenement, entetes),
    ...(typeof api.verifierSignature === "function" ? { verifierSignature: (corpsBrut, entetes) => api.verifierSignature(corpsBrut, entetes, configDepuis(env)) } : {}),
    verifierPaiement: (commande, dependances) => verifierPaiement(commande, dependances),
  };

  async function verifierPaiement(commande, dependances = {}) {
    const lire = dependances.lireStatut ?? ((args) => api.lireStatut(args, configDepuis(env)));
    const lu = await lire({ reference: commande.id, referenceFournisseur: commande.reference_fournisseur ?? null });
    return evaluerReponseFournisseur(lu, commande);
  }

  return {
    id: "saspay",
    libelle: "Wave ou Orange Money",
    description: "",
    reseaux: RESEAUX_SASPAY,
    /** Une seule commande en attente par personne et par service (anti double paiement). */
    uneSeuleEnAttente: true,
    verifierSaisie(entree) {
      if (!RESEAUX_SASPAY.includes(entree?.reseau)) return { erreur: "RESEAU" };
      const telephone = normaliserTelephoneSn(entree?.telephone);
      return telephone ? { reseau: entree.reseau, telephone } : { erreur: "NUMERO" };
    },
    /** Ouvert seulement si l'interrupteur, la clé et l'adresse de base sont présents ET que le client SasPay est écrit et que la configuration est permise. */
    actif: (e = env) => e.SASPAY_ENABLED === "true" && configurationPermise(e) && api.documentee === true,

    async creerPaiement(commande, contexte, dependances = {}) {
      const creer = dependances.creerPaiement ?? ((args) => api.creerPaiement(args, configDepuis(env)));
      const base = String(contexte.urlSite).replace(/\/+$/, "");
      const paiement = await creer({
        reference: commande.id,
        montantXof: commande.total_xof,
        devise: "XOF",
        libelle: commande.service_libelle,
        // Retour de la personne sur le site : la page lit l'état de la commande en base, elle ne prouve rien (voir /fstore).
        urlRetour: `${base}/fstore?commande=${commande.id}`,
        client: contexte.client ?? null,
        reseau: contexte.reseau,
        telephone: contexte.telephone,
      });
      return {
        empreinteCallback: null, // SasPay : le webhook est signé, aucun jeton dans une adresse
        referenceFournisseur: paiement.paiementId,
        expireLe: paiement.expireLe ?? null,
        affichage: { urlPaiement: paiement.urlPaiement, validerSurTelephone: !paiement.urlPaiement, validForSeconds: null },
      };
    },

    verifierPaiement,

    /** Notification reçue (route /api/pay/saspay-webhook) : traitement commun, volontairement hors des interrupteurs (une commande payée doit pouvoir être finalisée). */
    traiterNotification: (req, dependances = {}) => traiterNotificationFournisseur(req, adaptateurNotification, dependances),

    messageErreur: (erreur) => erreur?.messageUtilisateur || "Le paiement n'a pas pu être lancé. Réessayez dans un instant.",
  };
}

export const saspay = creerFournisseurSaspay();
