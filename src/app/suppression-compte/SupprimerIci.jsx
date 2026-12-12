"use client";

/**
 * Bloc d'action de la page /suppression-compte : la personne connectée fait sa demande ICI (site, ou WebView de l'application).
 * Sans session, on propose de se connecter ; la demande par e-mail reste sur la page. Le mot à taper remplace tout code envoyé :
 * les comptes Google et Apple, sans mot de passe, passent aussi.
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { MOT_CONFIRMATION, dateLisible, messagePourApp, motValide } from "@/lib/suppressionCompte/regles";

const CADRE = "bg-white dark:bg-gray-900 rounded-3xl border p-6 sm:p-8 mb-5";

export default function SupprimerIci() {
  const [etat, setEtat] = useState("chargement"); // chargement | anonyme | a_demander | prevue | faite | illisible
  const [compte, setCompte] = useState("");
  const [prevueLe, setPrevueLe] = useState(null);
  const [saisie, setSaisie] = useState("");
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState("");

  useEffect(() => {
    let annule = false;
    (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const user = data?.session?.user;
        if (!user) {
          if (!annule) setEtat("anonyme");
          return;
        }
        const { data: profil, error } = await supabase.from("profiles").select("deleted_at").eq("id", user.id).maybeSingle();
        if (error) throw error;
        if (annule) return;
        setCompte(user.email || (user.phone ? `+${String(user.phone).replace(/^\+/, "")}` : ""));
        setPrevueLe(profil?.deleted_at || null);
        setEtat(profil?.deleted_at ? "prevue" : "a_demander");
      } catch (err) {
        console.error(err);
        if (!annule) setEtat("illisible");
      }
    })();
    return () => {
      annule = true;
    };
  }, []);

  const demander = async (e) => {
    e.preventDefault();
    if (!motValide(saisie) || enCours) return;
    setEnCours(true);
    setErreur("");
    try {
      const { data: date, error } = await supabase.rpc("request_own_account_deletion");
      if (error) throw error;
      if (!date) throw new Error("demande refusée");
      setPrevueLe(date);
      setEtat("faite");
      // Puis déconnexion, ici et dans l'application.
      window.ReactNativeWebView?.postMessage(messagePourApp(date));
      await supabase.auth.signOut();
    } catch (err) {
      console.error(err);
      setErreur("La demande n'a pas pu être enregistrée. Réessayez, ou écrivez-nous (adresse plus bas).");
    } finally {
      setEnCours(false);
    }
  };

  const annuler = async () => {
    setEnCours(true);
    setErreur("");
    try {
      const { data: ok, error } = await supabase.rpc("cancel_own_account_deletion");
      if (error) throw error;
      if (!ok) throw new Error("annulation refusée");
      setPrevueLe(null);
      setSaisie("");
      setEtat("a_demander");
    } catch (err) {
      console.error(err);
      setErreur("L'annulation n'a pas pu être enregistrée. Réessayez.");
    } finally {
      setEnCours(false);
    }
  };

  if (etat === "chargement") return null;

  const messageErreur = erreur ? (
    <p role="alert" className="text-xs font-bold text-red-700 dark:text-red-300 mt-3">
      {erreur}
    </p>
  ) : null;

  if (etat === "anonyme" || etat === "illisible") {
    return (
      <section className={`${CADRE} border-gray-200/80 dark:border-gray-800`}>
        <h2 className="text-lg font-extrabold mb-1">Faire la demande maintenant</h2>
        <p className="text-sm text-gray-700 dark:text-gray-300 leading-relaxed mb-4">
          Connectez-vous : le bouton de suppression apparaît sur cette page.
        </p>
        <Link
          href="/login?redirect=/suppression-compte"
          className="inline-flex items-center justify-center text-center min-h-[48px] px-5 py-2 rounded-xl bg-red-600 text-white text-sm font-extrabold hover:bg-red-700"
        >
          Se connecter pour supprimer mon compte
        </Link>
      </section>
    );
  }

  if (etat === "faite") {
    return (
      <section className={`${CADRE} border-red-200 dark:border-red-900/60`} role="status">
        <h2 className="text-lg font-extrabold mb-1">Demande enregistrée</h2>
        <p className="text-sm text-gray-700 dark:text-gray-300 leading-relaxed">
          Votre compte sera supprimé le <strong>{dateLisible(prevueLe)}</strong>. Vous êtes déconnecté. Pour annuler avant cette date,
          reconnectez-vous et appuyez sur « Annuler la suppression ».
        </p>
      </section>
    );
  }

  if (etat === "prevue") {
    return (
      <section className={`${CADRE} border-red-200 dark:border-red-900/60`}>
        <h2 className="text-lg font-extrabold mb-1">Suppression prévue le {dateLisible(prevueLe)}</h2>
        <p className="text-sm text-gray-700 dark:text-gray-300 leading-relaxed mb-4 break-words">Compte : {compte}</p>
        <button
          type="button"
          onClick={annuler}
          disabled={enCours}
          className="min-h-[48px] px-5 rounded-xl bg-emerald-600 text-white text-sm font-extrabold disabled:opacity-50 cursor-pointer"
        >
          {enCours ? "…" : "Annuler la suppression"}
        </button>
        {messageErreur}
      </section>
    );
  }

  return (
    <section className={`${CADRE} border-red-200 dark:border-red-900/60`}>
      <h2 className="text-lg font-extrabold mb-1">Supprimer mon compte</h2>
      <p className="text-sm text-gray-700 dark:text-gray-300 leading-relaxed break-words">
        Compte : <strong>{compte}</strong>
      </p>
      <p className="text-sm text-gray-700 dark:text-gray-300 leading-relaxed mt-2">
        Le compte sera supprimé dans 30 jours. D&apos;ici là, vous pouvez annuler avec le bouton « Annuler la suppression ».
      </p>
      <form onSubmit={demander} className="mt-4">
        <label htmlFor="mot-suppression" className="block text-sm font-bold mb-2">
          Pour confirmer, tapez {MOT_CONFIRMATION}
        </label>
        <input
          id="mot-suppression"
          value={saisie}
          onChange={(e) => setSaisie(e.target.value)}
          autoComplete="off"
          autoCapitalize="characters"
          className="w-full max-w-xs min-h-[48px] px-4 rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-950 text-base"
        />
        <button
          type="submit"
          disabled={!motValide(saisie) || enCours}
          className="block min-h-[48px] mt-3 px-5 rounded-xl bg-red-600 text-white text-sm font-extrabold disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
        >
          {enCours ? "…" : "Supprimer mon compte"}
        </button>
      </form>
      {messageErreur}
    </section>
  );
}
