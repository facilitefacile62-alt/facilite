/**
 * Interrupteur du bouton « Continuer avec Apple » du SITE (connexion et inscription).
 *
 * Éteint par défaut : le bouton n'apparaît que si la variable d'environnement NEXT_PUBLIC_APPLE_WEB_ACTIF vaut exactement « true » (à poser dans Vercel
 * APRÈS avoir réglé et testé la configuration Apple, puis redéployer : une variable NEXT_PUBLIC_ est figée dans le code au moment du build).
 * L'application iPhone n'est pas concernée : elle utilise son propre identifiant (com.ffacilite.mobile) et ne lit pas cet interrupteur.
 */
export const APPLE_WEB_ACTIF = process.env.NEXT_PUBLIC_APPLE_WEB_ACTIF === "true";
