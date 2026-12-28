// RETRAIT AU BUILD des fonctions du tableau « Cachées » (version envoyée à Google Play et à l'App Store).
//
// Actif seulement si EXPO_PUBLIC_VERSION_BOUTIQUE=1 au moment du build (profils de eas.json). Aucun fichier n'est effacé ni modifié : Metro ne met
// simplement pas les écrans dans le paquet, et remplace les blocs retirés par un composant vide. Sans la variable, rien ne change.
// Les interrupteurs correspondants répondent « fermé » (src/lib/featureFlagsLogique.ts) et les liens directs ramènent à l'accueil
// (src/lib/ecransMasquesLogique.ts). Ce n'est JAMAIS un réglage du serveur.
const path = require("path");

/** Écrans de src/app (sans « .tsx ») qui ne sont pas mis dans le paquet. */
const ECRANS_RETIRES = [
  "(tabs)/extracteur",
  "fonctionnalites",
  "mon-profil/scanner-document",
  "marketplace/scanner-document",
  "(auth)/register",
  "(auth)/verifiez-votre-email",
  "(auth)/forgot-password",
  "nouveau-mot-de-passe",
  "mon-profil/achat-cv-apercu",
  "mon-profil/achat-cv-payer",
  "marketplace/vendre/facturation",
  "marketplace/commandes",
  "marketplace/suivi/[id]",
  "marketplace/rubrique/[cle]", // « arrive dans une prochaine mise à jour » (Boost, livraison, réglages) : aucun bouton n'y mène, retiré pour l'examen Apple
  "marketplace/vendre/commandes-recues",
  "marketplace/livraisons",
  "marketplace/livraisons-disponibles",
  "marketplace/vendre/livreur",
  "marketplace/trouver-livreur",
  "marketplace/voyages",
  "marketplace/mes-voyages",
  "marketplace/voyage-suivi",
  "marketplace/groupages",
  "marketplace/rejoindre-groupage",
];

/** Composants de src/components remplacés par un composant vide (export par défaut seulement). */
const COMPOSANTS_VIDES = ["RemplissageRapide", "ModalTrouverLivreur", "CommandeRapideModal", "CatalogueCv", "CatalogueModelesDocuments"];

const SEP = "[/\\\\]";
const echapper = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const motifEcran = (ecran) => new RegExp(["", "src", "app", ...ecran.split("/").map(echapper)].join(SEP) + "\\.tsx$");
const motifComposant = new RegExp(["", "src", "components", `(${COMPOSANTS_VIDES.join("|")})`].join(SEP) + "\\.tsx$");

const estActif = () => process.env.EXPO_PUBLIC_VERSION_BOUTIQUE === "1";

function appliquerRetrait(config, racine) {
  if (!estActif()) return config;
  config.resolver.blockList = [].concat(config.resolver.blockList || [], ECRANS_RETIRES.map(motifEcran));
  const vide = path.join(racine, "src", "retrait", "Vide.tsx");
  const precedent = config.resolver.resolveRequest;
  config.resolver.resolveRequest = (contexte, nom, plateforme) => {
    const resultat = (precedent || contexte.resolveRequest)(contexte, nom, plateforme);
    return resultat.type === "sourceFile" && motifComposant.test(resultat.filePath) ? { type: "sourceFile", filePath: vide } : resultat;
  };
  console.log(`[version boutiques] ${ECRANS_RETIRES.length} écrans et ${COMPOSANTS_VIDES.length} blocs retirés du paquet.`);
  return config;
}

module.exports = { ECRANS_RETIRES, COMPOSANTS_VIDES, motifEcran, motifComposant, appliquerRetrait };
