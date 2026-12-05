// Voix de la formation : fichier enregistré par l'utilisateur s'il existe pour ce texte, sinon voix de synthèse de l'iPhone.
// 1) un fichier pour le texte entier ; 2) sinon, une consigne à modèle commun (« Où entends-tu « X » ? ») se joue en morceaux
// (morceau fixe + son ou lettre cité) si TOUS les morceaux existent ; 3) sinon la voix de synthèse dit tout le texte.
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import * as Speech from 'expo-speech';

import type { ContenuFormation } from './contenu';
import { nomFichier } from './nomFichier';

let lecteurEnCours: AudioPlayer | null = null;
let abonnement: { remove: () => void } | null = null;
// Change à chaque arrêt : une suite de morceaux commencée avant ne continue pas.
let jeton = 0;

export function arreter(): void {
  jeton++;
  Speech.stop();
  if (abonnement) {
    try { abonnement.remove(); } catch { /* rien */ }
    abonnement = null;
  }
  if (lecteurEnCours) {
    try { lecteurEnCours.pause(); lecteurEnCours.remove(); } catch { /* rien */ }
    lecteurEnCours = null;
  }
}

function jouerSuite(sources: number[], moi: number, secours: () => void): void {
  let k = 0;
  const suivant = () => {
    if (moi !== jeton || k >= sources.length) return;
    try {
      const lecteur = createAudioPlayer(sources[k++]);
      lecteurEnCours = lecteur;
      abonnement = lecteur.addListener('playbackStatusUpdate', (etat) => {
        if (!etat.didJustFinish || moi !== jeton) return;
        try { abonnement?.remove(); } catch { /* rien */ }
        abonnement = null;
        try { lecteur.remove(); } catch { /* rien */ }
        if (lecteurEnCours === lecteur) lecteurEnCours = null;
        suivant();
      });
      lecteur.play();
    } catch {
      if (k === 1) secours(); // rien n'a encore été dit : la voix de synthèse prend le relais
    }
  };
  suivant();
}

export function direAvecVoix(contenu: ContenuFormation, texte: string, vitesse: number): void {
  arreter();
  const moi = jeton;
  const parle = contenu.texteParle(texte);
  const secours = () => Speech.speak(parle, { language: 'fr-FR', rate: vitesse });
  const entier = contenu.SONS[nomFichier(parle)];
  if (entier) return jouerSuite([entier], moi, secours);
  const liste = contenu.morceaux(parle, contenu.GABARITS);
  if (liste) {
    const sources = liste.map((m) => contenu.SONS[nomFichier(m)]);
    if (sources.every(Boolean)) return jouerSuite(sources, moi, secours);
  }
  secours();
}
