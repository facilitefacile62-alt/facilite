"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import { ONGLETS_RECRUTEUR } from "@/components/RecruteurSidebar";
import {
  BADGE_VERIFIE,
  ETAPES_RECRUTEUR,
  FORMULES_DEMANDABLES,
  FORMULES_RECRUTEUR,
  QUESTIONS_RECRUTEUR,
  libellePrix,
} from "@/lib/formulesRecruteur";

// Page publique « Devenir recruteur » : présente l'espace recruteur (ce qu'il contient, comment y accéder, ce qu'il coûte).
// Le contenu vit dans src/lib/formulesRecruteur.js. Les boutons suivent l'état du visiteur : sans compte → inscription puis retour sur /recruteur ;
// connecté → directement /recruteur, où la demande d'accréditation (NINEA, RCCM, attestation) est déjà faite par l'écran existant.
// « Choisir cette formule » (Essentiel, Pro) envoie une demande à l'administrateur (POST /api/recruteur/formule) : pas de paiement en ligne, la formule
// est activée à la main depuis /admin/formules-recruteurs.
const VERT = "#085041";
const MENTHE = "#10E688";
const FOCUS = "focus:outline-none focus-visible:ring-4 focus-visible:ring-[#10E688]/40";

export default function DevenirRecruteurClient() {
  const { user, session } = useAuth();
  const cible = user ? "/recruteur" : "/register?redirect=%2Frecruteur";
  // Sans compte, « Choisir cette formule » mène à l'inscription et ramène sur cette page, au bloc des formules.
  const cibleDemande = "/register?redirect=%2Fdevenir-recruteur%23formules";
  const libelleCta = user ? "Accéder à mon espace recruteur" : "Créer mon compte recruteur";

  // Formule actuelle et demande en attente du visiteur connecté (null tant que non chargé ou sans compte).
  const [etat, setEtat] = useState(null);
  const [envoiEnCours, setEnvoiEnCours] = useState(null);
  const [erreurDemande, setErreurDemande] = useState("");
  const jeton = session?.access_token;
  // Sans session (déconnexion), l’état chargé pour le visiteur précédent n’est plus montré.
  const etatCourant = jeton ? etat : null;

  useEffect(() => {
    if (!jeton) return;
    let annule = false;
    fetch("/api/recruteur/formule", { headers: { Authorization: `Bearer ${jeton}` } })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!annule && json) setEtat({ formule: json.formule, demande: json.demande });
      })
      .catch(() => {});
    return () => {
      annule = true;
    };
  }, [jeton]);

  const choisir = useCallback(
    async (plan) => {
      if (!jeton || !FORMULES_DEMANDABLES.includes(plan)) return;
      setErreurDemande("");
      setEnvoiEnCours(plan);
      try {
        const res = await fetch("/api/recruteur/formule", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${jeton}` },
          body: JSON.stringify({ plan }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error || "Impossible d'envoyer votre demande. Réessayez dans un instant.");
        setEtat((precedent) => ({ formule: precedent?.formule || "gratuit", demande: json.demande }));
      } catch (e) {
        setErreurDemande(e.message);
      } finally {
        setEnvoiEnCours(null);
      }
    },
    [jeton]
  );

  return (
    <main className="bg-[#FAF6F1]/50 dark:bg-gray-950 text-gray-900 dark:text-gray-100">
      {/* Bandeau d'accueil */}
      <section className="relative overflow-hidden text-white" style={{ backgroundColor: VERT }}>
        <div aria-hidden="true" className="absolute inset-0 bg-[radial-gradient(ellipse_at_88%_0%,rgba(16,230,136,0.20),transparent_55%)]" />
        <div className="relative mx-auto max-w-6xl px-4 sm:px-6 py-12 sm:py-16 grid gap-10 lg:grid-cols-[1.1fr_0.9fr] items-center">
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-[0.18em]" style={{ color: MENTHE }}>
              Espace recruteur
            </p>
            <h1 className="mt-3 text-3xl sm:text-4xl lg:text-5xl font-black tracking-tight leading-[1.08] text-balance">
              Recrutez directement auprès des candidats de Facilité
            </h1>
            <p className="mt-4 max-w-xl text-base sm:text-lg text-emerald-50/85">
              Publiez vos offres gratuitement. Avec une formule payante, recevez les candidatures avec leur CV dans votre espace, filtrez-les et écrivez aux candidats
              depuis la messagerie. Une accréditation d&apos;entreprise protège les données de chacun.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link
                href={cible}
                className={`inline-flex items-center justify-center rounded-xl px-5 py-3 text-sm font-extrabold text-gray-900 transition hover:brightness-95 ${FOCUS}`}
                style={{ backgroundColor: MENTHE }}
              >
                {libelleCta}
              </Link>
              <a
                href="#formules"
                className={`inline-flex items-center justify-center rounded-xl border border-white/30 px-5 py-3 text-sm font-bold text-white transition hover:bg-white/10 ${FOCUS}`}
              >
                Voir ce que ça coûte
              </a>
            </div>
            {!user && (
              <p className="mt-4 text-xs text-emerald-50/75">
                Vous avez déjà un compte ?{" "}
                <Link href="/login?redirect=%2Frecruteur" className="font-bold text-white underline underline-offset-2">
                  Connectez-vous
                </Link>
              </p>
            )}
          </div>

          {/* Aperçu : les rubriques réelles de l'espace recruteur (même liste que la barre latérale de /recruteur), SAUF « CVthèque » :
              elle reste hors de la présentation tant que la décision sur la Banque de données n'est pas prise (option A, 07/12/2026). */}
          <div aria-hidden="true" className="mx-auto w-full max-w-sm rounded-2xl bg-white p-4 text-gray-900 shadow-2xl ring-1 ring-black/5">
            <p className="px-2 pb-3 text-[11px] font-extrabold uppercase tracking-wider text-gray-400">Votre espace recruteur</p>
            <ul className="space-y-1">
              {ONGLETS_RECRUTEUR.filter((onglet) => onglet.id !== "cvtheque").map((onglet, i) => (
                <li
                  key={onglet.id}
                  className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-bold ${i === 0 ? "bg-emerald-50 text-emerald-700" : "text-gray-600"}`}
                >
                  <span>{onglet.icone}</span>
                  <span>{onglet.libelle}</span>
                </li>
              ))}
            </ul>
            <div className="mt-4 rounded-xl py-2.5 text-center text-sm font-extrabold text-gray-900" style={{ backgroundColor: MENTHE }}>
              Publier une offre
            </div>
          </div>
        </div>
      </section>

      {/* Les trois étapes : un vrai ordre, d'où la numérotation */}
      <section className="mx-auto max-w-6xl px-4 sm:px-6 py-12 sm:py-16">
        <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-balance">De l&apos;inscription à votre première offre</h2>
        <ol className="mt-8 grid gap-4 md:grid-cols-3">
          {ETAPES_RECRUTEUR.map((etape, i) => (
            <li key={etape.id} className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-5">
              <div className="flex items-center gap-3">
                <span
                  className="flex h-10 w-10 items-center justify-center rounded-full text-sm font-black text-white"
                  style={{ backgroundColor: VERT }}
                  aria-hidden="true"
                >
                  {i + 1}
                </span>
                <i className={`fa-solid ${etape.icone} text-lg text-emerald-700 dark:text-emerald-400`} aria-hidden="true"></i>
              </div>
              <h3 className="mt-4 text-base font-extrabold">{etape.titre}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-gray-600 dark:text-gray-400">{etape.texte}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* Formules : trois cartes (données dans src/lib/formulesRecruteur.js). La formule recommandée est la carte foncée. */}
      <section id="formules" className="scroll-mt-20 border-y border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900/40">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 py-12 sm:py-16">
          <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-balance">Trois formules, des prix par mois</h2>
          <p className="mt-2 max-w-2xl text-sm sm:text-base text-gray-600 dark:text-gray-400">
            Commencez gratuitement. Pour passer à une formule payante, cliquez sur « Choisir cette formule » : l&apos;équipe Facilité reçoit votre demande, vous
            répond pour convenir du règlement, puis active votre formule.
          </p>

          <div className="mt-10 grid gap-5 lg:grid-cols-3 lg:items-stretch">
            {FORMULES_RECRUTEUR.map((formule) => {
              const sombre = formule.recommandee;
              const demandable = FORMULES_DEMANDABLES.includes(formule.id);
              const actuelle = etatCourant?.formule === formule.id;
              const enAttente = etatCourant?.demande?.plan === formule.id;
              return (
                <article
                  key={formule.id}
                  className={`relative flex flex-col rounded-3xl border p-6 sm:p-7 ${
                    sombre
                      ? "border-transparent text-white shadow-xl shadow-emerald-900/20 lg:-my-3"
                      : "border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900"
                  }`}
                  style={sombre ? { backgroundColor: VERT } : undefined}
                >
                  {sombre && (
                    <span
                      className="absolute -top-3 left-6 rounded-full px-3 py-1 text-[11px] font-extrabold text-gray-900"
                      style={{ backgroundColor: MENTHE }}
                    >
                      Recommandée
                    </span>
                  )}
                  <h3 className="text-lg font-extrabold">{formule.nom}</h3>
                  <p className={`text-xs font-medium ${sombre ? "text-emerald-100/80" : "text-gray-500 dark:text-gray-400"}`}>{formule.accroche}</p>

                  <p className={`mt-5 text-xl font-black leading-tight ${sombre ? "text-white" : "text-gray-900 dark:text-gray-100"}`}>{formule.offres}</p>

                  <p className="mt-4 flex items-baseline gap-1.5">
                    <span className="text-3xl font-black tracking-tight tabular-nums">{libellePrix(formule)}</span>
                    <span className={`text-sm font-semibold ${sombre ? "text-emerald-100/80" : "text-gray-500 dark:text-gray-400"}`}>par mois</span>
                  </p>

                  <ul className="mt-6 space-y-3 text-sm leading-snug">
                    {formule.inclus.map((ligne) => (
                      <li key={ligne} className="flex items-start gap-2.5">
                        <i
                          className={`fa-solid fa-check mt-0.5 w-3.5 text-center text-xs ${sombre ? "" : "text-emerald-600"}`}
                          style={sombre ? { color: MENTHE } : undefined}
                          aria-hidden="true"
                        ></i>
                        <span className={sombre ? "text-emerald-50" : "text-gray-700 dark:text-gray-300"}>{ligne}</span>
                      </li>
                    ))}
                    {(formule.nonInclus || []).map((ligne) => (
                      <li key={ligne} className="flex items-start gap-2.5">
                        <i className="fa-solid fa-xmark mt-0.5 w-3.5 text-center text-xs text-gray-400" aria-hidden="true"></i>
                        <span className="text-gray-500 dark:text-gray-400">
                          <span className="sr-only">Non inclus : </span>
                          {ligne}
                        </span>
                      </li>
                    ))}
                  </ul>

                  <div className="mt-auto pt-7">
                    {!demandable ? (
                      <Link
                        href={cible}
                        className={`block w-full rounded-xl border border-gray-300 dark:border-gray-700 px-4 py-3 text-center text-sm font-extrabold transition hover:bg-gray-50 dark:hover:bg-gray-800 ${FOCUS}`}
                      >
                        {user ? "Accéder à mon espace" : "Commencer gratuitement"}
                      </Link>
                    ) : actuelle ? (
                      <p className="w-full rounded-xl bg-emerald-50 px-4 py-3 text-center text-sm font-extrabold text-emerald-800">Votre formule actuelle</p>
                    ) : enAttente ? (
                      <p
                        className={`w-full rounded-xl px-4 py-3 text-center text-sm font-extrabold ${sombre ? "bg-white/15 text-white" : "bg-emerald-50 text-emerald-800"}`}
                        role="status"
                      >
                        <i className="fa-solid fa-check mr-2" aria-hidden="true"></i>
                        Demande envoyée
                      </p>
                    ) : user ? (
                      <button
                        type="button"
                        onClick={() => choisir(formule.id)}
                        disabled={envoiEnCours !== null}
                        className={`w-full cursor-pointer rounded-xl px-4 py-3 text-center text-sm font-extrabold text-gray-900 transition hover:brightness-95 disabled:cursor-wait disabled:opacity-70 ${FOCUS}`}
                        style={{ backgroundColor: MENTHE }}
                      >
                        {envoiEnCours === formule.id ? "Envoi…" : "Choisir cette formule"}
                      </button>
                    ) : (
                      <Link
                        href={cibleDemande}
                        className={`block w-full rounded-xl px-4 py-3 text-center text-sm font-extrabold text-gray-900 transition hover:brightness-95 ${FOCUS}`}
                        style={{ backgroundColor: MENTHE }}
                      >
                        Choisir cette formule
                      </Link>
                    )}
                  </div>
                </article>
              );
            })}
          </div>

          {erreurDemande && (
            <p role="alert" className="mt-5 max-w-3xl rounded-xl bg-red-50 px-4 py-3 text-sm font-bold text-red-700">
              {erreurDemande}
            </p>
          )}
          {etatCourant?.demande && (
            <p role="status" className="mt-5 max-w-3xl rounded-xl bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-900">
              Votre demande pour la formule {FORMULES_RECRUTEUR.find((f) => f.id === etatCourant.demande.plan)?.nom} est transmise à l&apos;équipe Facilité. Vous serez prévenu
              dans l&apos;application dès qu&apos;elle sera activée.
            </p>
          )}
          {!user && (
            <p className="mt-5 max-w-3xl text-xs text-gray-500 dark:text-gray-400">
              Pour envoyer une demande, il faut un compte : « Choisir cette formule » vous y conduit, puis vous ramène ici.
            </p>
          )}

          {/* Le badge n'est pas une option des formules : il est accordé à tout recruteur vérifié */}
          <div className="mt-10 flex items-start gap-4 rounded-2xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 p-5">
            <span
              className="flex h-10 w-10 flex-none items-center justify-center rounded-full text-white"
              style={{ backgroundColor: VERT }}
              aria-hidden="true"
            >
              <i className="fa-solid fa-circle-check text-lg"></i>
            </span>
            <div>
              <h3 className="text-base font-extrabold text-emerald-950 dark:text-emerald-100">{BADGE_VERIFIE.titre}</h3>
              <p className="mt-1 text-sm leading-relaxed text-emerald-900/85 dark:text-emerald-100/80">{BADGE_VERIFIE.texte}</p>
            </div>
          </div>
        </div>
      </section>

      {/* Questions */}
      <section className="mx-auto max-w-6xl px-4 sm:px-6 py-12 sm:py-16">
        <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-balance">Questions fréquentes</h2>
        <div className="mt-6 max-w-3xl divide-y divide-gray-200 dark:divide-gray-800 rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900">
          {QUESTIONS_RECRUTEUR.map((q) => (
            <details key={q.question} className="group px-5 py-4">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-sm sm:text-base font-extrabold focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 rounded">
                {q.question}
                <i className="fa-solid fa-chevron-down text-xs text-gray-400 transition group-open:rotate-180" aria-hidden="true"></i>
              </summary>
              <p className="mt-3 text-sm leading-relaxed text-gray-600 dark:text-gray-400">{q.reponse}</p>
            </details>
          ))}
        </div>
      </section>

      {/* Appel final */}
      <section className="px-4 sm:px-6 pb-14">
        <div className="mx-auto max-w-6xl rounded-3xl px-6 py-10 sm:px-10 text-white text-center" style={{ backgroundColor: VERT }}>
          <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-balance">Prêt à publier votre première offre ?</h2>
          <p className="mt-2 text-sm sm:text-base text-emerald-50/85">Le compte est gratuit et la demande d&apos;accréditation se fait en quelques minutes.</p>
          <Link
            href={cible}
            className={`mt-6 inline-flex items-center justify-center rounded-xl px-6 py-3 text-sm font-extrabold text-gray-900 transition hover:brightness-95 ${FOCUS}`}
            style={{ backgroundColor: MENTHE }}
          >
            {libelleCta}
          </Link>
        </div>
      </section>
    </main>
  );
}
