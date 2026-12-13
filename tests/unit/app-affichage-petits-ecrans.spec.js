const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");
const ts = require("typescript");

/**
 * Application native, petits écrans (14/11/2026) — défauts relevés en photographiant l'application sur 14 tailles de téléphone (320×568 à 430×932).
 * Ces tests relisent les sources et exécutent la fonction pure ; la mesure réelle se fait dans l'aperçu web de l'application.
 */
const racine = path.join(__dirname, "../..");
const lire = (p) => fs.readFileSync(path.join(racine, p), "utf8").replace(/\r\n/g, "\n");
const charger = (rel) => {
  const code = ts.transpileModule(fs.readFileSync(path.join(racine, rel), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const module_ = { exports: {} };
  new Function("exports", "module", code)(module_.exports, module_);
  return module_.exports;
};

test("point 1 — barre du bas : le libellé tient sur UNE ligne à toutes les tailles (avant : « Autour de / moi » sur deux lignes à 320 et 344 px)", () => {
  const { tailleLibelleOnglet, TAILLE_LIBELLE_NORMALE, TAILLE_LIBELLE_MIN } = charger("mobile/src/lib/tailleLibelleOnglet.ts");
  expect(TAILLE_LIBELLE_NORMALE).toBe(10.5);
  expect(TAILLE_LIBELLE_MIN).toBe(8);
  // valeurs mesurées dans l'aperçu : 14 tailles de téléphone, 5 onglets
  const attendu = { 320: 8.3, 344: 9, 360: 9.4, 375: 9.9, 384: 10.1, 390: 10.3, 393: 10.4, 412: 10.5, 414: 10.5, 430: 10.5 };
  for (const [largeur, taille] of Object.entries(attendu)) expect(tailleLibelleOnglet(Number(largeur), 5)).toBe(taille);
  // « Autour de moi » mesure 6,83 em en gras (71,7 px à 10,5 px) : il doit toujours tenir dans son onglet
  for (const largeur of [320, 344, 360, 375, 384, 390, 393, 412, 414, 430]) {
    const tailleLue = tailleLibelleOnglet(largeur, 5);
    expect(6.83 * tailleLue).toBeLessThanOrEqual(largeur / 5 - 3);
  }
  // jamais au-dessus de la taille normale, jamais sous le plancher ; valeurs absurdes : taille normale
  expect(tailleLibelleOnglet(1000, 5)).toBe(10.5);
  expect(tailleLibelleOnglet(200, 5)).toBe(8);
  expect(tailleLibelleOnglet(0, 5)).toBe(10.5);
  expect(tailleLibelleOnglet(360, 0)).toBe(10.5);
  // plus l'écran est large, plus la police grandit (jamais l'inverse)
  let precedent = 0;
  for (let l = 300; l <= 450; l += 5) { const t = tailleLibelleOnglet(l, 5); expect(t).toBeGreaterThanOrEqual(precedent); precedent = t; }
});

test("point 1 — les deux barres du bas (Facilité et Locaux) : une ligne, taille adaptée, pas agrandie par la police du téléphone", () => {
  for (const f of ["FaciliteBottomBar", "MarketplaceBottomBar"]) {
    const s = lire(`mobile/src/components/${f}.tsx`);
    expect(s).toContain("import { tailleLibelleOnglet } from '@/lib/tailleLibelleOnglet';");
    expect(s).toContain("useWindowDimensions");
    expect(s).toContain("numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} allowFontScaling={false}");
    expect(s).toContain("style={{ color: couleur, fontSize: tailleLibelle }}");
    expect(s).not.toContain('className="text-[10.5px] font-bold mt-0.5"');
  }
  expect(lire("mobile/src/components/FaciliteBottomBar.tsx")).toContain("tailleLibelleOnglet(largeurEcran, entreesVisibles.length)");
  expect(lire("mobile/src/components/MarketplaceBottomBar.tsx")).toContain("tailleLibelleOnglet(largeurEcran, ENTREES.length)");
});

test("point 2 — Messages : les pastilles de filtre passent à la ligne au lieu d'être coupées à droite (avant : « Support » et « Stages » perdus jusqu'à 414 px de large)", () => {
  const m = lire("mobile/src/app/(tabs)/messages.tsx");
  expect(m).toContain('<View className="flex-row flex-wrap gap-2 px-4 pb-3.5">\n          {PUCES.map((puce) => (');
  expect(m).not.toContain('<View className="flex-row gap-2 px-4 pb-3.5">');
});

test("point 3 — Candidature spontanée : les deux filtres passent à la ligne (avant : « Stations-Services » dépassait de l'écran jusqu'à 384 px de large)", () => {
  const c = lire("mobile/src/app/candidature-spontanee.tsx");
  expect(c).toContain('<View className="flex-row flex-wrap gap-2 mt-3">');
  expect(c).not.toContain('<View className="flex-row gap-2 mt-3">\n                <Pressable\n                  onPress={() => setFiltre(\'toutes\')}');
});

test("point 4 — carte « Autour de moi » : la colonne de boutons ne passe plus sur le bloc du bas (avant : 4 recouvrements à 320×568, 1 à 360×640, 1 à 375×667)", () => {
  const { miseEnPageCommandesCarte, hauteurColonne } = charger("mobile/src/lib/miseEnPageCommandesCarte.ts");
  const normale = { nombre: 5, taille: 44, ecart: 10, haut: 164 };
  // hauteurs inconnues (premier affichage) : la maquette
  expect(miseEnPageCommandesCarte({ hauteurEcran: 0, hauteurBloc: 0, margeHautNormale: 164, margeHautCompacte: 136 })).toEqual(normale);
  // grand écran : la maquette, inchangée
  expect(miseEnPageCommandesCarte({ hauteurEcran: 760, hauteurBloc: 226, margeHautNormale: 164, margeHautCompacte: 136 })).toEqual(normale);
  const tailles = [[320, 568], [344, 882], [360, 640], [360, 720], [360, 800], [375, 667], [375, 812], [384, 824], [390, 844], [393, 852], [393, 873], [412, 915], [414, 896], [430, 932]];
  for (const barreEtat of [0, 24, 48]) {
    for (const [, h] of tailles) {
      const hauteurEcran = h - 60; // moins la barre d'onglets
      const m = miseEnPageCommandesCarte({ hauteurEcran, hauteurBloc: 226, margeHautNormale: barreEtat + 140, margeHautCompacte: barreEtat + 112 });
      // les trois boutons essentiels restent toujours ; la colonne tient au-dessus du bloc (sauf écran minuscule : meilleur effort)
      expect([3, 5]).toContain(m.nombre);
      expect(m.taille).toBeGreaterThanOrEqual(36);
      if (h >= 568 && barreEtat <= 24) expect(m.haut + hauteurColonne(m.nombre, m.taille, m.ecart)).toBeLessThanOrEqual(hauteurEcran - 226 - 10);
    }
  }
  // 360×640 avec une barre d'état de 24 px : 3 boutons de 44 px (le zoom se fait à deux doigts) ; 375×667 : 5 boutons de 40 px
  expect(miseEnPageCommandesCarte({ hauteurEcran: 580, hauteurBloc: 226, margeHautNormale: 164, margeHautCompacte: 136 })).toEqual({ nombre: 3, taille: 44, ecart: 10, haut: 164 });
  expect(miseEnPageCommandesCarte({ hauteurEcran: 607, hauteurBloc: 226, margeHautNormale: 164, margeHautCompacte: 136 })).toEqual({ nombre: 5, taille: 40, ecart: 8, haut: 136 });
  // les deux cartes (Facilité et Locaux) utilisent la même règle
  for (const f of ["mobile/src/app/(tabs)/autour.tsx", "mobile/src/app/marketplace/autour.tsx"]) {
    const s = lire(f);
    expect(s).toContain("import { miseEnPageCommandesCarte } from '@/lib/miseEnPageCommandesCarte';");
    expect(s).toContain("margeHautNormale: insets.top + 140, margeHautCompacte: insets.top + 112");
    expect(s).toContain("onLayout={(e) => setHauteurEcran(e.nativeEvent.layout.height)}");
    expect(s).toContain("onLayout={(e) => setHauteurBloc(e.nativeEvent.layout.height)}");
    expect(s).toContain("top: mise.haut");
    expect(s).toContain("].slice(0, mise.nombre).map((c) => (");
    expect(s).toContain("width: mise.taille, height: mise.taille");
    expect(s).toContain("style={{ minWidth: 0 }}");
    expect(s).not.toContain("top: insets.top + 140, gap: 10");
  }
});

test("point 5 — « Nom et prénom » : le titre « Comment t'appelles-tu ? » est retiré (avant : le « ? » restait seul sur sa ligne à 360 px)", () => {
  const n = lire("mobile/src/app/(auth)/nom-prenom.tsx");
  expect(n).not.toContain("Comment t&apos;appelles-tu ?</Text>");
  expect(n).toContain('<Text className="text-[15px] mt-3 mb-5" style={{ color: \'rgba(0,0,0,0.55)\', lineHeight: 21 }}>');
  // la phrase qui explique quoi saisir et les champs restent
  expect(n).toContain("Prénom</Text>");
  expect(n).toContain("Nom</Text>");
});

test("point 6 — petits écrans : bandeau vert et illustration réduits, textes de détail retirés (avant : jusqu'à 156 px de contenu caché à 320×568)", () => {
  const { estPetitEcran, HAUTEUR_UTILE_PETIT_ECRAN } = charger("mobile/src/lib/ecranCompactLogique.ts");
  expect(HAUTEUR_UTILE_PETIT_ECRAN).toBe(690);
  // hauteur utile = hauteur de la fenêtre moins la barre d'état et la barre de navigation
  for (const h of [568, 640, 667]) expect(estPetitEcran(h)).toBe(true);
  for (const h of [720, 800, 812, 915]) expect(estPetitEcran(h)).toBe(false);
  expect(estPetitEcran(720 - 24 - 48)).toBe(true); // un 360×720 avec ses barres
  expect(estPetitEcran(0)).toBe(false); // hauteur inconnue : mise en page habituelle
  // gabarits : bandeau et logo réduits, espace avant les liens légaux réduit
  const e = lire("mobile/src/components/EcranConnexion.tsx");
  expect(e).toContain("height: insets.top + (compact ? 62 : 108)");
  expect(e).toContain("<LogoCle taille={compact ? 54 : 90} />");
  expect(e).toContain("minHeight: compact ? 8 : 20");
  const r = lire("mobile/src/components/EcranConnexionRefonte.tsx");
  expect(r).toContain("height: insets.top + (compact ? 92 : 150)");
  expect(r).toContain("<LogoCle taille={compact ? 60 : 88} />");
  expect(lire("mobile/src/components/BandeauOnboarding.tsx")).toContain("height: compact ? 130 : 250");
  // textes de détail retirés sur petit écran, titres et champs inchangés
  const detail = [
    ["mobile/src/app/onboarding/mot-de-passe.tsx", "Facultatif. Il te servira si le code de confirmation n’arrive pas"],
    ["mobile/src/app/(auth)/nom-prenom.tsx", "Ton numéro est vérifié. Indique ton prénom et ton nom pour créer ton compte."],
    ["mobile/src/app/(auth)/nom-prenom.tsx", "Facultatif — pour te souhaiter bon anniversaire."],
    ["mobile/src/app/(auth)/connexion-email.tsx", "Saisis tes identifiants pour te connecter."],
    ["mobile/src/app/(auth)/register.tsx", "Create your account to get started."],
    ["mobile/src/app/onboarding/infos-vendeur.tsx", "Ces informations apparaîtront sur votre boutique."],
    ["mobile/src/app/onboarding/profil-express.tsx", "Juste votre nom pour commencer vos achats."],
    ["mobile/src/app/onboarding/profil-express.tsx", "Découvrir et acheter des articles"],
  ];
  for (const [f, texte] of detail) {
    const s = lire(f);
    expect(s).toContain("useEcranCompact");
    const i = s.indexOf(texte);
    expect(i).toBeGreaterThan(0);
    expect(s.slice(Math.max(0, i - 260), i)).toContain("!compact ?"); // le texte est dans une condition « pas petit écran »
  }
});

test("point 7 — carte « Autour de moi » (Facilité) : boutons de filtre aux libellés courts sur petite largeur (avant : « Candidatures spontanées » coupé à droite)", () => {
  const s = lire("mobile/src/app/(tabs)/autour.tsx");
  expect(s).toContain("useWindowDimensions } from 'react-native';");
  expect(s).toContain("const libellesCourts = largeurEcran < 392;");
  expect(s).toContain("libelle: 'Toutes les offres', court: 'Offres'");
  expect(s).toContain("libelle: 'Candidatures spontanées', court: 'Spontanées'");
  expect(s).toContain("{libellesCourts ? f.court : f.libelle}");
  expect(s).not.toContain("{f.libelle}</Text>");
});

test("point 8 — page Offres : le bandeau vert ne garde que le titre « Offres d'Emploi Disponibles », sur UNE ligne à toutes les largeurs (avant : eyebrow, phrase d'explication et pastille ; titre sur deux lignes)", () => {
  const { taillePoliceTitreOffres, TAILLE_TITRE_OFFRES_NORMALE, TAILLE_TITRE_OFFRES_MIN, LARGEUR_TITRE_OFFRES_EN_EM, MARGES_HORIZONTALES_BANDEAU_OFFRES } = charger("mobile/src/lib/tailleTitreOffres.ts");
  expect(TAILLE_TITRE_OFFRES_NORMALE).toBe(19);
  expect(MARGES_HORIZONTALES_BANDEAU_OFFRES).toBe(62);
  // le titre (16 em par prudence) tient dans la largeur disponible aux 14 tailles de téléphone
  const largeurs = [320, 344, 360, 375, 384, 390, 393, 412, 414, 430];
  for (const largeur of largeurs) {
    const taille = taillePoliceTitreOffres(largeur);
    expect(taille * LARGEUR_TITRE_OFFRES_EN_EM).toBeLessThanOrEqual(largeur - MARGES_HORIZONTALES_BANDEAU_OFFRES);
    expect(taille).toBeLessThanOrEqual(TAILLE_TITRE_OFFRES_NORMALE);
    expect(taille).toBeGreaterThanOrEqual(TAILLE_TITRE_OFFRES_MIN);
  }
  expect(taillePoliceTitreOffres(320)).toBe(16.1);
  expect(taillePoliceTitreOffres(360)).toBe(18.6);
  expect(taillePoliceTitreOffres(412)).toBe(19);
  // jamais au-dessus de la taille normale, jamais sous le plancher ; valeur absurde : taille normale
  expect(taillePoliceTitreOffres(2000)).toBe(19);
  expect(taillePoliceTitreOffres(100)).toBe(14);
  expect(taillePoliceTitreOffres(0)).toBe(19);
  // plus l'écran est large, plus la police grandit (jamais l'inverse)
  let precedent = 0;
  for (let l = 280; l <= 450; l += 5) { const t = taillePoliceTitreOffres(l); expect(t).toBeGreaterThanOrEqual(precedent); precedent = t; }

  const source = lire("mobile/src/app/(tabs)/offres.tsx");
  expect(source).toContain("Offres d&apos;Emploi Disponibles");
  expect(source).not.toContain("CATALOGUE DES EMPLOIS");
  expect(source).not.toContain("Explorez toutes les opportunités");
  expect(source).not.toContain("briefcase-outline");
  expect(source).toContain("taillePoliceTitreOffres(largeurEcran)");
  expect(source).toContain("numberOfLines={1}");
  expect(source).not.toContain("maxWidth: '82%'");
});

test("point 9 — Extracteur et Candidature spontanée : le bandeau vert ne garde que le titre (avant : sur-titre, phrase d'explication, « Voir tous les détails » et ses étapes)", () => {
  const extracteur = lire("mobile/src/app/(tabs)/extracteur.tsx");
  expect(extracteur).toContain("Scanner d&apos;Annonces &amp; Candidature Directe");
  for (const retire of ["ASSISTANT CANDIDATURE IA", "Voir tous les détails", "Masquer les détails", "detailsOpen", "Importez une photo d&apos;affiche", "Extraction IA instantanée", "IconEtincelle", "IconHorloge", "IconChevronBas"]) expect(extracteur).not.toContain(retire);
  // le bouton « Aide » de l'outil reste : c'est là que le texte retiré ira
  expect(extracteur).toContain('<BoutonAideOutil outilId="extracteur_ia"');
  const spontanee = lire("mobile/src/app/candidature-spontanee.tsx");
  expect(spontanee).toContain("Répertoire Officiel des Entreprises");
  for (const retire of ["CANDIDATURES SPONTANÉES", "Envoyez votre profil directement", "Retrouvez la liste complète des canaux"]) expect(spontanee).not.toContain(retire);
  // l'encadré bleu « emplois de journalier » et son bouton (sans écran derrière lui) sont retirés aussi
  for (const retire of ["Vous recherchez plutôt", "Voir les dépôts physiques", "Découvrez notre répertoire", "BIENTOT", "Alert"]) expect(spontanee).not.toContain(retire);
  // le reste de l'écran est intact : filtres, recherche, cartes d'entreprises
  expect(spontanee).toContain("'Toutes les entreprises'");
  expect(spontanee).toContain("'Stations-Services'");
  expect(spontanee).toContain("Rechercher une entreprise ou un domaine");
});

test("point 10 — carte « Autour de moi » (Facilité) : le bloc du bas est réduit d'environ un quart (avant : 212 px de haut, 158 px mesurés après), zones tactiles gardées à 44 px", () => {
  const { BLOC_CARTE } = charger("mobile/src/lib/dimensionsBlocCarte.ts");
  // 212 px avant le 14/11 ; depuis le 13/12, la barre fait la hauteur du cercle (« l'épaisseur doit être égale à celle du cercle ») : 27 + 36 + 46 + écarts
  const barre = BLOC_CARTE.pastille.diametreActif + 2 * BLOC_CARTE.panneau.paddingVertical;
  expect(barre - BLOC_CARTE.pastille.diametreActif).toBeLessThanOrEqual(6);
  expect(BLOC_CARTE.panneau.hauteurMin).toBe(barre);
  expect(BLOC_CARTE.offre.cote).toBeLessThanOrEqual(BLOC_CARTE.pastille.diametreActif);
  expect(27 + 36 + barre + 2 * BLOC_CARTE.ecartEntreBlocs + BLOC_CARTE.margeBas).toBeLessThanOrEqual(130);
  expect(BLOC_CARTE.fleche.haut * 2 + BLOC_CARTE.fleche.taille).toBe(barre);
  expect(BLOC_CARTE.pastille.diametre + 2 * BLOC_CARTE.element.zoneTactile + BLOC_CARTE.pastille.diametreActif - BLOC_CARTE.pastille.diametre).toBeGreaterThanOrEqual(44);
  // la bascule et les flèches restent faciles à toucher grâce à la zone tactile élargie
  expect(BLOC_CARTE.bascule.hauteur + 2 * BLOC_CARTE.bascule.zoneTactile).toBeGreaterThanOrEqual(44);
  expect(BLOC_CARTE.fleche.taille + 2 * BLOC_CARTE.fleche.zoneTactile).toBeGreaterThanOrEqual(44);
  // les textes restent lisibles
  expect(BLOC_CARTE.bandeau.texte).toBeGreaterThanOrEqual(11);
  expect(BLOC_CARTE.bascule.texte).toBeGreaterThanOrEqual(12);
  expect(BLOC_CARTE.pastille.ville).toBeGreaterThanOrEqual(10);
  expect(BLOC_CARTE.pastille.texte).toBeGreaterThanOrEqual(9);
  const s = lire("mobile/src/app/(tabs)/autour.tsx");
  expect(s).toContain("import { BLOC_CARTE, largeurElementCarte } from '@/lib/dimensionsBlocCarte';");
  for (const brut of ["minHeight: 100", "height: 38, paddingHorizontal: 22", "width: 124", "width: 66", "width: actif ? 52 : 46", "paddingBottom: 12, gap: 10"]) expect(s).not.toContain(brut);
  for (const lu of ["BLOC_CARTE.margeBas", "BLOC_CARTE.bascule.hauteur", "BLOC_CARTE.panneau.hauteurMin", "BLOC_CARTE.pastille.diametreActif", "BLOC_CARTE.offre.cote", "largeurElementCarte(", "BLOC_CARTE.fleche.taille"]) expect(s).toContain(lu);
  // la colonne de boutons lit la hauteur mesurée du bloc : elle profite seule de la place libérée
  expect(s).toContain("onLayout={(e) => setHauteurBloc(e.nativeEvent.layout.height)}");
  // la carte de Locaux a le même bloc réduit (demande du 13/12/2026 : « la taille ici est énorme »)
  const l = lire("mobile/src/app/marketplace/autour.tsx");
  for (const brut of ["minHeight: 100", "height: 38, paddingHorizontal: 22", "width: 66", "width: actif ? 52 : 46", "paddingBottom: 12, gap: 10"]) expect(l).not.toContain(brut);
  for (const lu of ["BLOC_CARTE.margeBas", "BLOC_CARTE.bascule.hauteur", "BLOC_CARTE.panneau.hauteurMin", "BLOC_CARTE.pastille.diametreActif", "BLOC_CARTE.offre.cote", "largeurElementCarte(", "BLOC_CARTE.fleche.taille"]) expect(l).toContain(lu);
  // nom et lieu À CÔTÉ du cercle, sur les deux cartes : plus de texte centré dessous
  for (const ecran of [s, l]) { expect(ecran).not.toContain('text-white text-center" style={{ fontSize: BLOC_CARTE.pastille.ville'); expect(ecran).toContain('className="flex-row items-center" style={{ width: element.largeur'); }
});

test("point 10 bis — barre du bas des cartes : sur tous les téléphones, les éléments tiennent ENTIERS entre les deux flèches", () => {
  const { BLOC_CARTE, largeurElementCarte } = charger("mobile/src/lib/dimensionsBlocCarte.ts");
  for (const ecran of [320, 344, 360, 375, 390, 393, 402, 412, 414, 428, 430, 440]) {
    const { largeur, visibles } = largeurElementCarte(ecran);
    const place = ecran - 2 * BLOC_CARTE.panneau.marge - 2 * (BLOC_CARTE.fleche.taille + 10) - 2 * BLOC_CARTE.element.marge;
    expect(visibles * largeur + (visibles - 1) * BLOC_CARTE.element.ecart).toBeLessThanOrEqual(place);
    expect(visibles).toBe(ecran < 344 ? 1 : 2);
    expect(largeur).toBeGreaterThanOrEqual(BLOC_CARTE.element.largeurMin);
  }
});

test("point 11 — Menu (Facilité et Locaux) : « Réglages » et « Mise à jour » côte à côte à toutes les largeurs (avant : à 320 px la 2e tuile passait à la ligne, 48 % + 48 % + 12 px > 288 px)", () => {
  // calcul de l'ancienne règle : deux tuiles de 48 % et un écart de 12 px dépassent la largeur utile sous 300 px
  const largeurUtile = (largeurEcran) => largeurEcran - 2 * 16;
  const ancienTient = (l) => 2 * 0.48 * l + 12 <= l;
  expect(ancienTient(largeurUtile(320))).toBe(false);
  expect(ancienTient(largeurUtile(360))).toBe(true);
  // nouvelle règle : 50 % chacune, 6 px de marge de chaque côté, la rangée recule de 6 px : tient toujours
  const s = lire("mobile/src/app/menu.tsx");
  expect(s).toContain("style={{ margin: -6 }}");
  expect(s).toContain("style={{ width: '50%', padding: 6 }}");
  expect(s).not.toContain("width: '48%'");
  expect(s).not.toContain("style={{ gap: 12 }}>\n      {liste.map");
});

test("point 13 — Candidature spontanée : écran mis en ordre, filtres côte à côte sur une ligne, écritures réduites (avant : filtres l'un sous l'autre à 320 px, titre 20 px, cartes de 110 px)", () => {
  const s = lire("mobile/src/app/candidature-spontanee.tsx");
  // filtres : libellés courts sous 412 px de large pour tenir sur une ligne, libellés complets au-dessus
  expect(s).toContain("const libellesCourts = largeurEcran < 412;");
  expect(s).toContain("{libellesCourts ? 'Toutes' : 'Toutes les entreprises'} ({SPONTANEOUS_COMPANIES.length})");
  expect(s).toContain("⛽ {libellesCourts ? 'Stations' : 'Stations-Services'} ({STATIONS.length})");
  // largeur des deux filtres (≈ 6,2 px par caractère à 11,5 px, 24 px de marges, 8 px d'écart) : une ligne dès 320 px avec les libellés courts, et dès 412 px avec les complets
  const largeurChip = (libelle) => libelle.length * 6.2 + 24;
  const tientSurUneLigne = (largeurEcran, a, b) => largeurChip(a) + largeurChip(b) + 8 <= largeurEcran - 24;
  expect(tientSurUneLigne(320, "Toutes (178)", "⛽ Stations (10)")).toBe(true);
  expect(tientSurUneLigne(411, "Toutes (178)", "⛽ Stations (10)")).toBe(true);
  expect(tientSurUneLigne(412, "Toutes les entreprises (178)", "⛽ Stations-Services (10)")).toBe(true);
  // la ligne reste en « flex-wrap » : jamais coupée si le téléphone agrandit le texte
  expect(s).toContain('<View className="flex-row flex-wrap gap-2 mt-3">');
  // écritures réduites
  for (const [avant, apres] of [["text-[20px] font-extrabold leading-6", "text-[17px] font-extrabold leading-[22px]"], ["text-[15px] font-extrabold text-[#1A1A1A]", "text-[13.5px] font-extrabold text-[#1A1A1A]"], ["h-[110px]", "h-[90px]"], ["flex-1 text-[13px]", "flex-1 text-[12px]"]]) {
    expect(s).not.toContain(avant);
    expect(s).toContain(apres);
  }
  expect(s).not.toContain("text-[12.5px] font-bold");
  expect(s).toContain("text-[11.5px] font-bold");
  // placeholder raccourci sur très petite largeur (avant : « …un domain » coupé à 320 px)
  expect(s).toContain("largeurEcran < 360 ? 'Rechercher une entreprise' : 'Rechercher une entreprise ou un domaine'");
});
