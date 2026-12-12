"use client";

/**
 * Avis affiché à une personne connectée dont le compte doit être supprimé : se reconnecter n'annule plus rien, on le lui propose.
 */
import { useState } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/lib/supabase";
import { dateLisible } from "@/lib/suppressionCompte/regles";

export default function AvisSuppressionPrevue() {
  const { user, profile, refreshProfile } = useAuth();
  const chemin = usePathname();
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState("");
  const [annulee, setAnnulee] = useState(null);

  // La page de suppression a déjà son propre bloc.
  if (chemin === "/suppression-compte") return null;
  if (!user || profile?.id !== user.id || !profile.deleted_at || annulee === profile.deleted_at) return null;

  const annuler = async () => {
    setEnCours(true);
    setErreur("");
    try {
      const { data: ok, error } = await supabase.rpc("cancel_own_account_deletion");
      if (error) throw error;
      if (!ok) throw new Error("annulation refusée");
      setAnnulee(profile.deleted_at);
      await refreshProfile();
    } catch (err) {
      console.error(err);
      setErreur("Annulation impossible pour le moment. Réessayez.");
    } finally {
      setEnCours(false);
    }
  };

  return (
    <div role="alert" className="bg-red-50 dark:bg-red-950/40 border-b border-red-200 dark:border-red-900 text-red-900 dark:text-red-100 px-4 py-3">
      <div className="max-w-5xl mx-auto flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="flex-1 min-w-[200px] text-xs sm:text-sm font-bold">
          Ton compte sera supprimé le {dateLisible(profile.deleted_at)}.{erreur ? ` ${erreur}` : ""}
        </p>
        <button
          type="button"
          onClick={annuler}
          disabled={enCours}
          className="min-h-[44px] px-4 rounded-xl bg-emerald-600 text-white text-xs font-extrabold disabled:opacity-50 cursor-pointer"
        >
          {enCours ? "…" : "Annuler la suppression"}
        </button>
      </div>
    </div>
  );
}
