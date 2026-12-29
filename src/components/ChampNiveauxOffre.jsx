"use client";

import { useEffect, useId, useRef, useState } from "react";
import { LONGUEUR_PRECISION, NIVEAUX_OFFRE, basculerNiveau, resumeNiveaux } from "@/lib/niveauxOffre";

/**
 * Niveaux d'études demandés par une offre : menu déroulant à choix multiples, puis le champ « Autre ».
 * La liste est dans le flux de la page (elle pousse la suite au lieu de la recouvrir) : rien n'est rogné dans une fenêtre qui défile, et le champ
 * « Autre » apparaît juste sous sa case. `classeLabel` et `classeChamp` reprennent l'aspect de l'ancienne liste de chaque formulaire.
 */
export default function ChampNiveauxOffre({ coches = [], precision = "", ancien = "", onChange, libelle = "Exigence Niveau d'étude requis", classeLabel = "", classeChamp = "" }) {
  const [ouvert, setOuvert] = useState(false);
  const racine = useRef(null);
  const bouton = useRef(null);
  const liste = useRef(null);
  const id = useId();
  const actuels = coches || [];
  const resume = resumeNiveaux(actuels) || (ancien && ancien !== "Aucun" ? ancien : "Aucun niveau choisi");

  // Un toucher ou un clic ailleurs referme le menu.
  useEffect(() => {
    if (!ouvert) return undefined;
    const dehors = (e) => {
      if (racine.current && !racine.current.contains(e.target)) setOuvert(false);
    };
    document.addEventListener("pointerdown", dehors);
    return () => document.removeEventListener("pointerdown", dehors);
  }, [ouvert]);

  const basculer = (valeur) => onChange({ education_levels: basculerNiveau(actuels, valeur), education_other: precision || "" });
  const cases = () => Array.from(liste.current?.querySelectorAll("input") || []);

  const clavier = (e) => {
    if (e.key === "Escape" && ouvert) {
      e.preventDefault();
      e.stopPropagation();
      setOuvert(false);
      bouton.current?.focus();
      return;
    }
    if (e.target.tagName === "TEXTAREA") return;
    // Entrée dans une case ne doit pas envoyer le formulaire : elle coche.
    if (e.key === "Enter" && e.target.type === "checkbox") {
      e.preventDefault();
      basculer(e.target.value);
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!ouvert) {
        setOuvert(true);
        requestAnimationFrame(() => cases()[0]?.focus());
        return;
      }
      const toutes = cases();
      const i = toutes.indexOf(e.target);
      const suivant = i < 0 ? 0 : (i + (e.key === "ArrowDown" ? 1 : -1) + toutes.length) % toutes.length;
      toutes[suivant]?.focus();
    }
  };

  return (
    <div
      ref={racine}
      onKeyDown={clavier}
      onBlur={(e) => {
        // Tabulation hors du menu : il se referme. (Un clic dans le menu n'a pas de cible de remplacement sur certains téléphones : on ne ferme pas.)
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOuvert(false);
      }}
    >
      <span id={`${id}-titre`} className={classeLabel}>
        {libelle}
      </span>
      <button
        ref={bouton}
        type="button"
        aria-expanded={ouvert}
        aria-controls={`${id}-liste`}
        aria-labelledby={`${id}-titre ${id}-resume`}
        onClick={() => setOuvert((o) => !o)}
        className={`${classeChamp} min-h-[44px] flex items-center justify-between gap-2 text-left`}
      >
        <span id={`${id}-resume`} className="truncate">
          {resume}
        </span>
        <i className={`fa-solid fa-chevron-down text-[10px] flex-shrink-0 transition-transform ${ouvert ? "rotate-180" : ""}`} aria-hidden="true"></i>
      </button>
      {ouvert && (
        <div ref={liste} id={`${id}-liste`} role="group" aria-labelledby={`${id}-titre`} className="mt-1 max-h-72 overflow-y-auto overscroll-contain bg-white border border-gray-200 rounded-xl shadow-lg py-1">
          {NIVEAUX_OFFRE.map((n) => (
            <label key={n.valeur} className="flex items-center gap-3 min-h-[44px] px-4 py-2 text-sm font-medium text-gray-900 cursor-pointer hover:bg-emerald-50 focus-within:bg-emerald-50">
              <input type="checkbox" value={n.valeur} checked={actuels.includes(n.valeur)} onChange={() => basculer(n.valeur)} className="accent-emerald-600 w-5 h-5 flex-shrink-0" />
              <span>{n.libelle}</span>
            </label>
          ))}
        </div>
      )}
      {actuels.includes("AUTRE") && (
        <div className="mt-2">
          <textarea
            aria-label="Précision sur le niveau demandé"
            value={precision || ""}
            maxLength={LONGUEUR_PRECISION}
            rows={3}
            onChange={(e) => onChange({ education_levels: actuels, education_other: e.target.value })}
            placeholder="Ex. Bac+2 en géographie, cartographie/SIG ou équivalent"
            className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-medium text-gray-900 focus:outline-none focus:border-emerald-500 focus:bg-white transition"
          />
          <p className="text-[11px] text-gray-400 text-right">{(precision || "").length}/{LONGUEUR_PRECISION}</p>
        </div>
      )}
      {actuels.length === 0 && ancien && ancien !== "Aucun" && (
        <p className="mt-1.5 text-[11px] text-gray-500">Niveau actuel de l&apos;offre : {ancien}. Il est conservé tant que vous ne cochez rien.</p>
      )}
    </div>
  );
}
