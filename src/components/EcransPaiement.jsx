// Écrans communs d'APRÈS paiement Orange Money (jetons et formation CV). Aucun d'eux ne contient de QR ni de bouton de paiement : tant que
// l'un d'eux est affiché, le client ne peut pas payer une deuxième fois par erreur. Les boutons sont fournis par la page (`children`).

export const BOUTON_PRINCIPAL =
  "w-full py-3.5 px-6 rounded-2xl bg-orange-500 hover:bg-orange-600 text-white font-extrabold text-sm flex items-center justify-center gap-2 transition-colors";
export const BOUTON_SECONDAIRE =
  "w-full py-3.5 px-6 rounded-2xl border border-gray-200 dark:border-gray-700 text-gray-900 dark:text-white hover:bg-gray-50 dark:hover:bg-gray-800 font-extrabold text-sm flex items-center justify-center gap-2 transition-colors";

/** Orange a annoncé le paiement (ou le client revient de Max it), mais le serveur ne l'a pas encore confirmé. */
export function PaiementAConfirmer({ message = "Cette page se met à jour toute seule.", enAttente = true, children }) {
  return (
    <div className="text-center py-4" data-testid="paiement-a-confirmer" role="status">
      {enAttente && <span className="inline-block w-6 h-6 border-2 border-orange-500 border-t-transparent rounded-full animate-spin"></span>}
      <p className="text-sm font-bold text-gray-900 dark:text-white mt-3">Paiement en cours de confirmation</p>
      <p className="text-xs text-gray-600 dark:text-gray-400 mt-1">Ne payez pas une deuxième fois. {message}</p>
      {children && <div className="mt-5 flex flex-col gap-2">{children}</div>}
    </div>
  );
}

/** Paiement confirmé par le serveur. */
export function PaiementValide({ message, children }) {
  return (
    <div className="text-center py-4" data-testid="paiement-valide" role="status">
      <div className="w-16 h-16 bg-green-50 dark:bg-green-950/40 text-green-600 dark:text-green-400 rounded-2xl flex items-center justify-center mx-auto mb-3 text-2xl">
        <i className="fa-solid fa-check"></i>
      </div>
      <p className="text-xl font-extrabold text-gray-900 dark:text-white">Paiement validé ✓</p>
      <p className="text-sm text-gray-700 dark:text-gray-300 mt-2 leading-relaxed">{message}</p>
      <div className="mt-6 flex flex-col gap-2">{children}</div>
    </div>
  );
}
