import { evaluerConfirmationOrange, genererJetonCallback, genererQrCodePaiement, messageUtilisateurOrange, QR_VALIDITE_SECONDES, rechercherTransactionOrange } from "../orangeMoney.js";
import { orangeMoneyActif } from "../orangeMoneyActif.js";
import { traiterNotificationOrange } from "../webhookOrange.js";
import { adaptateurNotificationCommande } from "./commandes.js";

// Fournisseur « Orange Money direct » : enveloppe le code de paiement marchand DÉJÀ en place (QR code + liens Max it / Orange Money,
// confirmation asynchrone par notification, vérification auprès d'Orange). Rien n'est recopié : les trois fonctions appellent
// src/lib/orangeMoney.js et src/lib/webhookOrange.js tels quels, donc les jetons et la formation CV ne changent pas d'un octet.
//
// Le client confirme son paiement DANS l'application Orange (scan du QR ou lien Max it / Orange Money, puis son code secret). Rien
// n'est saisi sur notre site, et la redirection du navigateur ne prouve jamais un paiement.

export const orangeDirect = {
  id: "orange-direct",
  libelle: "Orange Money",
  /** Vrai seulement si l'interrupteur Orange est ouvert ET les identifiants sont présents (jamais en production par défaut). */
  actif: (env = process.env) => orangeMoneyActif(env),

  /**
   * Crée le code de paiement. `commande` : { id, total_xof, service_libelle }. `contexte` : { urlSite } (https, sans barre finale).
   * Retourne { empreinteCallback, referenceFournisseur, expireLe, affichage } ; le jeton secret voyage dans l'adresse de rappel, seule
   * son empreinte est renvoyée à l'appelant pour être stockée.
   */
  async creerPaiement(commande, contexte, dependances = {}) {
    const generer = dependances.genererQrCodePaiement ?? genererQrCodePaiement;
    const { jeton, empreinte } = (dependances.genererJetonCallback ?? genererJetonCallback)();
    const base = String(contexte.urlSite).replace(/\/+$/, "");
    const qr = await generer({
      reference: commande.id,
      montantXof: commande.total_xof,
      nom: commande.service_libelle,
      validiteSecondes: QR_VALIDITE_SECONDES,
      callbackSuccessUrl: `${base}/fstore?statut=succes&commande=${commande.id}`,
      callbackCancelUrl: `${base}/fstore?statut=annule&commande=${commande.id}`,
      callbackUrl: `${base}/api/pay/fstore-webhook?t=${jeton}`,
    });
    return {
      empreinteCallback: empreinte,
      referenceFournisseur: qr.qrId,
      expireLe: new Date(Date.now() + QR_VALIDITE_SECONDES * 1000).toISOString(),
      affichage: {
        qrCodeBase64: qr.qrCodeBase64,
        deepLinkMaxit: qr.deepLinkMaxit,
        deepLinkOm: qr.deepLinkOm,
        validForSeconds: QR_VALIDITE_SECONDES,
      },
    };
  },

  /**
   * Interroge le fournisseur sur UNE commande. Retourne { etat, raison, transactionId } avec etat ∈ succes | echec | attente | incoherent.
   * « succes » exige statut SUCCESS, référence, montant et devise identiques à la commande (jamais déduits de la notification seule).
   */
  async verifierPaiement(commande, dependances = {}) {
    const rechercher = dependances.rechercher ?? rechercherTransactionOrange;
    const reponse = await rechercher({ reference: commande.id });
    const confirmation = evaluerConfirmationOrange(reponse, { reference: commande.id, montantXof: commande.total_xof });
    return { ...confirmation, transactionId: reponse?.transactionId ?? null };
  },

  /** Traite une notification reçue (route /api/pay/fstore-webhook) : même traitement que les jetons, sur la table des commandes. */
  traiterNotification(req, dependances = {}) {
    return traiterNotificationOrange(req, adaptateurNotificationCommande("Webhook FStore", { alerter: dependances.alerter }), dependances);
  },

  /** Phrase claire en français pour une erreur levée par ce fournisseur (jamais le texte brut de l'API). */
  messageErreur: (erreur) => messageUtilisateurOrange(erreur),
};
