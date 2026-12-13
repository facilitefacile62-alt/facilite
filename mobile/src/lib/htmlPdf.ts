// Affichage d'un PDF DANS l'application (WebView) avec pdf.js : le lien du fichier ne part chez aucun service tiers (avant, sur
// Android, il passait par la visionneuse en ligne de Google). Seule la bibliothèque est chargée depuis cdnjs. Aucun module natif.
//
// isEvalSupported: false ferme une faille connue de cette version de pdf.js (CVE-2024-4367 : un PDF piégé pouvait exécuter du code).
// Aucun import : testable seul.
const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
const PDFJS_WORKER = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

/** Au-delà, la mémoire d'un petit téléphone ne suit plus : la suite se lit avec le bouton de téléchargement. */
export const PAGES_MAX = 30;

// « < » est échappé : une adresse ne peut pas refermer la balise <script> et ajouter son propre code.
const litteral = (s: string) => JSON.stringify(s).replace(/</g, '\\u003c');

/** `premiereSeulement` : la vignette du profil (une page, sans zoom ni message). Sinon le document entier, avec zoom à deux doigts. */
export function htmlPdf(url: string, { premiereSeulement = false }: { premiereSeulement?: boolean } = {}): string {
  const zoom = premiereSeulement ? '' : ', maximum-scale=5';
  const style = premiereSeulement
    ? 'html,body{margin:0;padding:0;background:#fff;overflow:hidden}canvas{display:block;width:100%}'
    : 'html,body{margin:0;padding:0;background:#1F2430}canvas{display:block;width:100%;margin-bottom:8px;background:#fff}p{color:#cfd3dc;font:14px sans-serif;text-align:center;padding:24px}';
  return `<!doctype html><html><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1${zoom}" />
<style>${style}</style></head><body>${premiereSeulement ? '' : '<p id="m">Chargement…</p>'}<div id="d"></div>
<script src="${PDFJS}"></script>
<script>
(function () {
  var dire = function (etat) { window.ReactNativeWebView && window.ReactNativeWebView.postMessage(etat); };
  var message = function (texte) {
    var m = document.getElementById('m');
    if (!m) return;
    if (texte) m.textContent = texte; else m.remove();
  };
  var echec = function () { message("Impossible d'afficher ce document. Utilisez le bouton de téléchargement, en haut."); dire('erreur'); };
  if (!window.pdfjsLib) return echec();
  pdfjsLib.GlobalWorkerOptions.workerSrc = '${PDFJS_WORKER}';
  pdfjsLib.getDocument({ url: ${litteral(url)}, isEvalSupported: false }).promise
    .then(function (pdf) {
      var total = ${premiereSeulement ? '1' : `Math.min(pdf.numPages, ${PAGES_MAX})`};
      var dessiner = function (n) {
        return pdf.getPage(n).then(function (page) {
          var base = page.getViewport({ scale: 1 });
          var scale = Math.min(${premiereSeulement ? '3' : '2.5'}, (window.innerWidth * (window.devicePixelRatio || 1)) / base.width);
          var vp = page.getViewport({ scale: scale });
          var c = document.createElement('canvas');
          c.width = vp.width; c.height = vp.height;
          document.getElementById('d').appendChild(c);
          return page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise.then(function () {
            if (n === 1) message('');
            return n < total ? dessiner(n + 1) : null;
          });
        });
      };
      return dessiner(1);
    })
    .then(function () { dire('ok'); })
    .catch(echec);
})();
</script></body></html>`;
}
