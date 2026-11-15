const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Carrousel de la carte Locaux — 14/11/2026 :
 *  - « quand je zoome, ça revient » : un appui sur une boutique (épingle ou pastille du bas) ramenait la carte au zoom 15, même depuis le zoom 19, ce qui réorganisait toutes les bulles ;
 *  - « si je clique sur l'icône d'une boutique, ça fixe et montre son carrousel, même s'il était fermé, sans fermer les autres carrousels » ;
 *  - « une autre touche : blanche quand j'ai fermé un carrousel ; un appui fait revenir les carrousels fermés » (blanc = actif, sombre = inactif, comme la touche Carrousel).
 * Mesuré dans un navigateur sur le vrai code de la carte (boutiques fabriquées, 3 boutiques espacées de 130 m) : croix sur 2 bulles = messages « fermees:1 » puis « fermees:2 » ; appui sur
 * l'épingle de la 1re = SEULE sa bulle revient (« fermees:1 »), la 3e bulle reste le même élément à la même place ; la touche Rouvrir remet tout (« fermees:0 ») ; centrer vers le zoom 15 :
 * depuis 19 = reste 19, depuis 13 = 15, Recentrer (sans l'option) = 15 comme avant. Aucun message « fermees » tant qu'aucune bulle n'est fermée (les autres écrans qui utilisent la carte
 * ne reçoivent rien).
 */
const racine = path.join(__dirname, "../..");
const lire = (p) => fs.readFileSync(path.join(racine, p), "utf8").replace(/\r\n/g, "\n");
const carte = () => lire("mobile/src/components/CarteLeaflet.tsx");
const locaux = () => lire("mobile/src/app/marketplace/autour.tsx");
const corps = (c, debut, fin) => {
  const i = c.indexOf(debut);
  expect(i).toBeGreaterThan(0);
  const j = c.indexOf(fin, i);
  expect(j).toBeGreaterThan(i);
  return c.slice(i, j);
};

test("la carte annonce le nombre de boutiques dont la bulle est fermée, sans jamais écrire aux autres écrans", () => {
  const c = carte();
  expect(c).toContain("var nbFermeesEnvoye = 0;");
  expect(c).toContain("function signalerFermees(forcer) {");
  expect(c).toContain("if (forcer || n !== nbFermeesEnvoye) { nbFermeesEnvoye = n; envoyer('fermees:' + n); }");
  // le compte ne porte que sur les boutiques de la liste courante
  expect(c).toContain("var n = (donneesPopups || []).filter(function (d) { return bullesFermees[d.cle]; }).length;");
  // fermer une bulle prévient ; nouvelle liste de bulles (ou page rechargée) : mise à jour forcée seulement s'il y a des bulles
  expect(corps(c, "function fermerBulle(contenu) {", "function metres(a, b) {")).toContain("signalerFermees();");
  expect(c).toContain("signalerFermees(!!donneesPopups);");
});

test("un appui sur l'épingle (ou la pastille du bas) d'une boutique fermée rouvre SA bulle seulement : les autres ne sont ni recréées ni regroupées", () => {
  const c = carte();
  const r = corps(c, "function rouvrirBulle(cle) {", "function amenerBoutique(cle) {");
  expect(r).toContain("var p = poserBulle([d]);");
  expect(r).toContain("amenerAuDessus(p);");
  expect(r).toContain("signalerFermees();");
  // aucune réorganisation générale
  expect(r).not.toContain("fusionnerPopups()");
  expect(r).not.toContain("fermerPopups()");
  expect(r).not.toContain("pairesFusion");
  // si elle en recouvre une autre (10 % au moins) et que sa boutique est plus basse : vers le bas, elle seule
  expect(r).toContain("< 0.1) return;");
  expect(r).toContain("if (dq && yMa >= carte.latLngToContainerPoint([dq.lat, dq.lng]).y) gene = true;");
  expect(r).toContain("dessous[cle] = true;");
  expect(c).toContain("if (bullesFermees[cle]) { rouvrirBulle(cle); return; }");
  // la pose d'UNE bulle est partagée avec l'affichage général
  expect(c).toContain("function poserBulle(membres) {");
  expect(c).toContain("groupesPopups().forEach(poserBulle);");
  // appelée par l'application pour les pastilles du bas
  expect(c).toContain("window.montrerBulle = function (cle) { amenerBoutique(cle); };");
  expect(c).toContain("montrerBulle: (id) => executer(`window.montrerBulle && window.montrerBulle(${JSON.stringify(id)})`),");
});

test("la touche Rouvrir remet d'un coup toutes les bulles fermées", () => {
  const c = carte();
  const r = corps(c, "window.rouvrirBulles = function () {", "carte.on('zoomend', function () { if (donneesPopups) fusionnerPopups(); });");
  expect(r).toContain("if (!donneesPopups || !Object.keys(bullesFermees).length) return;");
  expect(r).toContain("bullesFermees = {};");
  expect(r).toContain("zoomFusion = null;");
  expect(r).toContain("fusionnerPopups();");
  expect(r).toContain("signalerFermees();");
  expect(c).toContain("rouvrirBulles: () => executer('window.rouvrirBulles && window.rouvrirBulles()'),");
});

test("un appui sur une boutique ne ramène JAMAIS la carte en arrière : le zoom demandé est un minimum", () => {
  const c = carte();
  const r = corps(c, "window.centrer = function (lat, lng, z, decalage, sansDezoom) {", "window.memoriserVue = function () {");
  expect(r).toContain("var cible = z ? (sansDezoom ? Math.max(z, carte.getZoom()) : z) : carte.getZoom();");
  expect(r).toContain("carte.setView([lat, lng], cible, { animate: false });");
  // la valeur calculée, vérifiée : depuis le zoom 19 vers 15 = 19 ; depuis 13 = 15 ; sans l'option (Recentrer) = 15 ; sans zoom demandé = zoom courant
  const cible = (z, sansDezoom, courant) => (z ? (sansDezoom ? Math.max(z, courant) : z) : courant);
  expect(cible(15, true, 19)).toBe(19);
  expect(cible(15, true, 13)).toBe(15);
  expect(cible(15, false, 19)).toBe(15);
  expect(cible(null, true, 17)).toBe(17);
  expect(c).toContain("centrer: (lat, lng, z, decalage, sansDezoom) => executer(`window.centrer && window.centrer(${lat}, ${lng}, ${z ?? 'null'}, ${decalage ?? 'null'}, ${sansDezoom ? 'true' : 'false'})`),");
  const a = locaux();
  expect(a).toContain("carte?.montrerBulle(id);");
  expect(a).toContain("if (b) carte?.centrer(b.latitude, b.longitude, zoom, -0.07, true);");
  // « Recentrer » (bouton rond de la carte) garde son zoom exact
  expect(a).toContain("action: () => position && carte?.centrer(position.latitude, position.longitude, 15), couleur: BLEU");
});

test("touche « Rouvrir » : blanche s'il y a des carrousels fermés, sombre sinon (comme la touche Carrousel)", () => {
  const a = locaux();
  expect(a).toContain("const [fermees, setFermees] = useState(0);");
  expect(a).toContain("if (id.startsWith('fermees:')) {");
  expect(a).toContain("setFermees(Number(id.slice(8)) || 0);");
  expect(a).toContain("const nbFermees = carrousel ? fermees : 0;");
  expect(a).toContain("backgroundColor: nbFermees > 0 ? '#fff' : 'rgba(20,24,33,0.92)'");
  expect(a).toContain("if (nbFermees > 0) carte?.rouvrirBulles();");
  expect(a).toContain("{nbFermees > 0 ? `Rouvrir (${nbFermees})` : 'Rouvrir'}");
  // la touche Carrousel garde sa règle : blanc = activé, sombre = désactivé
  expect(a).toContain("backgroundColor: carrousel ? '#fff' : 'rgba(20,24,33,0.92)'");
  // posée sous la touche Carrousel, HORS de la rangée qui défile (sur un écran étroit elle restait cachée au bout de la rangée)
  expect(a.indexOf("Rouvrir les carrousels fermés")).toBeGreaterThan(a.indexOf(">Carrousel</Text>"));
  expect(a.indexOf("Rouvrir les carrousels fermés")).toBeGreaterThan(a.indexOf("</ScrollView>"));
  expect(a).toContain('<View className="flex-row flex-wrap items-center gap-2">');
  // l'invitation à activer la position reste, sur la même rangée
  expect(a).toContain("📍 Activer ma position pour voir les boutiques proches");
});
