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
import {
  chargerMesBoutiques,
  obtenirTauxJetons,
  obtenirSoldeJetons,
  obtenirPremiumActif,
  activerPremiumMarketplace,
} from "@/lib/marketplaceData";

// Garde-fou TWA (inchangé depuis la première version de cette page) :
// Google Play Billing est écarté pour cet achat — le Sénégal ne permet pas
// l'inscription marchand Google — et un achat de jetons initié depuis
// l'app Android installée serait de toute façon un achat de contenu
// numérique fait ET livré dans l'app, donc soumis à la même politique Play
// Billing que la confection de CV (voir contextePlay.js). Le paiement ne
// doit donc jamais apparaître dans la TWA.
//
// Deux niveaux de protection :
// 1. Structurel (garanti) : cette page n'est volontairement PAS ajoutée à
//    la liste blanche WEB_ECRANS de l'app mobile Expo
//    (mobile/src/lib/webEcrans.ts) — elle est donc physiquement
//    inatteignable depuis l'app installée, quel que soit le comportement
//    du referrer.
// 2. Défense en profondeur (ce composant) : estDansAppPlay() couvre le cas
//    d'une vraie TWA Bubblewrap du même package Android
//    (com.ffacilite.app, voir public/.well-known/assetlinks.json) qui
//    afficherait un jour le site complet plutôt qu'un WebView applicatif
//    restreint — même détection déjà éprouvée par PricingModal.js.
//
// Message affiché dans ce cas : AUCUNE mention d'un autre moyen de payer
// ni d'une URL à ouvrir ailleurs — la règle anti-steering de Google
// interdit jusqu'à l'allusion (voir PricingModal.js, même raisonnement).
const POLL_INTERVAL_MS = 4000;

function formatDateFr(iso) {
  return new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
}

export default function PremiumClient({ orangeActif = false }) {
  const { user, session } = useAuth();

  // document.referrer / sessionStorage ne peuvent pas être lus au rendu
  // serveur — useSyncExternalStore évite l'aller-retour "affiche le
  // paiement, puis le masque dans un effet", qui le ferait apparaître le
  // temps d'une image dans l'app. Même patron que PricingModal.js.
  const dansAppPlay = useSyncExternalStore(
    () => () => {},
    () => estDansAppPlay(),
    () => false
  );

  const [chargement, setChargement] = useState(true);
  const [boutique, setBoutique] = useState(null);
  const [taux, setTaux] = useState(null);
  const [soldeJetons, setSoldeJetons] = useState(0);
  const [premiumActif, setPremiumActif] = useState(null);
  const [erreurChargement, setErreurChargement] = useState("");

  const [quantiteAchat, setQuantiteAchat] = useState(10);
  const [paiement, setPaiement] = useState(null);
  const [statutAchat, setStatutAchat] = useState("inactif"); // inactif | chargement | attente | succes | echec
  const [erreurAchat, setErreurAchat] = useState("");
  const intervalRef = useRef(null);

  // Paiement connu du serveur en dehors du QR affiché ici : retour depuis Orange (?statut=succes|annule&commande=<id>) ou page rouverte après
  // un paiement récent. La page LIT l'état de la commande, elle ne crédite jamais sur la seule foi de ce retour (seule la confirmation
  // serveur auprès d'Orange crédite).
  const [retour, setRetour] = useState(null); // { etat: "verification" | "recent" | "succes" | "echec" | "annule", commande, jetons? }
  const [attenteLongue, setAttenteLongue] = useState(false); // plus de 10 minutes sans confirmation : on arrête de redemander
  const [relance, setRelance] = useState(0); // « Vérifier à nouveau »
  const retourLu = useRef(false);
  const achatCommence = useRef(false);
  const [qrExpire, setQrExpire] = useState(false);
  const [confirmationEnCours, setConfirmationEnCours] = useState(false); // Orange a annoncé le paiement, pas encore confirmé
  const [reste, setReste] = useState(null); // secondes restantes avant la fin de validité du QR affiché
  const interrogerRef = useRef(null);

  const [activationEnCours, setActivationEnCours] = useState(false);
  const [erreurActivation, setErreurActivation] = useState("");

  const chargerTout = useCallback(async () => {
    if (!user?.id) {
      setChargement(false);
      return;
    }
    setChargement(true);
    setErreurChargement("");
    try {
      const [boutiques, tauxCourant] = await Promise.all([chargerMesBoutiques(user.id), obtenirTauxJetons()]);
      const maBoutique = boutiques[0] || null;
      setBoutique(maBoutique);
      setTaux(tauxCourant);

      if (maBoutique) {
        const [solde, actif] = await Promise.all([
          obtenirSoldeJetons(maBoutique.id),
          obtenirPremiumActif(maBoutique.id),
        ]);
        setSoldeJetons(solde);
        setPremiumActif(actif);
      }
    } catch (err) {
      setErreurChargement(err.message || "Impossible de charger vos informations.");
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
    actif: statutAchat === "attente" && Boolean(paiement) && !qrExpire,
    interroger: () => interrogerRef.current?.(),
  });

  useEffect(() => () => arreterSondage(), [arreterSondage]);

  const lireCommande = useCallback(
    async (requete) => {
      const res = await fetch(`/api/pay/jetons-checkout?${requete}`, { headers: { Authorization: `Bearer ${session?.access_token}` } });
      return { code: res.status, ...(await res.json().catch(() => ({}))) };
    },
    [session]
  );

  // Vrai si la réponse est définitive (validé ou échoué).
  const appliquerStatut = useCallback(
    (data, commande) => {
      if (data.status === "success") {
        if (typeof data.solde === "number") setSoldeJetons(data.solde);
        setRetour({ etat: "succes", commande, jetons: data.jetons });
        chargerTout();
        return true;
      }
      if (data.status === "failed") {
        setRetour({ etat: "echec", commande });
        return true;
      }
      return false;
    },
    [chargerTout]
  );

  // À l'ouverture de la page, une seule fois : retour depuis Orange, ou paiement des dernières minutes si la page a été rouverte.
  useEffect(() => {
    if (!session || retourLu.current) return;
    retourLu.current = true;
    const params = new URLSearchParams(window.location.search);
    const statut = params.get("statut");
    const commande = params.get("commande");
    if (statut === "succes" && commande) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- état lu une seule fois dans l'adresse (?statut=), absent au rendu serveur
      setRetour({ etat: "verification", commande });
      return;
    }
    if (statut === "annule") {
      setRetour({ etat: "annule", commande });
      if (!commande) return;
      lireCommande(`transactionId=${encodeURIComponent(commande)}`)
        .then((data) => {
          if (!appliquerStatut(data, commande) && data.paiementAnnonce) setRetour({ etat: "verification", commande });
        })
        .catch(() => {});
      return;
    }
    lireCommande("recent=1")
      .then((data) => {
        if (achatCommence.current || !data.transactionId) return;
        if (data.status === "success") appliquerStatut(data, data.transactionId);
        else if (data.status === "pending") setRetour({ etat: data.paiementAnnonce ? "verification" : "recent", commande: data.transactionId });
      })
      .catch(() => {});
  }, [session, lireCommande, appliquerStatut]);

  // Tant que ce paiement n'est pas tranché : la page le redemande toute seule, et tout de suite quand le client y revient.
  const commandeSuivie = retour?.etat === "verification" || retour?.etat === "recent" ? retour.commande : null;
  useEffect(() => {
    if (!commandeSuivie || !session) return undefined;
    let essais = 0;
    let arrete = false;
    const verifier = async () => {
      try {
        const data = await lireCommande(`transactionId=${encodeURIComponent(commandeSuivie)}`);
        if (arrete) return;
        if (data.code === 404) setRetour(null); // commande inconnue ou d'un autre compte
        else if (!appliquerStatut(data, commandeSuivie) && data.paiementAnnonce) setRetour({ etat: "verification", commande: commandeSuivie });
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
        clearInterval(minuteur); // ~10 min ; le rattrapage serveur prend ensuite le relais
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
  }, [commandeSuivie, session, relance, lireCommande, appliquerStatut]);

  // Validité du QR (5 minutes) : compte à rebours ; à zéro, le QR est MASQUÉ (plus scannable depuis la page) et le bouton est proposé de nouveau.
  // L'interrogation du statut continue : un paiement réussi, même confirmé après ce délai, est crédité par le serveur et s'affiche ici.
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
    if (!session || !boutique) return;
    achatCommence.current = true;
    setRetour(null);
    setErreurAchat("");
    setStatutAchat("chargement");

    try {
      const res = await fetch("/api/pay/jetons-checkout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ storeId: boutique.id, quantiteJetons: quantiteAchat }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok || !data.qrId) {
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
          const statusRes = await fetch(`/api/pay/jetons-checkout?transactionId=${data.transactionId}`, {
            headers: { Authorization: `Bearer ${session.access_token}` },
          });
          const statusData = await statusRes.json().catch(() => ({}));

          if (statusData.status === "success") {
            if (typeof statusData.solde === "number") setSoldeJetons(statusData.solde);
            setStatutAchat("succes");
            arreterSondage();
            chargerTout();
          } else if (statusData.status === "failed") {
            setStatutAchat("echec");
            arreterSondage();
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
      tenterAuto(data.transactionId, { deepLinkMaxit: data.deepLinkMaxit, deepLinkOm: data.deepLinkOm, deepLink: data.deepLink });
    } catch (err) {
      console.error("Erreur génération paiement jetons :", err);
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
      {libelleBoutonPaiement(estMobile, "Générer mon QR de paiement Orange Money")}
    </button>
    {aideBoutonPaiement(estMobile) && (
      <p className="text-xs text-gray-500 dark:text-gray-400 text-center mt-2">{aideBoutonPaiement(estMobile)}</p>
    )}

    </>
  );

  const nouvelAchat = () => {
    arreterSondage();
    setPaiement(null);
    setStatutAchat("inactif");
    setRetour(null);
    setAttenteLongue(false);
    setErreurAchat("");
    setErreurActivation("");
    // Retire ?statut=…&commande=… : recharger la page ne doit pas réafficher l'ancien retour.
    window.history.replaceState(null, "", window.location.pathname);
  };

  const activerPremium = async () => {
    if (!boutique) return;
    setErreurActivation("");
    setActivationEnCours(true);
    try {
      await activerPremiumMarketplace(boutique.id);
      await chargerTout();
    } catch (err) {
      setErreurActivation(err.message || "Impossible d'activer Premium Locaux.");
    } finally {
      setActivationEnCours(false);
    }
  };

  const jetonsRequis = taux?.jetons_requis_premium_an ?? null;
  const soldeSuffisant = jetonsRequis != null && soldeJetons >= jetonsRequis;
  const jetonsAjoutes = statutAchat === "succes" ? paiement?.quantiteJetons : retour?.jetons;
  const paiementValide = statutAchat === "succes" || retour?.etat === "succes";
  const aConfirmer = retour?.etat === "verification" && statutAchat === "inactif";
  const activationPossible = !chargement && Boolean(boutique) && !premiumActif && soldeSuffisant;
  const phraseAjout = jetonsAjoutes === 1 ? "Votre jeton a été ajouté" : jetonsAjoutes ? `Vos ${jetonsAjoutes} jetons ont été ajoutés` : "Vos jetons ont été ajoutés";

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950 px-4 py-12 sm:py-16">
      <div className="max-w-xl mx-auto">
        <div className="text-center mb-8">
          <div className="w-16 h-16 bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 rounded-2xl flex items-center justify-center mx-auto mb-4 text-2xl">
            <i className="fa-solid fa-crown"></i>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-gray-900 dark:text-white">
            Premium Locaux
          </h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-2">
            Jetons rechargeables pour mettre votre boutique en avant sur la carte et la recherche.
          </p>
        </div>

        <div className="bg-white dark:bg-gray-900 rounded-3xl border border-gray-200 dark:border-gray-800 shadow-xs p-6 sm:p-8">
          {dansAppPlay ? (
            <div className="text-center py-6">
              <h2 className="text-base font-extrabold text-gray-900 dark:text-white mb-2">
                Indisponible dans l&apos;application
              </h2>
              <p className="text-sm text-gray-600 dark:text-gray-400 leading-relaxed">
                Premium Locaux n&apos;est pas proposé ici pour le moment.
              </p>
            </div>
          ) : !user ? (
            <p className="text-sm text-center text-gray-500 dark:text-gray-400 py-4">
              Connectez-vous pour gérer les jetons de votre boutique.
            </p>
          ) : paiementValide ? (
            <PaiementValide message={`${phraseAjout}. Nouveau solde : ${soldeJetons} jeton${soldeJetons > 1 ? "s" : ""}.`}>
              {premiumActif && <p className="text-xs font-bold text-emerald-700 dark:text-emerald-300 mb-1">Premium Locaux est actif.</p>}
              {activationPossible && (
                <>
                  <button
                    type="button"
                    onClick={activerPremium}
                    disabled={activationEnCours}
                    className="w-full py-3.5 px-6 rounded-2xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white font-extrabold text-sm flex items-center justify-center gap-2 transition-colors"
                  >
                    {activationEnCours ? (
                      <span className="w-4 h-4 border-2 border-white/60 border-t-transparent rounded-full animate-spin"></span>
                    ) : (
                      <i className="fa-solid fa-crown"></i>
                    )}
                    Activer Premium
                  </button>
                  <p className="text-[11px] text-gray-500 dark:text-gray-400 mb-1">Utilise {jetonsRequis} jetons.</p>
                </>
              )}
              {erreurActivation && <p className="text-xs text-red-600 dark:text-red-400">{erreurActivation}</p>}
              <button type="button" onClick={nouvelAchat} className={BOUTON_PRINCIPAL}>
                Acheter d&apos;autres jetons
              </button>
              <Link href="/" className={BOUTON_SECONDAIRE}>
                Aller à l&apos;accueil
              </Link>
            </PaiementValide>
          ) : aConfirmer ? (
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
          ) : !boutique ? (
            <div className="text-center py-6">
              <p className="text-sm font-bold text-gray-900 dark:text-white">
                Vous n&apos;avez pas encore de boutique
              </p>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-2 mb-4">
                Premium Locaux s&apos;active sur une boutique — ouvrez la vôtre d&apos;abord, gratuitement.
              </p>
              <Link
                href="/marketplace?onglet=vendre"
                className="inline-block px-6 py-3 rounded-2xl bg-[#10E688] hover:bg-[#0fd57d] text-gray-950 font-extrabold text-sm transition"
              >
                Ouvrir ma boutique
              </Link>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Statut Premium actuel */}
              <div
                className={`rounded-2xl p-4 border ${
                  premiumActif
                    ? "bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/50"
                    : "bg-gray-50 dark:bg-gray-800/60 border-gray-200 dark:border-gray-700"
                }`}
              >
                <p className={`text-sm font-black ${premiumActif ? "text-emerald-700 dark:text-emerald-300" : "text-gray-700 dark:text-gray-300"}`}>
                  {premiumActif ? "Premium Locaux actif" : "Premium Locaux non actif"}
                </p>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                  {premiumActif
                    ? `Valable jusqu'au ${formatDateFr(premiumActif.date_expiration)}. Priorité de position sur la carte et la recherche.`
                    : "Activez-le en dépensant vos jetons pour mettre votre boutique en avant pendant 1 an."}
                </p>
              </div>

              {/* Solde de jetons */}
              <div className="flex items-center justify-between px-1">
                <span className="text-sm font-bold text-gray-700 dark:text-gray-300">Solde de jetons</span>
                <span className="text-xl font-extrabold text-gray-900 dark:text-white">{soldeJetons}</span>
              </div>

              {/* Activation Premium */}
              {!premiumActif && (
                <div>
                  <button
                    type="button"
                    onClick={activerPremium}
                    disabled={!soldeSuffisant || activationEnCours}
                    className="w-full py-3.5 px-6 rounded-2xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 disabled:cursor-not-allowed text-white font-extrabold text-sm flex items-center justify-center gap-2 transition-colors"
                  >
                    {activationEnCours ? (
                      <span className="w-4 h-4 border-2 border-white/60 border-t-transparent rounded-full animate-spin"></span>
                    ) : (
                      <i className="fa-solid fa-crown"></i>
                    )}
                    {jetonsRequis != null
                      ? `Activer Premium pour ${jetonsRequis} jetons`
                      : "Activer Premium Locaux"}
                  </button>
                  {!soldeSuffisant && jetonsRequis != null && (
                    <p className="text-[11px] text-gray-400 dark:text-gray-600 text-center mt-2">
                      Il vous manque {jetonsRequis - soldeJetons} jeton{jetonsRequis - soldeJetons > 1 ? "s" : ""}.
                    </p>
                  )}
                  {erreurActivation && (
                    <p className="text-xs text-red-600 dark:text-red-400 text-center mt-2">{erreurActivation}</p>
                  )}
                </div>
              )}

              <div className="pt-2 border-t border-gray-100 dark:border-gray-800">
                <p className="text-sm font-bold text-gray-900 dark:text-white mb-3">Acheter des jetons</p>

                {retour?.etat === "recent" && (
                  <p className="mb-3 rounded-xl px-3 py-2.5 text-xs font-bold bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300" role="status">
                    Vous venez de payer ? Ne payez pas une deuxième fois : attendez, cette page se met à jour toute seule.
                  </p>
                )}
                {(retour?.etat === "echec" || retour?.etat === "annule") && statutAchat === "inactif" && (
                  <p className="mb-3 rounded-xl px-3 py-2.5 text-xs font-bold bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300" role="status">
                    {retour.etat === "echec" ? "Le paiement n'a pas abouti. Vous pouvez recommencer." : "Paiement annulé. Aucun montant n'a été débité."}
                  </p>
                )}

                {statutAchat === "attente" && paiement ? (
                  <AttentePaiementQr
                    paiement={paiement}
                    resume={`${paiement.quantiteJetons} jeton${paiement.quantiteJetons > 1 ? "s" : ""} · ${paiement.montantXof} FCFA`}
                    estMobile={estMobile}
                    reste={reste}
                    qrExpire={qrExpire}
                    confirmationEnCours={confirmationEnCours}
                    libelleBoutonOrdinateur="Générer mon QR de paiement Orange Money"
                    boutonRecommencer={renderBoutonGenerer()}
                  />
                ) : !orangeActif ? (
                  <p className="text-xs text-gray-500 dark:text-gray-400 text-center py-3">
                    Le paiement en ligne sera bientôt disponible.
                  </p>
                ) : (
                  <div>
                    <div className="flex items-center gap-3 mb-3">
                      <input
                        type="number"
                        min={1}
                        step={1}
                        value={quantiteAchat}
                        onChange={(e) => setQuantiteAchat(Math.max(1, parseInt(e.target.value, 10) || 1))}
                        className="w-24 px-3 py-2.5 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm font-bold text-center"
                      />
                      <span className="text-xs text-gray-500 dark:text-gray-400">
                        jeton{quantiteAchat > 1 ? "s" : ""}
                        {taux && ` · ${quantiteAchat * taux.cout_jeton_fcfa} FCFA`}
                      </span>
                    </div>
                    {renderBoutonGenerer()}
                    {statutAchat === "echec" && (
                      <p className="text-xs text-red-600 dark:text-red-400 text-center mt-3">
                        Le paiement n&apos;a pas abouti. Vous pouvez réessayer.
                      </p>
                    )}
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
