"use client";

import Link from "next/link";

// Espace recruteur, onglet « Candidatures » : ce que voit un recruteur en formule GRATUITE (décision du 11/12/2026). Il publie gratuitement, mais ne reçoit
// pas les candidatures dans Facilité et n'a pas les filtres : ils s'ouvrent avec Essentiel ou Pro. Les candidatures reçues avant la bascule restent listées
// sous ce bandeau (le serveur ne renvoie aux recruteurs gratuits que les anciennes).
// Sur le site, le bouton « Passez à Essentiel » mène à la page des formules. L'application iPhone n'a PAS cet écran (aucun espace recruteur dans l'app).
export default function CandidaturesVerrouillees({ nbAnciennes = 0 }) {
  return (
    <div className="border-b border-amber-200 bg-amber-50 px-6 py-5" data-testid="candidatures-verrouillees">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 flex-none items-center justify-center rounded-full bg-amber-100 text-amber-700" aria-hidden="true">
            <i className="fa-solid fa-lock"></i>
          </span>
          <div>
            <h3 className="text-sm font-extrabold text-amber-950">Les nouvelles candidatures ne sont pas reçues dans Facilité</h3>
            <p className="mt-1 text-xs font-medium leading-relaxed text-amber-900/85">
              Avec la formule Gratuit, les candidats vous contactent par l’e-mail, le WhatsApp ou le lien de vos offres. Recevoir les candidatures ici, les trier et
              les filtrer (offre, statut, score, ville) demande la formule Essentiel ou Pro.
              {nbAnciennes > 0 ? " Les candidatures reçues avant ce changement restent visibles ci-dessous." : ""}
            </p>
          </div>
        </div>
        <Link
          href="/devenir-recruteur#formules"
          className="inline-flex flex-none items-center justify-center rounded-xl bg-[#10E688] px-4 py-2.5 text-xs font-extrabold text-gray-900 transition hover:brightness-95 focus:outline-none focus-visible:ring-4 focus-visible:ring-[#10E688]/40"
        >
          Passez à Essentiel
        </Link>
      </div>
    </div>
  );
}
