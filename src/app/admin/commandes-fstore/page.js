"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";

// Commandes de services FStore : payées « à livrer » d'abord (avec le moyen de paiement et la référence du fournisseur), puis les récentes.
// « Livré » : le service a été remis à la personne. « Remboursé » : le remboursement a été fait À LA MAIN chez le fournisseur et on le note ici (ce site
// ne renvoie jamais d'argent tout seul). Les frais de chaque moyen de paiement se règlent en bas de page, sans redéployer.

const LIBELLES_MOYENS = { "orange-direct": "Orange Money (QR code)", saspay: "SasPay (Wave, carte…)" };
const LIBELLES_STATUT = { creee: "Créée", en_attente: "En attente", payee: "Payée", echouee: "Échouée", annulee: "Annulée", remboursee: "Remboursée" };

const formaterDate = (iso) => (iso ? new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—");
const formaterXof = (n) => `${Number(n ?? 0).toLocaleString("fr-FR")} FCFA`;

function Precisions({ details }) {
  const lignes = Object.entries(details ?? {});
  if (lignes.length === 0) return <span className="text-gray-400">—</span>;
  return (
    <ul className="space-y-0.5">
      {lignes.map(([cle, valeur]) => (
        <li key={cle} className="text-xs">
          <span className="font-bold">{cle} :</span> <span className="break-words">{String(valeur)}</span>
        </li>
      ))}
    </ul>
  );
}

function Tableau({ titre, aide, lignes, avecActions, enCours, onAction }) {
  return (
    <section className="mb-8">
      <h2 className="text-base font-extrabold text-gray-900 dark:text-white mb-1">
        {titre} <span className="text-gray-400 font-bold">({lignes.length})</span>
      </h2>
      {aide && <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">{aide}</p>}
      {lignes.length === 0 ? (
        <p className="text-sm text-gray-500 dark:text-gray-400">Aucune commande.</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-gray-200 dark:border-gray-800">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 dark:bg-gray-900 text-left text-xs uppercase tracking-wide text-gray-600">
              <tr>
                <th className="px-3 py-2">Date</th>
                <th className="px-3 py-2">Service</th>
                <th className="px-3 py-2">Client</th>
                <th className="px-3 py-2">Précisions</th>
                <th className="px-3 py-2">Montant</th>
                <th className="px-3 py-2">Moyen · référence</th>
                <th className="px-3 py-2">Statut</th>
                {avecActions && <th className="px-3 py-2"></th>}
              </tr>
            </thead>
            <tbody>
              {lignes.map((l) => (
                <tr key={l.id} className="border-t border-gray-100 dark:border-gray-800 align-top" data-testid="ligne-commande">
                  <td className="px-3 py-2 whitespace-nowrap tabular-nums">{formaterDate(l.paye_le || l.created_at)}</td>
                  <td className="px-3 py-2 font-bold">{l.service_libelle}</td>
                  <td className="px-3 py-2 text-xs">
                    {l.personne ? (
                      <>
                        <span className="block font-bold">{l.personne.nom || "—"}</span>
                        <span className="block break-all">{l.personne.telephone || ""}</span>
                        <span className="block break-all">{l.personne.email || ""}</span>
                      </>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="px-3 py-2">
                    <Precisions details={l.details} />
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                    <span className="font-bold">{formaterXof(l.total_xof)}</span>
                    {l.frais_xof > 0 && <span className="block text-[11px] text-gray-500">dont frais {formaterXof(l.frais_xof)}</span>}
                  </td>
                  <td className="px-3 py-2 text-xs">
                    <span className="block font-bold">{LIBELLES_MOYENS[l.fournisseur] ?? l.fournisseur}</span>
                    <span className="block font-mono break-all">{l.transaction_fournisseur_id || l.reference_fournisseur || "—"}</span>
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {LIBELLES_STATUT[l.statut] ?? l.statut}
                    {l.statut === "payee" && <span className="block text-[11px] text-gray-500">{l.livraison_statut === "livree" ? `Livrée ${formaterDate(l.livree_le)}` : "À livrer"}</span>}
                    {l.statut === "remboursee" && <span className="block text-[11px] text-gray-500">{formaterDate(l.rembourse_le)}</span>}
                  </td>
                  {avecActions && (
                    <td className="px-3 py-2 text-right whitespace-nowrap space-x-2">
                      <button type="button" disabled={enCours === l.id} onClick={() => onAction(l.id, "livree")} className="px-3 py-1.5 rounded-xl bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800 disabled:opacity-50">
                        Marquer livré
                      </button>
                      <button type="button" disabled={enCours === l.id} onClick={() => onAction(l.id, "remboursee")} className="px-3 py-1.5 rounded-xl bg-gray-900 text-white text-xs font-bold hover:bg-black disabled:opacity-50">
                        Remboursé à la main
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function ReglageFrais({ fournisseur, regle, enCours, onEnregistrer }) {
  const [mode, setMode] = useState(regle.mode);
  const [pourcentage, setPourcentage] = useState(String(regle.pourcentage));
  return (
    <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-gray-200 dark:border-gray-800 p-3" data-testid={`frais-${fournisseur}`}>
      <div className="min-w-[10rem]">
        <p className="text-sm font-extrabold">{LIBELLES_MOYENS[fournisseur] ?? fournisseur}</p>
      </div>
      <label className="text-xs font-bold">
        Frais
        <select value={mode} onChange={(e) => setMode(e.target.value)} className="block mt-1 rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-950 px-2 py-1.5 text-sm">
          <option value="ajoutes">Ajoutés au client</option>
          <option value="inclus">Inclus dans le prix</option>
        </select>
      </label>
      <label className="text-xs font-bold">
        Pourcentage (%)
        <input
          type="number"
          inputMode="decimal"
          min="0"
          max="20"
          step="0.01"
          value={pourcentage}
          onChange={(e) => setPourcentage(e.target.value)}
          className="block mt-1 w-24 rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-950 px-2 py-1.5 text-sm"
        />
      </label>
      <button
        type="button"
        disabled={enCours}
        onClick={() => onEnregistrer(fournisseur, mode, Number(pourcentage))}
        className="px-4 py-2 rounded-xl bg-[#085041] hover:bg-[#0a6252] text-white text-xs font-bold disabled:opacity-50"
      >
        Enregistrer
      </button>
    </div>
  );
}

export default function AdminCommandesFstorePage() {
  const { isAdmin, loading: authLoading, session } = useAuth();
  const [donnees, setDonnees] = useState(null);
  const [erreur, setErreur] = useState("");
  const [enCours, setEnCours] = useState(null);
  const [message, setMessage] = useState("");

  const entetes = useCallback(() => ({ "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` }), [session]);

  const charger = useCallback(async () => {
    if (!session) return;
    setErreur("");
    try {
      const res = await fetch("/api/admin/commandes-fstore", { headers: { Authorization: `Bearer ${session.access_token}` } });
      const corps = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(corps.error || "Chargement impossible.");
      setDonnees(corps);
    } catch (e) {
      setErreur(e.message);
    }
  }, [session]);

  useEffect(() => {
    if (!authLoading && isAdmin) charger();
  }, [authLoading, isAdmin, charger]);

  const agir = async (id, action) => {
    const texte = action === "livree" ? "Confirmer que ce service a bien été remis à la personne ?" : "Confirmer que le remboursement a été fait À LA MAIN chez le fournisseur ? (Ce site ne renvoie aucun argent.)";
    if (!window.confirm(texte)) return;
    setEnCours(id);
    setMessage("");
    try {
      const res = await fetch("/api/admin/commandes-fstore", { method: "PATCH", headers: entetes(), body: JSON.stringify({ id, action }) });
      const corps = await res.json().catch(() => ({}));
      setMessage(res.ok ? "Commande mise à jour." : corps.error || "Mise à jour impossible.");
      if (res.ok) await charger();
    } finally {
      setEnCours(null);
    }
  };

  const enregistrerFrais = async (fournisseur, mode, pourcentage) => {
    setEnCours(`frais-${fournisseur}`);
    setMessage("");
    try {
      const res = await fetch("/api/admin/commandes-fstore", { method: "PUT", headers: entetes(), body: JSON.stringify({ fournisseur, mode, pourcentage }) });
      const corps = await res.json().catch(() => ({}));
      setMessage(res.ok ? "Frais enregistrés : ils s'appliquent aux nouvelles commandes." : corps.error || "Réglage impossible.");
      if (res.ok) await charger();
    } finally {
      setEnCours(null);
    }
  };

  if (authLoading) return null;
  if (!isAdmin) return <p className="p-6 text-sm text-gray-600">Réservé aux administrateurs.</p>;

  return (
    <div className="max-w-6xl mx-auto px-4 py-6">
      <Link href="/admin" className="text-sm font-bold text-blue-600 hover:underline">← Administration</Link>
      <h1 className="text-xl font-extrabold text-gray-900 dark:text-white mt-3 mb-1">Commandes FStore</h1>
      <p className="text-sm text-gray-500 dark:text-gray-400 mb-5">Services payés à remettre à la main. Aucun remboursement n&apos;est automatique.</p>

      {message && <p className="mb-4 rounded-xl bg-blue-50 text-blue-800 text-sm font-bold px-3 py-2" role="status">{message}</p>}
      {erreur && <p className="mb-4 text-sm text-red-600">{erreur}</p>}
      {!donnees && !erreur && <p className="text-sm text-gray-500">Chargement…</p>}
      {donnees && (
        <>
          <Tableau titre="Payées, à livrer" aide="Le montant est confirmé par le fournisseur (jamais par le navigateur). Remettez le service, puis « Marquer livré »." lignes={donnees.aLivrer ?? []} avecActions enCours={enCours} onAction={agir} />
          <Tableau titre="Autres commandes récentes" lignes={donnees.recentes ?? []} enCours={enCours} onAction={agir} />
          <section className="mb-8">
            <h2 className="text-base font-extrabold text-gray-900 dark:text-white mb-1">Frais de paiement</h2>
            <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">
              « Ajoutés » : le client paie le prix plus les frais, vous recevez le prix entier. « Inclus » : le prix affiché contient déjà les frais. Effet immédiat sur les
              nouvelles commandes ; celles déjà créées gardent leur montant.
            </p>
            <div className="space-y-2">
              {Object.entries(donnees.frais ?? {}).map(([fournisseur, regle]) => (
                <ReglageFrais key={`${fournisseur}-${regle.mode}-${regle.pourcentage}`} fournisseur={fournisseur} regle={regle} enCours={enCours === `frais-${fournisseur}`} onEnregistrer={enregistrerFrais} />
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
