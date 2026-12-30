// Textes courts du parcours de paiement FStore. Français : version livrée. Wolof : À RELIRE par un locuteur avant tout affichage ; il n'est
// proposé que si la variable serveur FSTORE_WOLOF vaut « true » (éteinte par défaut).
export const TEXTES_FR = Object.freeze({
  accroche: "On écrit pour vous.",
  champs: { poste: "Quel travail ?", entreprise: "Quelle entreprise ?", destinataire: "Pour qui ?", langues: "Quelles langues ?", note: "Un détail ?" },
  numero: "Votre numéro",
  aPayer: "À payer",
  frais: "de frais",
  fraisInclus: "frais compris",
  payerAvec: "Payer avec",
  validez: "Validez sur votre téléphone.",
  attente: "On attend votre paiement…",
  restez: "Restez ici.",
  recommencer: "Recommencer",
  paye: "Payé ✓",
  prepare: (delai) => `On prépare. Prêt ${delai}.`,
  livre: "C'est livré.",
  pasPaye: "Pas payé. Réessayez.",
  rendu: "Argent rendu.",
  aide: "Besoin d'aide ? WhatsApp",
  connexion: "Se connecter",
  numeroInvalide: "Numéro non valide.",
  dejaEnCours: "Paiement déjà en cours.",
  reseau: "Pas d'Internet. Réessayez.",
  echec: "Ça n'a pas marché. Réessayez.",
  patientez: "Attendez 10 minutes.",
  indisponible: "Pas disponible pour le moment.",
  introuvable: "Commande non trouvée. Écrivez-nous.",
  choisir: "Choisis ton moyen de paiement",
  enAttente: "Un paiement est en attente. Vérifie-le avant d'en refaire un.",
  verifier: "Vérifier",
  unique: "Paiement unique. Pas de renouvellement automatique.",
  detail: "Ajouter un détail",
  fermer: "Fermer",
});

const heuresWolof = (delai) => {
  const n = /\d+/.exec(String(delai))?.[0];
  return n ? `ci ${n} waxtu` : "";
};

// À RELIRE (wolof).
export const TEXTES_WO = Object.freeze({
  accroche: "Danu la bindal.",
  champs: { poste: "Ban liggéey ?", entreprise: "Ban entreprise ?", destinataire: "Ngir kan ?", langues: "Yan làkk ?", note: "Am na leneen ?" },
  numero: "Sa numero",
  aPayer: "Li ngay fey",
  frais: "frais",
  fraisInclus: "frais yi ci biir",
  payerAvec: "Fey ak",
  validez: "Nangul ci sa telefon.",
  attente: "Ñu ngi xaar sa paiement…",
  restez: "Toogal fii.",
  recommencer: "Tàmbaliwaat",
  paye: "Fey nga ✓",
  prepare: (delai) => `Ñu ngi koy defar. Dina pare ${heuresWolof(delai)}.`,
  livre: "Jot nga ko.",
  pasPaye: "Feyoo. Jéemaatal.",
  rendu: "Delloo nañu la sa xaalis.",
  aide: "Soxla nga ndimbal ? WhatsApp",
  connexion: "Duggal",
  numeroInvalide: "Numero bi baaxul.",
  dejaEnCours: "Paiement bi mingi dox ba leegi.",
  reseau: "Amul connexion. Jéemaatal.",
  echec: "Antuwul. Jéemaatal.",
  patientez: "Xaaral 10 simili.",
  indisponible: "Amul leegi.",
  introuvable: "Gisuñu sa commande. Bindal ñu.",
  choisir: "Tànnal nu ngay faye",
  enAttente: "Am na paiement buy xaar. Xoolal ko balaa ngay defaraat.",
  verifier: "Xool",
  unique: "Benn yoon ngay fey. Amul renouvellement automatique.",
  detail: "Yokk leneen",
  fermer: "Tëj",
});

export const textesDe = (langue) => (langue === "wo" ? TEXTES_WO : TEXTES_FR);
