import { CATALOGUE_SERVICES, calculerMontants, nettoyerDetails, regleDeFrais, trouverService } from "./catalogueServices.js";
import {
  annulerCommande,
  appliquerConfirmationCommande,
  compterCommandesOuvertesRecentes,
  creerCommande,
  lireCommandeDeUtilisateur,
  listerOuvertesDuService,
  marquerEnAttente,
} from "./commandes.js";
import { FOURNISSEURS, fournisseurParId, paiementFstoreActif } from "./fournisseurs.js";
import { STATUTS_COMMANDE } from "./statuts.js";

// Parcours d'une commande FStore côté serveur, SANS dépendance à Next : les routes ne font que lire la requête et appeler ces fonctions,
// qui restent testables avec une base simulée et un fournisseur simulé. Chaque fonction retourne { http, corps }.
//
// Règles tenues ici :
//  - le montant vient du catalogue SERVEUR (jamais du navigateur) ; la devise est toujours XOF ;
//  - rien n'est confirmé par la redirection du client : « payée » ne vient que de la notification authentifiée (traiterNotification)
//    ou de la vérification serveur auprès du fournisseur (verifierPaiement) ;
//  - le jeton secret du rappel et son empreinte ne sont JAMAIS renvoyés au navigateur.

const reponse = (http, corps) => ({ http, corps });
const erreur = (http, message, extra = {}) => reponse(http, { error: message, ...extra });

const COMMANDES_OUVERTES_MAX = 5;
const FENETRE_OUVERTES_MS = 10 * 60 * 1000;
const ATTENTE_PERIMEE_MS = 15 * 60 * 1000;
const INTERVALLE_VERIFICATION_MS = 15 * 1000;

async function alerte(...args) {
  try {
    const { captureCriticalPaymentError } = await import("@/lib/sentryAlert");
    captureCriticalPaymentError(...args);
  } catch {
    console.error("[Parcours FStore] alerte :", ...args);
  }
}

/** Adresse publique du site pour les liens de retour et de rappel : variable de configuration, JAMAIS un en-tête envoyé par le navigateur. */
export function urlDuSite(env = process.env) {
  const configuree = String(env.NEXT_PUBLIC_APP_URL || "").trim().replace(/\/+$/, "");
  return /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(configuree) ? configuree : "https://ffacilite.com";
}

/**
 * Crée la commande puis le code de paiement chez le fournisseur choisi.
 * `entree` : { serviceId, fournisseurId, details } venant du navigateur — rien d'autre n'est lu (ni montant, ni devise, ni statut).
 */
export async function lancerCommande({ admin, userId, entree, env = process.env, registre = FOURNISSEURS, catalogue = CATALOGUE_SERVICES, reglagesFrais = null, client = null, maintenant = Date.now(), alerter = alerte }) {
  if (!paiementFstoreActif(env, registre)) return erreur(503, "Les services FStore ne sont pas encore ouverts.");

  const fournisseur = fournisseurParId(entree?.fournisseurId, registre);
  if (!fournisseur || fournisseur.actif(env) !== true) return erreur(400, "Ce moyen de paiement n'est pas disponible.");

  const service = trouverService(entree?.serviceId, catalogue);
  if (!service) return erreur(404, "Ce service n'existe pas.");

  let montants;
  try {
    montants = calculerMontants(service, regleDeFrais(reglagesFrais, fournisseur.id));
  } catch (e) {
    console.error("[Parcours FStore] Catalogue invalide :", e.message);
    return erreur(503, "Ce service n'est pas disponible pour le moment.");
  }

  // Réseau et numéro (paiement direct) : contrôlés ici, avant de créer quoi que ce soit.
  const saisie = fournisseur.verifierSaisie ? fournisseur.verifierSaisie(entree) : {};
  if (saisie.erreur) return erreur(400, saisie.erreur === "NUMERO" ? "Numéro non valide." : "Ce moyen de paiement n'est pas disponible.", { code: saisie.erreur });

  const dejaEnCours = (commandeId) => erreur(409, "Paiement déjà en cours.", { code: "DEJA_EN_COURS", commandeId });
  if (fournisseur.uneSeuleEnAttente) {
    const { commandes, erreur: erreurListe } = await listerOuvertesDuService(admin, userId, service.id);
    if (erreurListe) return erreur(500, "Impossible de préparer le paiement. Réessayez dans un instant.");
    for (const c of commandes) {
      // Trop ancienne : remplacée (un succès tardif la passerait quand même à « payée »).
      if (Date.parse(c.created_at) < maintenant - ATTENTE_PERIMEE_MS) await annulerCommande(admin, c.id, userId);
      else return dejaEnCours(c.id);
    }
  }

  const depuis = new Date(maintenant - FENETRE_OUVERTES_MS).toISOString();
  const { nombre, erreur: erreurComptage } = await compterCommandesOuvertesRecentes(admin, userId, depuis);
  if (erreurComptage) return erreur(500, "Impossible de préparer le paiement. Réessayez dans un instant.");
  if (nombre >= COMMANDES_OUVERTES_MAX) return erreur(429, "Vous avez déjà plusieurs paiements en attente. Patientez quelques minutes avant d'en demander un autre.");

  const { commande, erreur: erreurCreation } = await creerCommande(admin, {
    userId,
    service,
    montants,
    fournisseur: fournisseur.id,
    details: nettoyerDetails(service, entree?.details),
  });
  if (erreurCreation || !commande) {
    console.error("[Parcours FStore] Création de la commande impossible :", erreurCreation?.message);
    return erreur(500, "Impossible de préparer le paiement. Réessayez dans un instant.");
  }

  // Deux demandes au même instant : seule la plus ancienne continue, l'autre est annulée AVANT tout appel au fournisseur.
  if (fournisseur.uneSeuleEnAttente) {
    const { commandes } = await listerOuvertesDuService(admin, userId, service.id);
    if (commandes[0] && commandes[0].id !== commande.id) {
      await annulerCommande(admin, commande.id, userId);
      return dejaEnCours(commandes[0].id);
    }
  }

  let paiement;
  try {
    paiement = await fournisseur.creerPaiement({ id: commande.id, total_xof: commande.total_xof, service_libelle: commande.service_libelle }, { urlSite: urlDuSite(env), client, reseau: saisie.reseau, telephone: saisie.telephone });
  } catch (e) {
    console.error("[Parcours FStore] Échec de création du paiement :", e?.message);
    await alerter("[Parcours FStore] Échec de création du paiement", { commandeId: commande.id, message: e?.message, userId });
    await appliquerConfirmationCommande(admin, commande, { etat: "echec", raison: "création impossible" }, null, { alerter });
    return erreur(e?.httpStatus === 429 ? 429 : 502, fournisseur.messageErreur(e));
  }

  const { ok, erreur: erreurMaj } = await marquerEnAttente(admin, commande.id, paiement);
  if (!ok) {
    console.error("[Parcours FStore] Impossible d'enregistrer le code de paiement :", erreurMaj?.message);
    await alerter("[Parcours FStore] Code de paiement non enregistré", { commandeId: commande.id, message: erreurMaj?.message, userId });
    await annulerCommande(admin, commande.id, userId);
    return erreur(500, "Impossible de préparer le paiement. Réessayez dans un instant.");
  }

  return reponse(200, {
    commandeId: commande.id,
    service: { id: commande.service_id, libelle: commande.service_libelle },
    totalXof: commande.total_xof,
    devise: commande.devise,
    fournisseur: { id: fournisseur.id, libelle: fournisseur.libelle },
    expireLe: paiement.expireLe ?? null,
    ...paiement.affichage,
  });
}

// Dernière vérification serveur par commande (mémoire du processus : au mieux, comme le cache du jeton Orange) : au plus une toutes les 15 s.
const dernieresVerifications = new Map();
export function oublierVerifications() {
  dernieresVerifications.clear();
}

function viewCommande(commande) {
  return {
    commandeId: commande.id,
    statut: commande.statut,
    livraison: commande.livraison_statut ?? null,
    service: { id: commande.service_id, libelle: commande.service_libelle },
    totalXof: commande.total_xof,
    devise: commande.devise,
    expireLe: commande.expire_le ?? null,
  };
}

/**
 * État d'UNE commande de CETTE personne (une commande qui n'est pas la sienne répond comme une commande inexistante). Si `verifier` est vrai
 * et que la commande attend un paiement, le serveur interroge le fournisseur (au plus toutes les 15 s) : un succès exact (référence,
 * montant, devise) la passe à « payée » par la même transition atomique que la notification — jamais sur la foi du navigateur.
 */
export async function lireEtatCommande({ admin, userId, commandeId, verifier = false, registre = FOURNISSEURS, maintenant = Date.now(), dependances = {} }) {
  const { commande, erreur: erreurLecture } = await lireCommandeDeUtilisateur(admin, commandeId, userId);
  if (erreurLecture) return erreur(500, "Une erreur interne est survenue.");
  if (!commande) return erreur(404, "Commande introuvable.");

  if (verifier && commande.statut === STATUTS_COMMANDE.EN_ATTENTE) {
    const derniere = dernieresVerifications.get(commande.id) ?? 0;
    const fournisseur = fournisseurParId(commande.fournisseur, registre);
    if (fournisseur && maintenant - derniere >= INTERVALLE_VERIFICATION_MS) {
      dernieresVerifications.set(commande.id, maintenant);
      try {
        const confirmation = await fournisseur.verifierPaiement({ id: commande.id, total_xof: commande.total_xof, reference_fournisseur: commande.reference_fournisseur ?? null }, dependances);
        if (confirmation.etat === "succes" || confirmation.etat === "echec" || confirmation.etat === "annule") {
          await appliquerConfirmationCommande(admin, commande, confirmation, confirmation.transactionId ?? null, { alerter: dependances.alerter ?? alerte });
          const { commande: relue } = await lireCommandeDeUtilisateur(admin, commandeId, userId);
          if (relue) return reponse(200, viewCommande(relue));
        } else if (confirmation.etat === "incoherent") {
          console.error("[Parcours FStore] Vérification incohérente :", confirmation.raison);
          await (dependances.alerter ?? alerte)("[Parcours FStore] Confirmation incohérente avec la commande", { commandeId: commande.id, motif: confirmation.raison });
        }
      } catch (e) {
        // Fournisseur indisponible : ne bloque jamais l'affichage, la page continue d'attendre la notification.
        console.error("[Parcours FStore] Vérification impossible :", e?.message);
      }
    }
  }
  return reponse(200, viewCommande(commande));
}

/** Annulation demandée par la personne (ou code remplacé) : seulement une commande encore ouverte et à elle. */
export async function annulerCommandeDeUtilisateur({ admin, userId, commandeId }) {
  const { commande } = await lireCommandeDeUtilisateur(admin, commandeId, userId);
  if (!commande) return erreur(404, "Commande introuvable.");
  const { ok } = await annulerCommande(admin, commande.id, userId);
  return reponse(200, { annulee: ok });
}
