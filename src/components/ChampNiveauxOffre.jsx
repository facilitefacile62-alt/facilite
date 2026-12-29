"use client";

import { LONGUEUR_PRECISION, NIVEAUX_OFFRE, basculerNiveau } from "@/lib/niveauxOffre";

/** Cases à cocher des niveaux d'études demandés par une offre, avec le champ « Autre ». */
export default function ChampNiveauxOffre({ coches = [], precision = "", ancien = "", onChange }) {
  const actuels = coches || [];
  return (
    <fieldset>
      <legend className="block text-xs font-extrabold text-gray-700 mb-1.5">Niveaux d&apos;étude demandés (plusieurs choix possibles)</legend>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
        {NIVEAUX_OFFRE.map((n) => (
          <label key={n.valeur} className="flex items-center gap-2 px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold text-gray-800 cursor-pointer">
            <input
              type="checkbox"
              checked={actuels.includes(n.valeur)}
              onChange={() => onChange({ education_levels: basculerNiveau(actuels, n.valeur), education_other: precision || "" })}
              className="accent-emerald-600 w-4 h-4 flex-shrink-0"
            />
            <span>{n.libelle}</span>
          </label>
        ))}
      </div>
      {actuels.includes("AUTRE") && (
        <div className="mt-2">
          <textarea
            aria-label="Précision sur le niveau demandé"
            value={precision || ""}
            maxLength={LONGUEUR_PRECISION}
            rows={3}
            onChange={(e) => onChange({ education_levels: actuels, education_other: e.target.value })}
            placeholder="Ex. Bac minimum, Bac+2 en géographie, cartographie/SIG, statistique ou équivalent"
            className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-medium focus:outline-none focus:border-emerald-500 focus:bg-white transition"
          />
          <p className="text-[11px] text-gray-400 text-right">{(precision || "").length}/{LONGUEUR_PRECISION}</p>
        </div>
      )}
      {actuels.length === 0 && ancien && ancien !== "Aucun" && (
        <p className="mt-1.5 text-[11px] text-gray-500">Niveau actuel de l&apos;offre : {ancien}. Il est conservé tant que vous ne cochez rien.</p>
      )}
    </fieldset>
  );
}
