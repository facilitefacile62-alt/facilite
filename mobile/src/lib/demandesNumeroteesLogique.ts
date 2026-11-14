// Demandes numérotées : règle PURE (sans import), testable seule.
//
// Une réponse qui arrive en retard (un calcul d'itinéraire sur 57 km met plusieurs secondes) ne doit être gardée que si c'est encore la DERNIÈRE demande faite, et seulement si personne ne
// l'a annulée entre-temps. Sans cela, la croix « Effacer le trajet » semblait ne rien faire : le trajet revenait dès que le calcul se terminait (relevé le 14/11/2026).
export function creerDemandesNumerotees() {
  let courant = 0;
  return {
    /** Nouvelle demande : renvoie son numéro, qui rend périmées toutes les demandes précédentes. */
    nouvelle(): number {
      courant += 1;
      return courant;
    },
    /** Annulation (croix, arrêt du guidage) : aucune réponse encore attendue ne sera gardée. */
    invalider(): void {
      courant += 1;
    },
    /** Vrai si la réponse de cette demande peut encore être utilisée. */
    estCourante(numero: number): boolean {
      return numero === courant;
    },
  };
}
