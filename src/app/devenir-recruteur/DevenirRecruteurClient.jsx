"use client";

import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import { ONGLETS_RECRUTEUR } from "@/components/RecruteurSidebar";
import { ETAPES_RECRUTEUR, FORMULES_RECRUTEUR, QUESTIONS_RECRUTEUR, libellePrix } from "@/lib/formulesRecruteur";

// Page publique « Devenir recruteur » : présente l'espace recruteur (ce qu'il contient, comment y accéder, ce qu'il coûte aujourd'hui).
// Le contenu vit dans src/lib/formulesRecruteur.js. Les boutons suivent l'état du visiteur : sans compte → inscription puis retour sur /recruteur ;
// connecté → directement /recruteur, où la demande d'accréditation (NINEA, RCCM, attestation) est déjà faite par l'écran existant.
const VERT = "#085041";
const MENTHE = "#10E688";
const FOCUS = "focus:outline-none focus-visible:ring-4 focus-visible:ring-[#10E688]/40";

export default function DevenirRecruteurClient() {
  const { user } = useAuth();
  const cible = user ? "/recruteur" : "/register?redirect=%2Frecruteur";
  const libelleCta = user ? "Accéder à mon espace recruteur" : "Créer mon compte recruteur";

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
              Publiez vos offres, recevez les candidatures avec leur CV et écrivez aux candidats depuis la messagerie. Une accréditation d&apos;entreprise protège les
              données de chacun.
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

          {/* Aperçu : les rubriques réelles de l'espace recruteur (même liste que la barre latérale de /recruteur) */}
          <div aria-hidden="true" className="mx-auto w-full max-w-sm rounded-2xl bg-white p-4 text-gray-900 shadow-2xl ring-1 ring-black/5">
            <p className="px-2 pb-3 text-[11px] font-extrabold uppercase tracking-wider text-gray-400">Votre espace recruteur</p>
            <ul className="space-y-1">
              {ONGLETS_RECRUTEUR.map((onglet, i) => (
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

      {/* Formules */}
      <section id="formules" className="scroll-mt-20 border-y border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900/40">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 py-12 sm:py-16">
          <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-balance">Ce que comprend l&apos;espace recruteur</h2>
          <p className="mt-2 max-w-2xl text-sm sm:text-base text-gray-600 dark:text-gray-400">
            Aucune facturation n&apos;est active aujourd&apos;hui : l&apos;espace recruteur est offert aux entreprises accréditées.
          </p>

          <div className="mt-10 grid items-start gap-5 md:grid-cols-2">
            {FORMULES_RECRUTEUR.map((formule) => (
              <article
                key={formule.id}
                className={`relative flex flex-col rounded-3xl border bg-white dark:bg-gray-900 p-6 sm:p-7 ${
                  formule.recommandee ? "border-emerald-500 shadow-lg shadow-emerald-900/5" : "border-gray-200 dark:border-gray-800"
                }`}
              >
                {formule.recommandee && (
                  <span
                    className="absolute -top-3 left-6 rounded-full px-3 py-1 text-[11px] font-extrabold text-gray-900"
                    style={{ backgroundColor: MENTHE }}
                  >
                    Disponible maintenant
                  </span>
                )}
                <h3 className="text-lg font-extrabold">{formule.nom}</h3>
                <p className="text-xs font-medium text-gray-500 dark:text-gray-400">{formule.accroche}</p>
                <p className="mt-5 text-3xl sm:text-4xl font-black tracking-tight tabular-nums">{libellePrix(formule)}</p>
                <p className="mt-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">{formule.note}</p>

                <ul className="mt-6 space-y-3 text-sm">
                  {formule.avantages.map((avantage) => (
                    <li key={avantage} className="flex items-start gap-2.5">
                      <i className="fa-solid fa-check mt-1 text-xs text-emerald-600" aria-hidden="true"></i>
                      <span className="text-gray-700 dark:text-gray-300">{avantage}</span>
                    </li>
                  ))}
                </ul>

                <div className="mt-7 flex">
                  {formule.action.type === "contact" ? (
                    <Link
                      href="/contact"
                      className={`w-full rounded-xl border border-gray-300 dark:border-gray-700 px-4 py-3 text-center text-sm font-extrabold transition hover:bg-gray-50 dark:hover:bg-gray-800 ${FOCUS}`}
                    >
                      {formule.action.libelle}
                    </Link>
                  ) : (
                    <Link
                      href={cible}
                      className={`w-full rounded-xl px-4 py-3 text-center text-sm font-extrabold text-gray-900 transition hover:brightness-95 ${FOCUS}`}
                      style={{ backgroundColor: MENTHE }}
                    >
                      {user ? formule.action.libelleConnecte : formule.action.libelle}
                    </Link>
                  )}
                </div>
              </article>
            ))}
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
