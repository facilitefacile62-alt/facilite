"use client";

// Espace admin « Formules recruteurs » : les demandes envoyées par « Choisir cette formule » (/devenir-recruteur) et les formules actives.
// L'activation est MANUELLE : on convient du règlement avec le recruteur, puis on active sa formule ici. Tout passe par
// /api/admin/formules-recruteurs (contrôle admin côté serveur) — cette page ne fait que l'interface. Le comptage automatique des offres
// et le paiement en ligne n'existent pas encore.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { FORMULES_RECRUTEUR, FORMULES_DEMANDABLES, libellePrix } from "@/lib/formulesRecruteur";

function formule(id) {
  return FORMULES_RECRUTEUR.find((f) => f.id === id);
}

function date(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
}

export default function AdminFormulesRecruteursPage() {
  const [session, setSession] = useState(null);
  const [autorise, setAutorise] = useState(false);
  const [chargement, setChargement] = useState(true);
  const [demandes, setDemandes] = useState([]);
  const [formules, setFormules] = useState([]);
  const [enCours, setEnCours] = useState(null);
  const [message, setMessage] = useState(null);
  const [emailManuel, setEmailManuel] = useState("");
  const [planManuel, setPlanManuel] = useState("essentiel");
  const [motifs, setMotifs] = useState({});

  const appeler = useCallback(
    async (methode, corps, jeton) => {
      const res = await fetch("/api/admin/formules-recruteurs", {
        method: methode,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${jeton || session?.access_token}` },
        body: corps ? JSON.stringify(corps) : undefined,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Une erreur est survenue.");
      return json;
    },
    [session]
  );

  const recharger = useCallback(
    async (jeton) => {
      const json = await appeler("GET", null, jeton);
      setDemandes(json.demandes || []);
      setFormules(json.formules || []);
    },
    [appeler]
  );

  useEffect(() => {
    (async () => {
      try {
        const {
          data: { session: s },
        } = await supabase.auth.getSession();
        if (!s) {
          window.location.replace("/login");
          return;
        }
        const { data: ligne } = await supabase.from("user_roles").select("role").eq("user_id", s.user.id).single();
        if (ligne?.role !== "admin") {
          window.location.replace("/");
          return;
        }
        setSession(s);
        setAutorise(true);
        const res = await fetch("/api/admin/formules-recruteurs", { headers: { Authorization: `Bearer ${s.access_token}` } });
        const json = await res.json().catch(() => ({}));
        if (res.ok) {
          setDemandes(json.demandes || []);
          setFormules(json.formules || []);
        } else {
          setMessage({ ok: false, texte: json.error || "Impossible de charger les formules." });
        }
      } finally {
        setChargement(false);
      }
    })();
  }, []);

  async function executer(cle, action, texteSucces) {
    setEnCours(cle);
    setMessage(null);
    try {
      await action();
      await recharger();
      setMessage({ ok: true, texte: texteSucces });
    } catch (e) {
      setMessage({ ok: false, texte: e.message });
    } finally {
      setEnCours(null);
    }
  }

  if (chargement) return <div className="p-8 text-sm text-gray-500">Chargement…</div>;
  if (!autorise) return null;

  const enAttente = demandes.filter((d) => d.status === "pending");
  const traitees = demandes.filter((d) => d.status !== "pending");

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 space-y-5">
      <div>
        <Link href="/admin" className="text-xs font-bold text-gray-500 hover:text-gray-800">
          ← Administration
        </Link>
        <h1 className="text-xl font-black text-gray-900 mt-2">Formules recruteurs</h1>
        <p className="text-sm text-gray-500 mt-1">
          Les demandes envoyées depuis la page « Devenir recruteur ». Convenez du règlement avec le recruteur, puis activez sa formule ici : il est prévenu
          dans l&apos;application. Le nombre d&apos;offres de chaque formule (1, 5, illimité) n&apos;est pas encore compté automatiquement.
        </p>
      </div>

      {message && (
        <p role="status" className={`rounded-xl px-4 py-3 text-sm font-bold ${message.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>
          {message.texte}
        </p>
      )}

      {/* Demandes en attente */}
      <section className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-5">
        <h2 className="text-sm font-extrabold text-gray-900">
          Demandes en attente <span className="ml-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800">{enAttente.length}</span>
        </h2>
        {enAttente.length === 0 ? (
          <p className="mt-3 text-sm text-gray-500">Aucune demande en attente.</p>
        ) : (
          <ul className="mt-3 divide-y divide-gray-100">
            {enAttente.map((d) => (
              <li key={d.id} className="py-3 space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-extrabold text-gray-900 break-words">
                      {d.nom || "Nom non renseigné"}
                      {d.verifie && <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-700">Recruteur vérifié</span>}
                    </p>
                    <p className="text-xs text-gray-500 break-all">{d.email}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-extrabold text-emerald-800">
                      {formule(d.plan)?.nom} · {libellePrix(formule(d.plan))} / mois
                    </p>
                    <p className="text-xs text-gray-500">demandée le {date(d.created_at)}</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    id={`motif-${d.id}`}
                    type="text"
                    value={motifs[d.id] || ""}
                    onChange={(e) => setMotifs((m) => ({ ...m, [d.id]: e.target.value }))}
                    placeholder="Motif en cas de refus (facultatif)"
                    maxLength={300}
                    aria-label="Motif en cas de refus"
                    className="w-full min-w-0 rounded-lg border border-gray-300 px-3 py-2 text-sm sm:w-auto sm:flex-1"
                  />
                  <button
                    type="button"
                    disabled={enCours !== null}
                    onClick={() =>
                      executer(d.id, () => appeler("POST", { action: "traiter", requestId: d.id, accepter: true }), "Formule activée : le recruteur est prévenu.")
                    }
                    className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-extrabold text-white hover:bg-emerald-700 disabled:opacity-60 cursor-pointer"
                  >
                    Activer la formule
                  </button>
                  <button
                    type="button"
                    disabled={enCours !== null}
                    onClick={() =>
                      executer(
                        d.id,
                        () => appeler("POST", { action: "traiter", requestId: d.id, accepter: false, note: motifs[d.id] || "" }),
                        "Demande refusée : le recruteur est prévenu."
                      )
                    }
                    className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-bold text-gray-700 hover:bg-gray-50 disabled:opacity-60 cursor-pointer"
                  >
                    Refuser
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Formules actives */}
      <section className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-5">
        <h2 className="text-sm font-extrabold text-gray-900">Formules des recruteurs</h2>
        {formules.length === 0 ? (
          <p className="mt-3 text-sm text-gray-500">Aucune formule payante pour le moment : tous les recruteurs sont sur la formule Gratuit.</p>
        ) : (
          <ul className="mt-3 divide-y divide-gray-100">
            {formules.map((f) => (
              <li key={f.user_id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-extrabold text-gray-900 break-words">{f.nom || "Nom non renseigné"}</p>
                  <p className="text-xs text-gray-500 break-all">{f.email}</p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-sm font-bold text-gray-800">{formule(f.plan)?.nom}</span>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${f.active ? "bg-emerald-100 text-emerald-700" : "bg-gray-100 text-gray-500"}`}>
                    {f.active ? "Active" : "Désactivée"}
                  </span>
                  <button
                    type="button"
                    disabled={enCours !== null}
                    onClick={() =>
                      executer(
                        f.user_id,
                        () => appeler("POST", { action: "changer", userId: f.user_id, plan: f.plan, actif: !f.active }),
                        f.active ? "Formule désactivée : le recruteur revient à Gratuit." : "Formule réactivée."
                      )
                    }
                    className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-bold text-gray-700 hover:bg-gray-50 disabled:opacity-60 cursor-pointer"
                  >
                    {f.active ? "Désactiver" : "Réactiver"}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Activation sans demande préalable */}
      <section className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-5">
        <h2 className="text-sm font-extrabold text-gray-900">Activer une formule pour un recruteur</h2>
        <p className="mt-1 text-xs text-gray-500">Si le recruteur a déjà réglé sans passer par la page : indiquez l&apos;e-mail de son compte.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <input
            id="email-manuel"
            type="email"
            value={emailManuel}
            onChange={(e) => setEmailManuel(e.target.value)}
            placeholder="E-mail du compte recruteur"
            aria-label="E-mail du compte recruteur"
            className="w-full min-w-0 rounded-lg border border-gray-300 px-3 py-2 text-sm sm:w-auto sm:flex-1"
          />
          <select
            id="plan-manuel"
            value={planManuel}
            onChange={(e) => setPlanManuel(e.target.value)}
            aria-label="Formule"
            className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
          >
            {FORMULES_DEMANDABLES.map((id) => (
              <option key={id} value={id}>
                {formule(id)?.nom} · {libellePrix(formule(id))} / mois
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={enCours !== null || !emailManuel.trim()}
            onClick={() =>
              executer(
                "manuel",
                async () => {
                  await appeler("POST", { action: "changer", email: emailManuel.trim(), plan: planManuel, actif: true });
                  setEmailManuel("");
                },
                "Formule activée : le recruteur est prévenu."
              )
            }
            className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-extrabold text-white hover:bg-emerald-700 disabled:opacity-60 cursor-pointer"
          >
            Activer
          </button>
        </div>
      </section>

      {traitees.length > 0 && (
        <section className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-5">
          <h2 className="text-sm font-extrabold text-gray-900">Demandes déjà traitées</h2>
          <ul className="mt-3 divide-y divide-gray-100">
            {traitees.slice(0, 20).map((d) => (
              <li key={d.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="min-w-0 break-words text-gray-800">
                  <strong>{d.nom || d.email || "Recruteur"}</strong> · {formule(d.plan)?.nom}
                </span>
                <span className="text-xs text-gray-500">
                  <span className={`mr-2 rounded-full px-2 py-0.5 font-bold ${d.status === "activated" ? "bg-emerald-100 text-emerald-700" : "bg-gray-100 text-gray-600"}`}>
                    {d.status === "activated" ? "Activée" : "Refusée"}
                  </span>
                  {date(d.handled_at)}
                  {d.note ? ` · ${d.note}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
