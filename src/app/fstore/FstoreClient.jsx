"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import { estDansAppPlay } from "@/lib/contextePlay";
import { useOuvertureAppPaiement } from "@/lib/useOuvertureAppPaiement";
import AttentePaiementQr from "@/components/AttentePaiementQr";
import { secondesRestantes } from "@/lib/validiteQr";
import { libelleBoutonPaiement } from "@/lib/ouvertureAppPaiement";

// FStore : services rédigés pour vous (CV, lettres, demandes, traductions), payés sur le SITE. Garde-fous :
//  • aucune route ni écran de l'application mobile (mobile/src/lib/webEcrans.ts ne le liste pas) ; et si la page est un jour atteinte depuis une
//    TWA Android (estDansAppPlay), elle se masque, sans aucune mention d'un autre moyen de payer (même défense que /premium) ;
//  • le montant affiché vient du serveur (props `offres`), celui facturé aussi : le navigateur n'envoie que le service et le moyen de paiement ;
//  • « payée » ne vient JAMAIS de l'adresse de retour (?statut=…, jamais lue) ni du navigateur : seulement de l'état de la commande lu en base
//    par le serveur (GET /api/fstore/commandes/[id]).

const INTERROGATION_MS = 4000;
const VERIFICATION_TOUTES_LES = 5; // une demande de vérification auprès du fournisseur toutes les ~20 s (le serveur limite aussi à 15 s)
const STATUTS_FINAUX = ["payee", "echouee", "annulee", "remboursee"];
const WHATSAPP_AFFICHE = "77 140 08 32";
const WHATSAPP_LIEN = "https://wa.me/221771400832";

const ETIQUETTES_CHAMPS = {
  poste: "Poste visé",
  entreprise: "Entreprise",
  destinataire: "Destinataire",
  langues: "Langues (ex. français vers anglais)",
  note: "Précisions (facultatif)",
};

const formaterXof = (n) => `${Number(n).toLocaleString("fr-FR")} FCFA`;
const identifiantValide = (v) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v || "");

function DetailMontant({ devis }) {
  if (!devis) return null;
  if (!devis.fraisAjoutes) {
    return (
      <span className="block text-xs text-gray-500 dark:text-gray-400">
        Frais de paiement inclus · <strong className="text-gray-900 dark:text-white">Total {formaterXof(devis.totalXof)}</strong>
      </span>
    );
  }
  return (
    <span className="block text-xs text-gray-500 dark:text-gray-400">
      Prix {formaterXof(devis.montantXof)} + frais de paiement ({String(devis.pourcentageFrais).replace(".", ",")} %) {formaterXof(devis.fraisXof)} ·{" "}
      <strong className="text-gray-900 dark:text-white">Total {formaterXof(devis.totalXof)}</strong>
    </span>
  );
}

export default function FstoreClient({ offres }) {
  const { user, session } = useAuth();
  const dansAppPlay = useSyncExternalStore(
    () => () => {},
    () => estDansAppPlay(),
    () => false
  );

  const [service, setService] = useState(null);
  const [moyenId, setMoyenId] = useState(offres.moyens[0]?.id ?? "");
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

  const { estMobile, tenterAuto } = useOuvertureAppPaiement({ actif: phase === "attente", interroger: () => interrogerRef.current?.() });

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
    const id = new URLSearchParams(window.location.search).get("commande");
    if (!identifiantValide(id)) return;
    commandeIdRef.current = id;
    (async () => {
      const etat = await lireEtat(id, true);
      if (!etat) {
        setErreur("Commande introuvable. Si vous venez de payer, patientez un instant et rechargez la page.");
        return;
      }
      setCommande(etat);
      if (STATUTS_FINAUX.includes(etat.statut)) setPhase("termine");
      else {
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

  const devisChoisi = service?.devis.find((d) => d.fournisseurId === moyenId) ?? null;

  const payer = async () => {
    if (!session || !service || !devisChoisi) return;
    setErreur("");
    setPhase("creation");
    try {
      const res = await fetch("/api/fstore/commandes", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ serviceId: service.id, fournisseurId: moyenId, details }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.commandeId) {
        setErreur(data.error || "Impossible de préparer le paiement. Réessayez.");
        setPhase("choix");
        return;
      }
      setPaiement(data);
      setCommande({ commandeId: data.commandeId, statut: "en_attente", livraison: null, service: data.service, totalXof: data.totalXof });
      setQrExpire(false);
      setReste(data.validForSeconds ?? null);
      setPhase("attente");
      surveiller(data.commandeId);
      if (data.qrCodeBase64) tenterAuto(data.commandeId, { deepLinkMaxit: data.deepLinkMaxit, deepLinkOm: data.deepLinkOm });
    } catch {
      setErreur("Une erreur réseau est survenue. Vérifiez votre connexion et réessayez.");
      setPhase("choix");
    }
  };

  // Annule la commande encore ouverte (le serveur refuse une commande déjà payée) puis revient au choix.
  const recommencer = async () => {
    arreter();
    const id = commandeIdRef.current;
    if (session && identifiantValide(id)) {
      await fetch(`/api/fstore/commandes/${id}`, { method: "DELETE", headers: { Authorization: `Bearer ${session.access_token}` } }).catch(() => {});
    }
    commandeIdRef.current = null;
    window.history.replaceState(null, "", "/fstore");
    setPaiement(null);
    setCommande(null);
    setQrExpire(false);
    setErreur("");
    setPhase("choix");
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
      <h1 className="text-2xl font-black text-gray-900 dark:text-white mb-1">FStore</h1>
      <p className="text-sm text-gray-500 dark:text-gray-400 mb-6">
        Des services rédigés pour vous, payés en ligne. Le montant total, frais compris, est affiché avant tout paiement. Voir les{" "}
        <Link href="/conditions#vente-fstore" className="underline font-bold">
          conditions de vente
        </Link>
        .
      </p>

      {phase === "termine" && commande ? (
        <div className={`${enveloppe} text-center space-y-3`} data-testid="fstore-resultat">
          {commande.statut === "payee" ? (
            <>
              <p className="text-base font-black text-emerald-700 dark:text-emerald-400">Paiement confirmé</p>
              <p className="text-sm text-gray-700 dark:text-gray-300">
                Votre commande « {commande.service?.libelle} » ({formaterXof(commande.totalXof)}) est enregistrée.
                {commande.livraison === "livree" ? " Elle a été livrée." : " Nous nous en occupons : vous serez livré dans le délai annoncé pour ce service."}
              </p>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Une question ? Écrivez-nous sur{" "}
                <a href={WHATSAPP_LIEN} className="underline font-bold" rel="noopener noreferrer">
                  WhatsApp {WHATSAPP_AFFICHE}
                </a>
                .
              </p>
            </>
          ) : commande.statut === "remboursee" ? (
            <p className="text-sm text-gray-700 dark:text-gray-300">Cette commande a été remboursée.</p>
          ) : (
            <>
              <p className="text-base font-black text-red-700 dark:text-red-400">{commande.statut === "annulee" ? "Paiement annulé" : "Paiement non abouti"}</p>
              <p className="text-sm text-gray-700 dark:text-gray-300">Aucun montant n&apos;a été pris en compte pour cette commande.</p>
              <button type="button" onClick={recommencer} className="px-5 py-3 rounded-2xl bg-[#085041] hover:bg-[#0a6252] text-white font-extrabold text-sm">
                Recommencer
              </button>
            </>
          )}
        </div>
      ) : phase === "attente" || phase === "creation" ? (
        <div className={enveloppe} data-testid="fstore-attente">
          {phase === "creation" || !paiement ? (
            <div className="text-center py-6">
              <span className="w-6 h-6 border-2 border-gray-300 dark:border-gray-700 border-t-transparent rounded-full animate-spin inline-block"></span>
              {phase === "attente" && (
                <>
                  <p className="text-sm text-gray-700 dark:text-gray-300 mt-3">En attente de la confirmation de votre paiement…</p>
                  <button type="button" onClick={recommencer} className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline mt-3">
                    Annuler et recommencer
                  </button>
                </>
              )}
            </div>
          ) : paiement.urlPaiement ? (
            <div className="text-center space-y-3">
              <p className="text-sm font-bold text-gray-900 dark:text-white">
                {paiement.service?.libelle} · {formaterXof(paiement.totalXof)}
              </p>
              <a
                href={paiement.urlPaiement}
                rel="noopener noreferrer"
                data-testid="aller-payer"
                className="inline-block px-6 py-3 rounded-2xl bg-[#085041] hover:bg-[#0a6252] text-white font-extrabold text-sm"
              >
                Continuer vers la page de paiement
              </a>
              <p className="text-[11px] text-gray-500 dark:text-gray-400 flex items-center justify-center gap-2">
                <span className="w-3 h-3 border-2 border-gray-300 dark:border-gray-700 border-t-transparent rounded-full animate-spin"></span>
                Cette page se met à jour dès que le paiement est confirmé.
              </p>
              <button type="button" onClick={recommencer} className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline">
                Annuler et recommencer
              </button>
            </div>
          ) : (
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
                      <span className="block text-xs text-gray-500 dark:text-gray-400 mt-1">{s.description}</span>
                      <span className="block text-xs text-gray-500 dark:text-gray-400 mt-2">Livraison {s.delai}</span>
                      <span className="block text-sm font-black text-gray-900 dark:text-white mt-1">{formaterXof(s.prixXof)}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}

          {service && (
            <section className={enveloppe} data-testid="fstore-commande">
              <h2 className="text-base font-extrabold text-gray-900 dark:text-white mb-4">Votre commande : {service.libelle}</h2>

              {service.champs.length > 0 && (
                <div className="space-y-3 mb-5">
                  {service.champs.map((c) => (
                    <label key={c.cle} className="block">
                      <span className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">{ETIQUETTES_CHAMPS[c.cle] ?? c.cle}</span>
                      {c.cle === "note" ? (
                        <textarea
                          rows={3}
                          maxLength={c.longueurMax}
                          value={details[c.cle] ?? ""}
                          onChange={(e) => setDetails((d) => ({ ...d, [c.cle]: e.target.value }))}
                          className="w-full rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-950 px-3 py-2 text-sm"
                        />
                      ) : (
                        <input
                          type="text"
                          maxLength={c.longueurMax}
                          value={details[c.cle] ?? ""}
                          onChange={(e) => setDetails((d) => ({ ...d, [c.cle]: e.target.value }))}
                          className="w-full rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-950 px-3 py-2 text-sm"
                        />
                      )}
                    </label>
                  ))}
                </div>
              )}

              <fieldset className="mb-5">
                <legend className="text-xs font-bold text-gray-700 dark:text-gray-300 mb-2">Moyen de paiement</legend>
                <div className="space-y-2">
                  {offres.moyens.map((m) => {
                    const devis = service.devis.find((d) => d.fournisseurId === m.id);
                    if (!devis) return null;
                    return (
                      <label
                        key={m.id}
                        className={`flex items-start gap-3 rounded-2xl border p-3 cursor-pointer ${moyenId === m.id ? "border-[#085041] bg-emerald-50/40 dark:bg-emerald-950/20" : "border-gray-200 dark:border-gray-800"}`}
                      >
                        <input type="radio" name="moyen" value={m.id} checked={moyenId === m.id} onChange={() => setMoyenId(m.id)} className="mt-1" data-testid={`moyen-${m.id}`} />
                        <span>
                          <span className="block text-sm font-extrabold text-gray-900 dark:text-white">{m.libelle}</span>
                          {m.description && <span className="block text-xs text-gray-500 dark:text-gray-400">{m.description}</span>}
                          <DetailMontant devis={devis} />
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              {erreur && <p className="text-xs text-red-600 dark:text-red-400 mb-3" role="alert">{erreur}</p>}

              {!user ? (
                <Link href="/login" className="inline-block px-6 py-3 rounded-2xl bg-[#085041] hover:bg-[#0a6252] text-white font-extrabold text-sm">
                  Se connecter pour commander
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={payer}
                  disabled={!devisChoisi}
                  data-testid="payer"
                  className="px-6 py-3 rounded-2xl bg-[#085041] hover:bg-[#0a6252] disabled:opacity-50 text-white font-extrabold text-sm"
                >
                  {devisChoisi ? `Payer ${formaterXof(devisChoisi.totalXof)}` : "Choisissez un moyen de paiement"}
                </button>
              )}
              <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-3">
                En payant, vous acceptez les{" "}
                <Link href="/conditions#vente-fstore" className="underline">
                  conditions de vente
                </Link>
                . Remboursement : écrivez-nous sur WhatsApp {WHATSAPP_AFFICHE}.
              </p>
            </section>
          )}
          {!service && erreur && <p className="text-xs text-red-600 dark:text-red-400" role="alert">{erreur}</p>}
        </>
      )}
    </main>
  );
}
