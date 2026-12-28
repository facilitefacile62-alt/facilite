import { genererJetonCallback } from "../orangeMoney.js";
import { evaluerReponseFournisseur } from "./evaluation.js";
import { traiterNotificationFournisseur } from "./notificationFournisseur.js";
import { saspayApiNonDocumentee } from "./saspayApi.js";

// Fournisseur « SasPay » (Wave, carte bancaire et autres moyens que SasPay propose sur sa page de paiement) : même interface que Orange direct.
// Tout ce qui dépend de l'API de SasPay passe par `api` (voir saspayApi.js) ; ici, uniquement la mécanique commune. Derrière DEUX interrupteurs,
// éteints par défaut : PAIEMENT_FSTORE_ACTIF (tout FStore) et SASPAY_ENABLED (ce moyen de paiement). Site web seulement.
//
// Variables d'environnement lues ici (NOMS seulement, jamais de valeur dans le code ni dans les journaux) :
//   SASPAY_ENABLED            « true » pour ouvrir ce moyen de paiement
//   SASPAY_SANDBOX_SECRET_KEY clé secrète du bac à sable (type Secret dans Vercel)
//   SASPAY_API_BASE_URL       adresse de base de l'API (bac à sable puis production)
//   SASPAY_WEBHOOK_SECRET     secret global du rappel, SEULEMENT si SasPay ne permet pas de mettre un jeton dans l'adresse ou en documente un

function configDepuis(env) {
  return { baseUrl: env.SASPAY_API_BASE_URL || null, cleSecrete: env.SASPAY_SANDBOX_SECRET_KEY || null, secretWebhook: env.SASPAY_WEBHOOK_SECRET || null };
}

export function creerFournisseurSaspay({ api = saspayApiNonDocumentee, env = process.env } = {}) {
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
    libelle: "Wave, carte bancaire et autres",
    description: "Vous êtes redirigé vers la page de paiement sécurisée de SasPay.",
    /** Ouvert seulement si l'interrupteur, la clé et l'adresse de base sont présents ET que le client SasPay est écrit (jamais tant que la doc n'est pas lue). */
    actif: (e = env) => e.SASPAY_ENABLED === "true" && Boolean(e.SASPAY_SANDBOX_SECRET_KEY) && Boolean(e.SASPAY_API_BASE_URL) && api.documentee === true,

    async creerPaiement(commande, contexte, dependances = {}) {
      const creer = dependances.creerPaiement ?? ((args) => api.creerPaiement(args, configDepuis(env)));
      const generer = dependances.genererJetonCallback ?? genererJetonCallback;
      const { jeton, empreinte } = generer();
      const base = String(contexte.urlSite).replace(/\/+$/, "");
      const paiement = await creer({
        reference: commande.id,
        montantXof: commande.total_xof,
        devise: "XOF",
        libelle: commande.service_libelle,
        // Retour de la personne sur le site : la page lit l'état de la commande en base, elle ne prouve rien (voir /fstore).
        urlRetour: `${base}/fstore?commande=${commande.id}`,
        urlNotification: `${base}/api/pay/saspay-webhook?t=${jeton}`,
      });
      return {
        empreinteCallback: empreinte,
        referenceFournisseur: paiement.paiementId,
        expireLe: paiement.expireLe ?? null,
        affichage: { urlPaiement: paiement.urlPaiement, validForSeconds: null },
      };
    },

    verifierPaiement,

    /** Notification reçue (route /api/pay/saspay-webhook) : traitement commun, volontairement hors des interrupteurs (une commande payée doit pouvoir être finalisée). */
    traiterNotification: (req, dependances = {}) => traiterNotificationFournisseur(req, adaptateurNotification, dependances),

    messageErreur: (erreur) => erreur?.messageUtilisateur || "Le paiement n'a pas pu être lancé. Réessayez dans un instant.",
  };
}

export const saspay = creerFournisseurSaspay();
