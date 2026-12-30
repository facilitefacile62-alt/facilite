"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/lib/supabase";
import { estDansAppPlay } from "@/lib/contextePlay";
import { useOuvertureAppPaiement } from "@/lib/useOuvertureAppPaiement";
import AttentePaiementQr from "@/components/AttentePaiementQr";
import { secondesRestantes } from "@/lib/validiteQr";
import { libelleBoutonPaiement } from "@/lib/ouvertureAppPaiement";
import { textesDe } from "@/lib/paiement/textes";
import { normaliserTelephoneSn } from "@/lib/paiement/telephone";

// FStore : services rédigés pour vous (CV, lettres, demandes, traductions), payés sur le SITE. Garde-fous :
//  • aucune route ni écran de l'application mobile (mobile/src/lib/webEcrans.ts ne le liste pas) ; et si la page est un jour atteinte depuis une
//    TWA Android (estDansAppPlay), elle se masque, sans aucune mention d'un autre moyen de payer (même défense que /premium) ;
//  • le montant affiché vient du serveur (props `offres`), celui facturé aussi : le navigateur n'envoie que le service et le moyen de paiement ;
//  • « payée » ne vient JAMAIS de l'adresse de retour (?statut=…, jamais lue) ni du navigateur : seulement de l'état de la commande lu en base
//    par le serveur (GET /api/fstore/commandes/[id]).

const INTERROGATION_MS = 4000;
const VERIFICATION_TOUTES_LES = 5; // une demande de vérification auprès du fournisseur toutes les ~20 s (le serveur limite aussi à 15 s)
// Commande en attente mémorisée sur cet appareil : au retour de Wave ou Max it, même sans l'adresse de retour, on la retrouve.
const CLE_ATTENTE = "fstore-commande-en-attente";
const CLE_NUMERO = "fstore-numero"; // suivi de l'identifiant du compte
const memoire = {
  lire: () => { try { return window.localStorage.getItem(CLE_ATTENTE); } catch { return null; } },
  ecrire: (id) => { try { window.localStorage.setItem(CLE_ATTENTE, id); } catch {} },
  oublier: () => { try { window.localStorage.removeItem(CLE_ATTENTE); } catch {} },
  numero: (compte, valeur) => { try { window.localStorage.setItem(`${CLE_NUMERO}-${compte}`, valeur); } catch {} },
};
const STATUTS_FINAUX = ["payee", "echouee", "annulee", "remboursee"];
const WHATSAPP_AFFICHE = "77 140 08 32";
const WHATSAPP_LIEN = "https://wa.me/221771400832";

const formaterXof = (n) => `${Number(n).toLocaleString("fr-FR")} F`;
const identifiantValide = (v) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v || "");

// Logos dans public/paiement/ (fournis par le propriétaire) ; si une image manque, le bouton garde le nom et la couleur.
const RESEAUX = [
  { id: "wave_sn", nom: "Wave", logo: "/paiement/wave.jpg", classe: "bg-[#1DC8FF] hover:bg-[#10b6ec] text-black" },
  { id: "orange_sn", nom: "Orange Money", logo: "/paiement/orange-money.png", classe: "bg-[#FF7900] hover:bg-[#e66d00] text-black" },
];

// Le total, frais compris, toujours AVANT le paiement ; le détail en petit.
function Total({ devis, t }) {
  if (!devis) return null;
  return (
    <div className="mb-4" data-testid="a-payer">
      <p className="text-xl font-black text-gray-900 dark:text-white">{t.aPayer} : {formaterXof(devis.totalXof)}</p>
      <p className="text-xs text-gray-500 dark:text-gray-400">
        {devis.fraisAjoutes ? `${formaterXof(devis.montantXof)} + ${formaterXof(devis.fraisXof)} ${t.frais} (${String(devis.pourcentageFrais).replace(".", ",")} %)` : t.fraisInclus}
      </p>
    </div>
  );
}

export default function FstoreClient({ offres, wolofPropose = false }) {
  const { user, session, profile, loading, refreshProfile } = useAuth();
  const [langue, setLangue] = useState("fr");
  const t = textesDe(wolofPropose ? langue : "fr");
  const [numeroSaisi, setNumeroSaisi] = useState(null); // null = pas encore touché : on montre le numéro du compte
  // Le numéro vient du compte ; on ne le demande que s'il manque, n'est pas un numéro du Sénégal, ou a été refusé.
  const numeroDuCompte = normaliserTelephoneSn(profile?.phone) ?? normaliserTelephoneSn(user?.phone);
  const [numeroRefuse, setNumeroRefuse] = useState(false);
  const [numeroEnregistre, setNumeroEnregistre] = useState(null);
  // Numéro donné une fois sur cet appareil : gardé même si le compte ne peut pas l'enregistrer (déjà pris, ou autre numéro de contact).
  const numeroMemorise = useSyncExternalStore(
    () => () => {},
    () => (user ? normaliserTelephoneSn(window.localStorage.getItem(`${CLE_NUMERO}-${user.id}`)) : null),
    () => null
  );
  const numeroConnu = numeroEnregistre ?? numeroDuCompte ?? numeroMemorise;
  const compteCharge = !user || profile?.id === user.id || !loading;
  const [detailOuvert, setDetailOuvert] = useState(false);
  const envoiEnCours = useRef(false);
  const dansAppPlay = useSyncExternalStore(
    () => () => {},
    () => estDansAppPlay(),
    () => false
  );

  const [service, setService] = useState(null);
  const [details, setDetails] = useState({});
  const [phase, setPhase] = useState("choix"); // choix | creation | attente | termine
  const [erreur, setErreur] = useState("");
  const [paiement, setPaiement] = useState(null); // réponse de création (QR ou adresse de la page de paiement)
  const [commande, setCommande] = useState(null); // état LU EN BASE : { commandeId, statut, livraison, service, totalXof }
  const [qrExpire, setQrExpire] = useState(false);
  const [reste, setReste] = useState(null);
  const compteur = useRef(0);
  const minuteur = useRef(null);
  const interrogerRef = useRef(null);
  const commandeIdRef = useRef(null);

  // Appareil réel ; en cas de doute, « ordinateur » (le parcours qui marche partout).
  const { estMobile, tenterAuto } = useOuvertureAppPaiement({ actif: phase === "attente", interroger: () => interrogerRef.current?.() });
  // Sur téléphone : aucun champ si le numéro est connu ; sinon on le demande UNE fois, avant de montrer les boutons.
  const etapeNumero = estMobile && (!numeroConnu || numeroRefuse);
  const numero = estMobile && !etapeNumero ? numeroConnu : (numeroSaisi ?? numeroConnu ?? "");

  // Enregistre le numéro : dans le compte s'il n'y en a pas (jamais à la place d'un autre numéro de contact), et sur cet appareil.
  const enregistrerNumero = async (saisi) => {
    const propre = normaliserTelephoneSn(saisi);
    if (!propre) return false;
    setNumeroEnregistre(propre);
    memoire.numero(user.id, propre);
    if (!profile?.phone) {
      const { error } = await supabase.from("profiles").update({ phone: propre }).eq("id", user.id);
      if (!error) refreshProfile?.();
    }
    return true;
  };

  const continuer = async () => {
    setErreur("");
    if (await enregistrerNumero(numeroSaisi ?? "")) setNumeroRefuse(false);
    else setErreur("numeroInvalide");
  };

  const arreter = useCallback(() => {
    if (minuteur.current) clearInterval(minuteur.current);
    minuteur.current = null;
    interrogerRef.current = null;
  }, []);
  useEffect(() => () => arreter(), [arreter]);

  // Lit l'état RÉEL de la commande (base de données). `verifier` demande au serveur de contrôler le paiement auprès du fournisseur.
  const lireEtat = useCallback(
    async (id, verifier) => {
      if (!session || !identifiantValide(id)) return null;
      try {
        const res = await fetch(`/api/fstore/commandes/${id}${verifier ? "?verifier=1" : ""}`, { headers: { Authorization: `Bearer ${session.access_token}` } });
        if (!res.ok) return null;
        return await res.json();
      } catch {
        return null; // panne réseau passagère : la prochaine interrogation reprendra
      }
    },
    [session]
  );

  const surveiller = useCallback(
    (id) => {
      arreter();
      commandeIdRef.current = id;
      compteur.current = 0;
      const interroger = async () => {
        compteur.current += 1;
        const etat = await lireEtat(id, compteur.current % VERIFICATION_TOUTES_LES === 0);
        if (!etat) return;
        setCommande(etat);
        if (STATUTS_FINAUX.includes(etat.statut)) {
          arreter();
          memoire.oublier();
          setPhase("termine");
        }
      };
      interrogerRef.current = interroger;
      minuteur.current = setInterval(interroger, INTERROGATION_MS);
      interroger();
    },
    [arreter, lireEtat]
  );

  // Retour sur le site après le paiement (ou page rouverte) : l'adresse ne donne QUE l'identifiant de la commande ; son statut est relu en base.
  useEffect(() => {
    if (!session || commandeIdRef.current) return;
    const deLAdresse = new URLSearchParams(window.location.search).get("commande");
    const id = deLAdresse ?? memoire.lire();
    if (!identifiantValide(id)) return;
    commandeIdRef.current = id;
    (async () => {
      const etat = await lireEtat(id, true);
      if (!etat) {
        if (deLAdresse) setErreur("introuvable");
        else commandeIdRef.current = null;
        return;
      }
      if (STATUTS_FINAUX.includes(etat.statut)) {
        memoire.oublier();
        // Une ancienne commande annulée, retrouvée en mémoire, ne s'affiche pas : la personne voit le catalogue.
        if (!deLAdresse && etat.statut !== "payee") {
          commandeIdRef.current = null;
          return;
        }
        setCommande(etat);
        setPhase("termine");
      } else {
        setCommande(etat);
        setPhase("attente");
        surveiller(id);
      }
    })();
  }, [session, lireEtat, surveiller]);

  // Compte à rebours du QR Orange (code valable quelques minutes) ; la page continue d'interroger le serveur après son expiration.
  useEffect(() => {
    if (phase !== "attente" || !paiement?.validForSeconds || qrExpire) return undefined;
    const fin = Date.now() + paiement.validForSeconds * 1000;
    const t = setInterval(() => {
      const restant = secondesRestantes(fin, Date.now());
      setReste(restant);
      if (restant <= 0) {
        setQrExpire(true);
        clearInterval(t);
      }
    }, 1000);
    return () => clearInterval(t);
  }, [phase, paiement, qrExpire]);

  // Un appui sur « Payer avec … » : la commande part, puis redirection chez l'opérateur, ou attente de la validation sur le téléphone.
  const payer = async (moyenId, reseau) => {
    if (!session || !service || envoiEnCours.current) return;
    envoiEnCours.current = true; // anti double appui, avant même le réaffichage
    setErreur("");
    setPhase("creation");
    if (reseau && !estMobile) enregistrerNumero(numero); // ordinateur : le numéro tapé est gardé sans bloquer le paiement
    try {
      const res = await fetch("/api/fstore/commandes", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ serviceId: service.id, fournisseurId: moyenId, details, ...(reseau ? { reseau, telephone: numero } : {}) }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 409 && identifiantValide(data.commandeId)) {
        memoire.ecrire(data.commandeId);
        setPaiement(null);
        setPhase("attente");
        surveiller(data.commandeId);
        return;
      }
      if (!res.ok || !data.commandeId) {
        if (data.code === "NUMERO") setNumeroRefuse(true);
        setErreur(data.code === "NUMERO" ? "numeroInvalide" : res.status === 429 ? "patientez" : res.status === 503 ? "indisponible" : "echec");
        setPhase("choix");
        return;
      }
      memoire.ecrire(data.commandeId);
      setPaiement({ ...data, reseau });
      setCommande({ commandeId: data.commandeId, statut: "en_attente", livraison: null, service: data.service, totalXof: data.totalXof });
      setQrExpire(false);
      setReste(data.validForSeconds ?? null);
      setPhase("attente");
      window.history.replaceState(null, "", `/fstore?commande=${data.commandeId}`); // un retour arrière reprend la commande
      surveiller(data.commandeId);
      if (data.urlPaiement) window.location.assign(data.urlPaiement);
      else if (data.qrCodeBase64) tenterAuto(data.commandeId, { deepLinkMaxit: data.deepLinkMaxit, deepLinkOm: data.deepLinkOm });
    } catch {
      setErreur("reseau");
      setPhase("choix");
    } finally {
      envoiEnCours.current = false;
    }
  };

  const nomReseau = RESEAUX.find((r) => r.id === paiement?.reseau)?.nom ?? "";

  // Annule la commande encore ouverte (le serveur refuse une commande déjà payée) puis revient au choix.
  const recommencer = async () => {
    arreter();
    const id = commandeIdRef.current;
    if (session && identifiantValide(id)) {
      // Vérifié avant d'annuler : si le paiement est passé entre-temps, on l'affiche au lieu d'en préparer un autre.
      const etat = await lireEtat(id, true);
      if (etat?.statut === "payee") {
        memoire.oublier();
        setCommande(etat);
        setPhase("termine");
        return;
      }
      await fetch(`/api/fstore/commandes/${id}`, { method: "DELETE", headers: { Authorization: `Bearer ${session.access_token}` } }).catch(() => {});
    }
    commandeIdRef.current = null;
    memoire.oublier();
    window.history.replaceState(null, "", "/fstore");
    setPaiement(null);
    setCommande(null);
    setQrExpire(false);
    setErreur("");
    setPhase("choix");
  };

  const verifierMaintenant = async () => {
    const id = commandeIdRef.current;
    const etat = await lireEtat(id, true);
    if (!etat) return setErreur("reseau");
    setErreur("");
    setCommande(etat);
    if (STATUTS_FINAUX.includes(etat.statut)) {
      arreter();
      memoire.oublier();
      setPhase("termine");
    }
  };

  const fermer = () => {
    setService(null);
    setDetailOuvert(false);
    setErreur("");
  };

  const enveloppe = "bg-white dark:bg-gray-900 rounded-3xl border border-gray-200 dark:border-gray-800 shadow-xs p-6 sm:p-8";

  if (dansAppPlay) {
    return (
      <main className="max-w-xl mx-auto px-4 py-10">
        <div className={`${enveloppe} text-center`}>
          <h1 className="text-base font-extrabold text-gray-900 dark:text-white mb-2">Indisponible dans l&apos;application</h1>
          <p className="text-sm text-gray-600 dark:text-gray-400">Ces services ne sont pas proposés ici pour le moment.</p>
        </div>
      </main>
    );
  }

  return (
    <main className="max-w-3xl mx-auto px-4 py-10" data-testid="fstore">
      <div className="flex items-center justify-between gap-3 mb-1">
        <h1 className="text-2xl font-black text-gray-900 dark:text-white">FStore</h1>
        {wolofPropose && (
          <button type="button" onClick={() => setLangue((l) => (l === "fr" ? "wo" : "fr"))} className="text-xs font-bold underline" data-testid="langue">
            {langue === "fr" ? "Wolof" : "Français"}
          </button>
        )}
      </div>
      <p className="text-sm text-gray-500 dark:text-gray-400 mb-6">{t.accroche}</p>

      {phase === "termine" && commande ? (
        <div className={`${enveloppe} text-center space-y-3`} data-testid="fstore-resultat">
          {commande.statut === "payee" ? (
            <>
              <p className="text-2xl font-black text-emerald-700 dark:text-emerald-400">{t.paye}</p>
              <p className="text-sm text-gray-700 dark:text-gray-300">
                {commande.service?.libelle} · {formaterXof(commande.totalXof)}
              </p>
              <p className="text-base font-bold text-gray-900 dark:text-white">{commande.livraison === "livree" ? t.livre : t.prepare}</p>
              {commande.livraison !== "livree" && <p className="text-sm text-gray-700 dark:text-gray-300">{t.livraison}</p>}
            </>
          ) : commande.statut === "remboursee" ? (
            <p className="text-base font-bold text-gray-900 dark:text-white">{t.rendu}</p>
          ) : (
            <>
              <p className="text-base font-black text-red-700 dark:text-red-400">{t.pasPaye}</p>
              <button type="button" onClick={recommencer} className="px-5 py-3 rounded-2xl bg-[#085041] hover:bg-[#0a6252] text-white font-extrabold text-sm">
                {t.recommencer}
              </button>
            </>
          )}
          <p className="text-xs text-gray-500 dark:text-gray-400">
            <a href={WHATSAPP_LIEN} className="underline font-bold" rel="noopener noreferrer">
              {t.aide} {WHATSAPP_AFFICHE}
            </a>
          </p>
        </div>
      ) : phase === "attente" || phase === "creation" ? (
        <div className={enveloppe} data-testid="fstore-attente">
          {paiement?.qrCodeBase64 ? (
            <AttentePaiementQr
              paiement={paiement}
              resume={`${paiement.service?.libelle} · ${formaterXof(paiement.totalXof)}`}
              estMobile={estMobile}
              reste={reste}
              qrExpire={qrExpire}
              libelleBoutonOrdinateur="Générer un nouveau code"
              boutonRecommencer={
                <button type="button" onClick={recommencer} className="px-5 py-3 rounded-2xl bg-orange-500 hover:bg-orange-600 text-white font-extrabold text-sm">
                  {libelleBoutonPaiement(estMobile, "Générer un nouveau code")}
                </button>
              }
              onNouveauCode={recommencer}
            />
          ) : (
            <div className="text-center space-y-3 py-4">
              <span className="w-8 h-8 border-2 border-gray-300 dark:border-gray-700 border-t-transparent rounded-full animate-spin inline-block"></span>
              {phase === "attente" && (
                <>
                  <p className="text-lg font-black text-gray-900 dark:text-white">{paiement?.validerSurTelephone ? t.validez : t.enAttente}</p>
                  {paiement?.validerSurTelephone && <p className="text-sm text-gray-700 dark:text-gray-300">{t.attente}</p>}
                  <button type="button" onClick={verifierMaintenant} data-testid="verifier" className="block w-full px-6 py-4 rounded-2xl bg-[#085041] text-white font-extrabold text-base">
                    {t.verifier}
                  </button>
                  {paiement?.urlPaiement && (
                    <a href={paiement.urlPaiement} rel="noopener noreferrer" data-testid="aller-payer" className="block text-sm font-bold underline">
                      {t.payerAvec} {nomReseau}
                    </a>
                  )}
                  <button type="button" onClick={recommencer} className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline">
                    {t.recommencer}
                  </button>
                  {erreur && <p className="text-sm font-bold text-red-600 dark:text-red-400" role="alert">{t[erreur] ?? t.echec}</p>}
                </>
              )}
            </div>
          )}
        </div>
      ) : (
        <>
          {offres.categories.map((categorie) => (
            <section key={categorie.id} className="mb-8">
              <h2 className="text-base font-extrabold text-gray-900 dark:text-white mb-3">{categorie.libelle}</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {categorie.services.map((s) => {
                  const choisi = service?.id === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      data-testid={`service-${s.id}`}
                      aria-pressed={choisi}
                      onClick={() => {
                        setService(s);
                        setDetails({});
                        setErreur("");
                      }}
                      className={`text-left rounded-2xl border p-4 transition ${choisi ? "border-[#085041] ring-2 ring-[#085041]/30 bg-emerald-50/40 dark:bg-emerald-950/20" : "border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 hover:border-gray-400"}`}
                    >
                      <span className="block text-sm font-extrabold text-gray-900 dark:text-white">{s.libelle}</span>
                      <span className="block text-sm font-black text-gray-900 dark:text-white mt-1">{formaterXof(s.prixXof)}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}

          {service && (
            <div className="fixed inset-0 z-[10000] flex items-end justify-center bg-black/50" onClick={fermer}>
              <section role="dialog" aria-modal="true" aria-label={t.choisir} data-testid="fstore-commande" onClick={(e) => e.stopPropagation()} className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-t-3xl bg-white dark:bg-gray-900 p-5 pb-8">
                <div className="flex items-start justify-between gap-3 mb-3">
                  <h2 className="text-lg font-black text-gray-900 dark:text-white">{t.choisir}</h2>
                  <button type="button" onClick={fermer} aria-label={t.fermer} className="text-2xl leading-none px-2">×</button>
                </div>
                <p className="text-sm font-bold text-gray-700 dark:text-gray-300 mb-1">{service.libelle}</p>
                <Total devis={service.devis.find((d) => d.fournisseurId === offres.moyens[0]?.id)} t={t} />

                {!user ? (
                  <Link href="/login" className="block text-center px-6 py-4 rounded-2xl bg-[#085041] text-white font-extrabold text-base">
                    {t.connexion}
                  </Link>
                ) : !compteCharge ? (
                  <div className="text-center py-4">
                    <span className="w-8 h-8 border-2 border-gray-300 dark:border-gray-700 border-t-transparent rounded-full animate-spin inline-block"></span>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {offres.moyens.some((m) => m.id === "saspay") && (
                      <>
                        {(etapeNumero || !estMobile) && (
                          <input
                            type="tel"
                            inputMode="tel"
                            autoComplete="tel"
                            aria-label={t.numero}
                            placeholder={t.numero + " : 77 123 45 67"}
                            value={numero}
                            onChange={(e) => {
                              setNumeroSaisi(e.target.value);
                              setErreur("");
                            }}
                            data-testid="numero"
                            className="w-full rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-950 px-3 py-3 text-lg"
                          />
                        )}
                        {etapeNumero && (
                          <button type="button" onClick={continuer} data-testid="continuer" className="w-full px-5 py-4 rounded-2xl bg-[#085041] text-white font-extrabold text-base">
                            {t.continuer}
                          </button>
                        )}
                        {!etapeNumero && RESEAUX.map((r) => (
                          <button key={r.id} type="button" onClick={() => payer("saspay", r.id)} data-testid={`payer-${r.id}`} className={`w-full flex items-center gap-3 px-5 py-4 rounded-2xl font-extrabold text-base ${r.classe}`}>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={r.logo} alt="" className="h-10 w-10 object-contain rounded-lg bg-white p-0.5" onError={(e) => (e.currentTarget.style.display = "none")} />
                            {r.nom}
                          </button>
                        ))}
                      </>
                    )}
                    {offres.moyens
                      .filter((m) => m.id !== "saspay")
                      .map((m) => (
                        <button key={m.id} type="button" onClick={() => payer(m.id)} data-testid={`payer-${m.id}`} className="w-full px-5 py-4 rounded-2xl bg-[#085041] text-white font-extrabold text-base text-left">
                          {m.libelle}
                        </button>
                      ))}
                  </div>
                )}

                {erreur && (
                  <p className="text-sm font-bold text-red-600 dark:text-red-400 mt-3" role="alert">
                    {t[erreur] ?? t.echec}
                  </p>
                )}
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-4 text-center">{t.unique}</p>

                {service.champs.length > 0 && (
                  <div className="mt-3">
                    <button type="button" onClick={() => setDetailOuvert((o) => !o)} aria-expanded={detailOuvert} data-testid="detail" className="text-xs font-bold underline">
                      {t.detail}
                    </button>
                    {detailOuvert && (
                      <div className="space-y-2 mt-2">
                        {service.champs.map((c) => (
                          <input
                            key={c.cle}
                            type="text"
                            maxLength={c.longueurMax}
                            aria-label={t.champs[c.cle] ?? c.cle}
                            placeholder={t.champs[c.cle] ?? c.cle}
                            value={details[c.cle] ?? ""}
                            onChange={(e) => setDetails((d) => ({ ...d, [c.cle]: e.target.value }))}
                            className="w-full rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-950 px-3 py-2 text-sm"
                          />
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-4">
                  <Link href="/conditions#vente-fstore" className="underline">
                    Conditions de vente
                  </Link>
                  {" · "}
                  <a href={WHATSAPP_LIEN} className="underline" rel="noopener noreferrer">
                    {t.aide} {WHATSAPP_AFFICHE}
                  </a>
                </p>
              </section>
            </div>
          )}
          {!service && erreur && <p className="text-sm font-bold text-red-600 dark:text-red-400" role="alert">{t[erreur] ?? t.echec}</p>}
        </>
      )}
    </main>
  );
}
