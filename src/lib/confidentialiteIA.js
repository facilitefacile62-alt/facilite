/**
 * Ce que la page /confidentialite dit de l'intelligence artificielle, selon l'interrupteur IA_CANDIDATS_SANS_DEEPSEEK (src/lib/iaCandidats.js).
 *
 * La page ne décide rien toute seule : la page serveur (src/app/confidentialite/page.js) lit l'interrupteur À CHAQUE DEMANDE, comme les routes qui envoient les
 * données, puis passe le résultat au composant d'affichage. Les deux modes sont décrits ICI, en texte pur, pour qu'un test puisse vérifier que la page correspond
 * au mode (tests/unit/confidentialite-suit-interrupteur.spec.js) :
 *  - interrupteur fermé (comportement d'aujourd'hui) : DeepSeek (Chine) reçoit le texte des CV, Groq sert de secours pour l'import et le diagnostic de CV ;
 *  - interrupteur ouvert : les données de candidats ne vont qu'à Google (Gemini, offre payante) ; DeepSeek ne garde que des tâches sans donnée de candidat
 *    (annonces Marketplace, assistant vocal) ; Groq ne reçoit plus rien et disparaît de la liste.
 */
import { FOURNISSEURS } from "./fournisseursDonnees";

/**
 * Liste des prestataires telle qu'elle est publiée dans le mode demandé.
 * Un prestataire peut porter une variante `sansDeepseek` : { role, detail } remplace ses textes ; { masque: true } le retire de la liste.
 */
export function fournisseursSelonMode(sansDeepseek, liste = FOURNISSEURS) {
  const publies = [];
  for (const f of liste) {
    const variante = f.sansDeepseek;
    if (sansDeepseek && variante?.masque) continue;
    if (sansDeepseek && variante) {
      const copie = { ...f, ...variante };
      delete copie.sansDeepseek;
      publies.push(copie);
    } else {
      publies.push(f);
    }
  }
  return publies;
}

const TRANSFERTS_BASE =
  "Certains de ces prestataires sont installés ou traitent vos données hors du Sénégal : en Europe (notre hébergement principal est en Irlande), aux États-Unis et, pour DeepSeek, en Chine.";

const FONCTIONS_CV =
  "l'import de CV, le diagnostic de CV, l'amélioration de texte, le remplissage automatique du créateur de CV ou l'assistant « magique », ou quand vous ajoutez un document à votre profil";

/** Paragraphes de la section 8 qui dépendent du mode : `transferts` (pays) et `ia` (ce qui part où, pour les CV). */
export function textesIA(sansDeepseek) {
  if (sansDeepseek) {
    return {
      transferts:
        `${TRANSFERTS_BASE} Aucune donnée de candidat (CV, profil, coordonnées, candidatures) n'est envoyée en Chine : DeepSeek ne reçoit que le texte des annonces de la Marketplace à optimiser et les questions posées à l'assistant vocal. ` +
        "Vos données peuvent être transférées dans ces pays pour être traitées.",
      ia:
        `Quand vous utilisez ${FONCTIONS_CV}, le texte de votre CV (nom, coordonnées, parcours) est envoyé uniquement à Google (Gemini), aux États-Unis, dans le cadre de son offre payante. ` +
        "Il n'est jamais envoyé à DeepSeek, en Chine, ni à Groq. Les CV envoyés en photo ou en PDF scanné sont lus par Google (Gemini) également. " +
        "Quand un recruteur lance la mise en correspondance des profils, le nom, la ville, les compétences et un extrait du CV des profils proposés sont envoyés à Google (Gemini) seulement. " +
        "Si Google ne répond pas, la fonction affiche un message d'indisponibilité ou un résultat simplifié obtenu sans intelligence artificielle : vos données ne sont envoyées à aucun autre prestataire à la place.",
    };
  }
  return {
    transferts: `${TRANSFERTS_BASE} Vos données peuvent donc y être transférées pour être traitées.`,
    ia:
      `Quand vous utilisez ${FONCTIONS_CV}, le texte de votre CV (nom, coordonnées, parcours) est envoyé à DeepSeek, en Chine, qui le traite et le conserve et où la loi chinoise s'applique. ` +
      "Pour l'import et le diagnostic de CV, si DeepSeek ne répond pas, ce texte peut être envoyé à Groq, aux États-Unis. " +
      "Les CV envoyés en photo ou en PDF scanné sont lus par Google (Gemini). " +
      "Quand un recruteur lance la mise en correspondance des profils, le nom, la ville, les compétences et un extrait du CV des profils proposés sont envoyés à DeepSeek.",
  };
}
