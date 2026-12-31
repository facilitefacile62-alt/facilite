"use client";

import { useState, useSyncExternalStore, useEffect, useRef, useCallback } from "react";
import { useOuvertureAppPaiement } from "@/lib/useOuvertureAppPaiement";
import AttentePaiementQr from "@/components/AttentePaiementQr";
import { PaiementAConfirmer, PaiementValide, BOUTON_PRINCIPAL, BOUTON_SECONDAIRE } from "@/components/EcransPaiement";
import { secondesRestantes } from "@/lib/validiteQr";
import { aideBoutonPaiement, libelleBoutonPaiement } from "@/lib/ouvertureAppPaiement";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import { estDansAppPlay } from "@/lib/contextePlay";
import { obtenirMonInscriptionFormationCv } from "@/lib/formationCvData";

// Garde-fou TWA (même raisonnement que /premium, voir PremiumClient.jsx) :
// la formation est du contenu numérique consommé dans l'application, donc
// soumise à la politique Google Play Billing dès lors qu'elle serait
// proposée depuis l'app Android installée. Cette page n'est donc :
// 1. Volontairement PAS ajoutée à mobile/src/lib/webEcrans.ts (protection
//    structurelle : inatteignable depuis l'app installée).
// 2. Masquée ici même si un jour atteinte via une TWA du même package
//    Android (estDansAppPlay()) — défense en profondeur, même patron que
//    PricingModal.js et PremiumClient.jsx.
// Aucune mention d'un autre moyen de payer dans ce cas (règle anti-steering
// Google).
const MONTANT_XOF = 15000; // prix normal ; le serveur renvoie le prix réel du compte (10 F pour un compte de test)
const POLL_INTERVAL_MS = 4000;
const PAYE_RECEMMENT_MS = 15 * 60_000; // page rouverte peu après le paiement : on montre encore « Paiement validé »

const CONTENU_FORMATION = [
  "Structurer un CV qui retient l'attention en moins de 10 secondes",
  "Éviter les erreurs qui éliminent un CV avant même sa lecture",
  "Rédiger un résumé professionnel percutant",
  "Adapter son CV à chaque offre plutôt qu'un modèle unique",
];

function formatDateFr(iso) {
  return new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
}

export default function FormationRedactionCvClient({ orangeActif = false }) {
  const { user, session } = useAuth();

  // Même raisonnement que PremiumClient.jsx : document.referrer/sessionStorage
  // ne peuvent pas être lus au rendu serveur, useSyncExternalStore évite
  // l'aller-retour "affiche le paiement, puis le masque dans un effet".
  const dansAppPlay = useSyncExternalStore(
    () => () => {},
    () => estDansAppPlay(),
    () => false
  );

  const [chargement, setChargement] = useState(true);
  const [inscription, setInscription] = useState(null);
  const [erreurChargement, setErreurChargement] = useState("");

  const [paiement, setPaiement] = useState(null);
  const [statutAchat, setStatutAchat] = useState("inactif"); // inactif | chargement | attente | succes | echec
  const [erreurAchat, setErreurAchat] = useState("");
  const intervalRef = useRef(null);
  const interrogerRef = useRef(null);
  const [qrExpire, setQrExpire] = useState(false);
  const [confirmationEnCours, setConfirmationEnCours] = useState(false); // Orange a annoncé le paiement, pas encore confirmé
  const [reste, setReste] = useState(null); // secondes restantes avant la fin de validité du QR affiché

  const [prixXof, setPrixXof] = useState(MONTANT_XOF);
  // Paiement connu du serveur en dehors du QR affiché ici (retour depuis Orange, page rouverte). La page LIT l'état de l'inscription, elle
  // ne valide jamais sur la seule foi de ce retour.
  const [retour, setRetour] = useState(null); // { etat: "verification" | "recent" | "succes" | "annule" }
  const [attenteLongue, setAttenteLongue] = useState(false); // plus de 10 minutes sans confirmation : on arrête de redemander
  const [relance, setRelance] = useState(0); // « Vérifier à nouveau »
  const retourLu = useRef(false);
  const achatCommence = useRef(false);

  const chargerTout = useCallback(async () => {
    if (!user?.id) {
      setChargement(false);
      return;
    }
    setChargement(true);
    setErreurChargement("");
    try {
      const monInscription = await obtenirMonInscriptionFormationCv();
      setInscription(monInscription);
    } catch (err) {
      setErreurChargement(err.message || "Impossible de charger votre inscription.");
    } finally {
      setChargement(false);
    }
  }, [user]);

  useEffect(() => {
    queueMicrotask(() => chargerTout());
  }, [chargerTout]);

  const arreterSondage = useCallback(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    interrogerRef.current = null;
  }, []);

  // Ouverture automatique de MAXIT sur téléphone (une seule fois par commande) et interrogation immédiate du statut au retour dans le navigateur.
  const { estMobile, tenterAuto } = useOuvertureAppPaiement({
    actif: statutAchat === "attente" && Boolean(paiement),
    interroger: () => interrogerRef.current?.(),
  });

  useEffect(() => () => arreterSondage(), [arreterSondage]);

  const lireStatut = useCallback(async () => {
    const res = await fetch("/api/pay/formation-cv-checkout", { headers: { Authorization: `Bearer ${session?.access_token}` } });
    return res.json().catch(() => ({}));
  }, [session]);

  // Vrai si le paiement est validé.
  const appliquerStatut = useCallback(
    (data) => {
      if (data.status !== "success") return false;
      setRetour({ etat: "succes" });
      chargerTout();
      return true;
    },
    [chargerTout]
  );

  // À l'ouverture de la page, une seule fois : prix du compte, retour depuis Orange, ou paiement des dernières minutes.
  useEffect(() => {
    if (!session || retourLu.current) return;
    retourLu.current = true;
    const statut = new URLSearchParams(window.location.search).get("statut");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- état lu une seule fois dans l'adresse (?statut=), absent au rendu serveur
    if (statut === "succes") setRetour({ etat: "verification" });
    if (statut === "annule") setRetour({ etat: "annule" });
    lireStatut()
      .then((data) => {
        if (typeof data.prixXof === "number") setPrixXof(data.prixXof);
        if (achatCommence.current) return;
        if (data.status === "success") {
          if (statut || Date.now() - Date.parse(data.payeLe) < PAYE_RECEMMENT_MS) appliquerStatut(data);
        } else if (data.paiementAnnonce) setRetour({ etat: "verification" });
        else if (!statut && data.qrRecent) setRetour({ etat: "recent" });
      })
      .catch(() => {});
  }, [session, lireStatut, appliquerStatut]);

  // Tant que ce paiement n'est pas tranché : la page le redemande toute seule, et tout de suite quand le client y revient.
  const suivre = retour?.etat === "verification" || retour?.etat === "recent";
  useEffect(() => {
    if (!suivre || !session) return undefined;
    let essais = 0;
    let arrete = false;
    const verifier = async () => {
      try {
        const data = await lireStatut();
        if (arrete) return;
        if (!appliquerStatut(data) && data.paiementAnnonce) setRetour({ etat: "verification" });
      } catch {
        // Panne passagère : on réessaie au prochain tour.
      }
    };
    verifier();
    const minuteur = setInterval(() => {
      essais += 1;
      if (essais > 40 && essais % 8 !== 0) return; // passé ~2 min, un essai toutes les 30 secondes environ
      verifier();
      if (essais >= 160) {
        clearInterval(minuteur); // ~10 min
        setAttenteLongue(true);
      }
    }, POLL_INTERVAL_MS);
    const auRetour = () => {
      if (document.visibilityState !== "hidden") verifier();
    };
    document.addEventListener("visibilitychange", auRetour);
    return () => {
      arrete = true;
      clearInterval(minuteur);
      document.removeEventListener("visibilitychange", auRetour);
    };
  }, [suivre, session, relance, lireStatut, appliquerStatut]);

  // Validité du QR (5 minutes) : compte à rebours ; à zéro, le QR est MASQUÉ et le bouton est proposé de nouveau. L'interrogation du statut
  // continue : un paiement réussi, même confirmé après ce délai, est validé par le serveur et s'affiche ici.
  useEffect(() => {
    if (statutAchat !== "attente" || !paiement?.validForSeconds || qrExpire) return undefined;
    const fin = Date.now() + paiement.validForSeconds * 1000;
    const minuteur = setInterval(() => {
      const restant = secondesRestantes(fin, Date.now());
      setReste(restant);
      if (restant <= 0) {
        setQrExpire(true);
        clearInterval(minuteur);
      }
    }, 1000);
    return () => clearInterval(minuteur);
  }, [statutAchat, paiement, qrExpire]);

  const genererPaiement = async () => {
    if (!session) return;
    achatCommence.current = true;
    setRetour(null);
    setErreurAchat("");
    setStatutAchat("chargement");

    try {
      const res = await fetch("/api/pay/formation-cv-checkout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok || !data.qrId) {
        if (data.enConfirmation) {
          setRetour({ etat: "verification" }); // un paiement attend déjà sa confirmation : pas de nouveau QR
          setStatutAchat("inactif");
          return;
        }
        setErreurAchat(data.error || "Impossible de générer le QR de paiement. Réessayez.");
        setStatutAchat("inactif");
        return;
      }

      setPaiement(data);
      setQrExpire(false);
      setConfirmationEnCours(false);
      setReste(data.validForSeconds ?? null);
      setStatutAchat("attente");

      arreterSondage();
      const interroger = async () => {
        try {
          const statusRes = await fetch("/api/pay/formation-cv-checkout", {
            headers: { Authorization: `Bearer ${session.access_token}` },
          });
          const statusData = await statusRes.json().catch(() => ({}));

          if (statusData.status === "success") {
            setStatutAchat("succes");
            arreterSondage();
            chargerTout();
          } else if (statusData.paiementAnnonce) {
            setConfirmationEnCours(true);
          }
        } catch {
          // Panne réseau passagère du sondage : ne casse pas l'affichage,
          // la prochaine tentative reprendra normalement.
        }
      };
      interrogerRef.current = interroger;
      intervalRef.current = setInterval(interroger, POLL_INTERVAL_MS);
      // Une seule tentative automatique par commande ; le QR et les boutons restent affichés si l'application ne s'ouvre pas.
      tenterAuto(data.qrId, { deepLinkMaxit: data.deepLinkMaxit, deepLinkOm: data.deepLinkOm, deepLink: data.deepLink });
    } catch (err) {
      console.error("Erreur génération paiement formation CV :", err);
      setErreurAchat("Une erreur réseau est survenue. Vérifiez votre connexion et réessayez.");
      setStatutAchat("inactif");
    }
  };

  // Bouton « générer le paiement » (formulaire ET écran « temps écoulé ») : « Payer avec MAXIT » sur téléphone, texte habituel sur ordinateur.
  const renderBoutonGenerer = () => (
    <>
    <button
      type="button"
      onClick={genererPaiement}
      disabled={statutAchat === "chargement"}
      className="w-full py-3.5 px-6 rounded-2xl bg-orange-500 hover:bg-orange-600 disabled:opacity-60 disabled:cursor-not-allowed text-white font-extrabold text-sm flex items-center justify-center gap-2 transition-colors"
    >
      {statutAchat === "chargement" ? (
        <span className="w-4 h-4 border-2 border-white/60 border-t-transparent rounded-full animate-spin"></span>
      ) : (
        <i className="fa-solid fa-qrcode"></i>
      )}
      {libelleBoutonPaiement(estMobile, `Payer ${prixXof.toLocaleString("fr-FR")} FCFA avec Orange Money`)}
    </button>
    {aideBoutonPaiement(estMobile) && (
      <p className="text-xs text-gray-500 dark:text-gray-400 text-center mt-2">{aideBoutonPaiement(estMobile)}</p>
    )}

    </>
  );

  const nouvelEssai = () => {
    setPaiement(null);
    setStatutAchat("inactif");
    setErreurAchat("");
  };

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950 px-4 py-12 sm:py-16">
      <div className="max-w-xl mx-auto">
        <div className="text-center mb-8">
          <div className="w-16 h-16 bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 rounded-2xl flex items-center justify-center mx-auto mb-4 text-2xl">
            <i className="fa-solid fa-file-pen"></i>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-gray-900 dark:text-white">
            Formation Rédaction de CV
          </h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-2">
            Accès permanent · certification &quot;Rédacteur CV&quot; à la clé
          </p>
          {user && (
            <Link
              href="/formation-redaction-cv/modules"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline mt-3"
            >
              <span>Voir les modules de la formation</span>
              <i className="fa-solid fa-arrow-right text-[10px]"></i>
            </Link>
          )}
        </div>

        <div className="bg-white dark:bg-gray-900 rounded-3xl border border-gray-200 dark:border-gray-800 shadow-xs p-6 sm:p-8">
          {dansAppPlay ? (
            <div className="text-center py-6">
              <h2 className="text-base font-extrabold text-gray-900 dark:text-white mb-2">
                Indisponible dans l&apos;application
              </h2>
              <p className="text-sm text-gray-600 dark:text-gray-400 leading-relaxed">
                Cette formation n&apos;est pas proposée ici pour le moment.
              </p>
            </div>
          ) : !user ? (
            <div className="text-center py-6">
              <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
                Connectez-vous pour vous inscrire à la formation.
              </p>
              <Link
                href="/login"
                className="inline-block px-6 py-3 rounded-2xl bg-[#085041] hover:bg-[#0a6252] text-white font-extrabold text-sm transition"
              >
                Se connecter
              </Link>
            </div>
          ) : statutAchat === "succes" || retour?.etat === "succes" ? (
            <PaiementValide message="Vous êtes inscrit à la formation Rédaction de CV.">
              <Link href="/formation-redaction-cv/modules" className={BOUTON_PRINCIPAL}>
                Commencer la formation
              </Link>
              <Link href="/" className={BOUTON_SECONDAIRE}>
                Aller à l&apos;accueil
              </Link>
            </PaiementValide>
          ) : retour?.etat === "verification" && statutAchat === "inactif" ? (
            <PaiementAConfirmer
              enAttente={!attenteLongue}
              message={attenteLongue ? "La confirmation prend plus de temps que prévu : revenez sur cette page plus tard." : undefined}
            >
              {attenteLongue && (
                <button
                  type="button"
                  onClick={() => {
                    setAttenteLongue(false);
                    setRelance((n) => n + 1);
                  }}
                  className={BOUTON_PRINCIPAL}
                >
                  Vérifier à nouveau
                </button>
              )}
              <Link href="/" className={BOUTON_SECONDAIRE}>
                Aller à l&apos;accueil
              </Link>
            </PaiementAConfirmer>
          ) : chargement ? (
            <div className="text-center py-10">
              <span className="w-6 h-6 border-2 border-gray-300 dark:border-gray-700 border-t-transparent rounded-full animate-spin inline-block"></span>
            </div>
          ) : erreurChargement ? (
            <p className="text-xs text-red-600 dark:text-red-400 text-center py-4">{erreurChargement}</p>
          ) : inscription?.paye ? (
            <div className="text-center py-6 space-y-3">
              <div className="w-12 h-12 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 rounded-xl flex items-center justify-center mx-auto text-lg">
                <i className="fa-solid fa-check"></i>
              </div>
              <p className="text-sm font-black text-gray-900 dark:text-white">
                Vous êtes inscrit à la formation
              </p>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Payé le {formatDateFr(inscription.paye_le)}.
                {inscription.certifie
                  ? " Vous êtes certifié «Rédacteur CV»."
                  : " La liste des modules arrive dans un prochain écran."}
              </p>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Contenu de la formation */}
              <div>
                <p className="text-sm font-bold text-gray-900 dark:text-white mb-3">Ce que vous apprendrez</p>
                <ul className="space-y-2">
                  {CONTENU_FORMATION.map((point) => (
                    <li key={point} className="flex items-start gap-2.5 text-sm text-gray-700 dark:text-gray-300">
                      <i className="fa-solid fa-circle-check text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0"></i>
                      <span>{point}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="rounded-2xl p-4 border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 flex items-center justify-between">
                <span className="text-sm font-bold text-gray-700 dark:text-gray-300">Accès permanent</span>
                <span className="text-xl font-extrabold text-gray-900 dark:text-white">{prixXof.toLocaleString("fr-FR")} FCFA</span>
              </div>
              {prixXof !== MONTANT_XOF && <p className="text-[11px] font-bold text-orange-600 dark:text-orange-400 -mt-4">Prix de test, pour votre compte seulement.</p>}

              {/* Paiement */}
              <div className="pt-2 border-t border-gray-100 dark:border-gray-800">
                {retour?.etat === "recent" && (
                  <p className="mb-3 rounded-xl px-3 py-2.5 text-xs font-bold bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300" role="status">
                    Vous venez de payer ? Ne payez pas une deuxième fois : attendez, cette page se met à jour toute seule.
                  </p>
                )}
                {retour?.etat === "annule" && statutAchat === "inactif" && (
                  <p className="mb-3 rounded-xl px-3 py-2.5 text-xs font-bold bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300" role="status">
                    Paiement annulé. Aucun montant n&apos;a été débité.
                  </p>
                )}
                {statutAchat === "attente" && paiement ? (
                  <AttentePaiementQr
                    paiement={paiement}
                    resume={`${paiement.montantXof.toLocaleString("fr-FR")} FCFA`}
                    estMobile={estMobile}
                    reste={reste}
                    qrExpire={qrExpire}
                    confirmationEnCours={confirmationEnCours}
                    libelleBoutonOrdinateur={`Payer ${prixXof.toLocaleString("fr-FR")} FCFA avec Orange Money`}
                    boutonRecommencer={renderBoutonGenerer()}
                    onNouveauCode={nouvelEssai}
                  />
                ) : !orangeActif ? (
                  <p className="text-xs text-gray-500 dark:text-gray-400 text-center py-3">
                    Le paiement en ligne sera bientôt disponible.
                  </p>
                ) : (
                  <div>
                    {renderBoutonGenerer()}
                    {erreurAchat && (
                      <p className="text-xs text-red-600 dark:text-red-400 text-center mt-3">{erreurAchat}</p>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
