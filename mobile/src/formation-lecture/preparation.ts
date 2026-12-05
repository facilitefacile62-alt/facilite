// Script injecté dans chaque page de la formation avant son chargement.
// Les pages utilisent la voix du navigateur (speechSynthesis) : on la remplace par un envoi de message à l'application,
// qui choisit la voix de l'utilisateur (fichier enregistré) ou, à défaut, la voix de synthèse de l'iPhone.
// Les liens « lecon-N.html » sont interceptés pour changer de page dans l'application.
export const PREPARATION = `
(function () {
  window.__SONS_APP = true; // l'application choisit elle-même : fichier de voix de l'utilisateur, sinon voix de synthèse
  var envoyer = function (objet) { window.ReactNativeWebView.postMessage(JSON.stringify(objet)); };
  var voix = {
    speak: function (u) { envoyer({ type: 'dire', texte: u.text, vitesse: u.rate }); },
    cancel: function () { envoyer({ type: 'stop' }); },
    getVoices: function () { return [{ lang: 'fr-FR', name: 'iPhone' }]; }
  };
  var Phrase = function (texte) { this.text = texte; this.lang = 'fr-FR'; this.rate = 1; this.voice = null; };
  // speechSynthesis est en lecture seule : on le remplace avec defineProperty.
  Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: Phrase, configurable: true, writable: true });
  Object.defineProperty(window, 'speechSynthesis', { value: voix, configurable: true, writable: true });
  document.addEventListener('click', function (e) {
    var lien = e.target.closest && e.target.closest('a[href]');
    if (!lien) return;
    var adresse = lien.getAttribute('href') || '';
    if (/[.]html$/.test(adresse)) {
      e.preventDefault();
      envoyer({ type: 'ouvrir', page: adresse.replace(/[.]html$/, '') });
    }
  }, true);
})();
true;
`;
