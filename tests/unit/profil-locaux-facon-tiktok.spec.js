const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");
const ts = require("typescript");

/**
 * Profil des utilisateurs de Locaux — 15/11/2026 : même mise en page que les profils TikTok (capture comme modèle, pour la disposition seulement) : grande couverture fondue, photo ronde à contour
 * blanc à cheval à droite, nom en gros, chiffres côte à côte, retour / notifications / partager en ronds sombres sur la couverture ; couverture par
 * défaut (dégradé aux couleurs de Locaux) ; images recadrées (3:1 et carré) et réduites à l'envoi (1 200 px et 400 px) ; une seule couverture et une seule photo par compte, remplacées.
 *
 * Chiffres (précisé le 15/11/2026) : une BOUTIQUE n'affiche que son nombre d'articles, un VISITEUR aucun chiffre (il n'existe de toute façon aucune table d'abonnés / de suivis / de « j'aime »
 * reçus). Partage : un visiteur partage le lien de l'application, un vendeur sa boutique. @identifiant et badge « vérifié » : retirés le 15/11/2026 (jamais affichés, ni pour un vendeur ni pour un visiteur). Les images d'un VISITEUR exigent la
 * migration 20261115100000 (non appliquée) : sans elle, la ligne du profil n'a pas les colonnes et l'écran ne propose pas de changer l'image.
 */
const racine = path.join(__dirname, "../..");
const lire = (p) => fs.readFileSync(path.join(racine, p), "utf8").replace(/\r\n/g, "\n");

function logique() {
  const src = lire("mobile/src/lib/profilLocauxLogique.ts");
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const m = { exports: {} };
  new Function("module", "exports", js)(m, m.exports);
  return m.exports;
}

test("réglages des images : couverture 3:1 de 1 200 px, photo carrée de 400 px, jamais d'agrandissement", () => {
  const l = logique();
  expect(l.reglagesImage("couverture")).toEqual({ aspect: [3, 1], largeur: 1200 });
  expect(l.reglagesImage("photo")).toEqual({ aspect: [1, 1], largeur: 400 });
  expect(l.dimensionsReduites(3000, 1000, 1200)).toEqual({ width: 1200, height: 400 });
  expect(l.dimensionsReduites(1600, 1600, 400)).toEqual({ width: 400, height: 400 });
  // déjà plus petite : gardée telle quelle
  expect(l.dimensionsReduites(300, 100, 1200)).toEqual({ width: 300, height: 100 });
});

test("chiffres à la façon TikTok ; plus d'@identifiant", () => {
  const l = logique();
  expect(l.formaterChiffre(0)).toBe("0");
  expect(l.formaterChiffre(365)).toBe("365");
  expect(l.formaterChiffre(1000)).toBe("1 K");
  expect(l.formaterChiffre(1234)).toBe("1,2 K");
  expect(l.formaterChiffre(259300)).toBe("259,3 K");
  expect(l.formaterChiffre(1500000)).toBe("1,5 M");
  expect(l.formaterChiffre(-4)).toBe("0");
  // l'@identifiant n'existe plus : ni fonction, ni ligne dans l'en-tête, ni propriété
  expect(l.identifiantAffiche).toBeUndefined();
  const e = lire("mobile/src/components/EnteteProfilLocaux.tsx");
  expect(e).not.toContain("{identifiant}");
  expect(e).not.toContain("identifiant?:");
  const m = lire("mobile/src/app/marketplace/mon-profil.tsx");
  expect(m).not.toContain("identifiantAffiche");
  expect(m).not.toContain("profile?.slug");
});

test("chiffres du profil : une boutique n'affiche que son nombre d'articles, un visiteur aucun chiffre", () => {
  const l = logique();
  expect(l.chiffresBoutique(24)).toEqual([{ valeur: 24, libelle: "Articles" }]);
  expect(l.chiffresBoutique(0)).toEqual([{ valeur: 0, libelle: "Articles" }]);
  // valeur illisible : rien
  expect(l.chiffresBoutique(null)).toEqual([]);
  // plus de chiffres « Favoris », « Commandes » ni « Ventes » nulle part
  expect(l.chiffresVisiteur).toBeUndefined();
  const p = lire("mobile/src/lib/profilLocaux.ts");
  expect(p).not.toContain("chargerChiffresVisiteur");
  expect(p).not.toContain("marketplace_favoris");
  expect(p).not.toContain("marketplace_commandes");
  const m = lire("mobile/src/app/marketplace/mon-profil.tsx");
  expect(m).toContain("setChiffres(ma ? await chargerChiffresBoutique([ma.id]).catch(() => []) : []);");
  expect(m).not.toContain("chargerChiffresVisiteur");
});

test("partage : un visiteur partage le lien de l'application, un vendeur sa boutique", () => {
  const l = logique();
  const site = "https://ffacilite.com";
  const id = "0b9b0112-4f1a-4c3e-9d2a-7a1b2c3d4e5f";
  // lien de l'application : Google Play sur Android (le même que dans public/app-version.json) ; ailleurs, le site (pas encore d'App Store)
  const versions = JSON.parse(lire("public/app-version.json"));
  expect(l.LIEN_PLAY_STORE).toBe(versions.android.url);
  expect(l.lienApplication("android", site)).toBe("https://play.google.com/store/apps/details?id=com.ffacilite.app");
  expect(l.lienApplication("ios", site)).toBe(site);
  expect(l.lienApplication("web", site)).toBe(site);
  // lien de boutique
  expect(l.lienBoutique(id, site)).toBe(`${site}/marketplace?boutique_publique=${id}`);
  // visiteur : le lien de l'application, pas de boutique
  const visiteur = l.messagePartage(null, "android", site);
  expect(visiteur).toContain("https://play.google.com/store/apps/details?id=com.ffacilite.app");
  expect(visiteur).not.toContain("boutique_publique");
  // vendeur : le nom et le lien de SA boutique, puis l'application
  const vendeur = l.messagePartage({ id, nom: "Boutique Ndiaye" }, "android", site);
  expect(vendeur).toContain("Boutique Ndiaye");
  expect(vendeur).toContain(`${site}/marketplace?boutique_publique=${id}`);
  expect(vendeur).toContain("https://play.google.com/store/apps/details?id=com.ffacilite.app");
  expect(vendeur.indexOf("boutique_publique")).toBeLessThan(vendeur.indexOf("play.google.com"));
  // l'écran utilise ce texte
  const m = lire("mobile/src/app/marketplace/mon-profil.tsx");
  expect(m).toContain("messagePartage(boutique ? { id: boutique.id, nom: boutique.nom } : null, plateforme, SITE_URL)");
  expect(m).toContain("Platform.OS === 'android' ? 'android' : Platform.OS === 'ios' ? 'ios' : 'web'");
});

test("une seule couverture et une seule photo par visiteur : même nom de fichier, remplacé à chaque changement", () => {
  const l = logique();
  expect(l.cheminImageVisiteur("abc", "couverture")).toBe("abc/locaux-cover.jpg");
  expect(l.cheminImageVisiteur("abc", "photo")).toBe("abc/locaux-avatar.jpg");
  // les colonnes viennent de la migration : sans elles on ne propose pas de changer l'image d'un visiteur
  expect(l.visiteurPeutChoisirImages({ id: "x" })).toBe(false);
  expect(l.visiteurPeutChoisirImages(null)).toBe(false);
  expect(l.visiteurPeutChoisirImages({ id: "x", locaux_cover_url: null, locaux_avatar_url: null })).toBe(true);
});

test("la migration n'écrit que par une fonction qui vérifie le dossier de l'appelant (aucune écriture directe)", () => {
  const m = lire("supabase/migrations/20261115100000_profil_locaux_images.sql");
  expect(m).toContain("ADD COLUMN IF NOT EXISTS locaux_cover_url TEXT");
  expect(m).toContain("ADD COLUMN IF NOT EXISTS locaux_avatar_url TEXT");
  expect(m).toContain("char_length(locaux_cover_url) <= 300");
  expect(m).toContain("CREATE OR REPLACE FUNCTION public.definir_image_profil_locaux(p_type TEXT, p_chemin TEXT)");
  expect(m).toContain("SECURITY DEFINER");
  expect(m).toContain("SET search_path = ''");
  expect(m).toContain("v_moi UUID := auth.uid();");
  expect(m).toContain("p_chemin <> v_moi::text || '/locaux-' || p_type || '.jpg'");
  expect(m).toContain("REVOKE ALL ON FUNCTION public.definir_image_profil_locaux(TEXT, TEXT) FROM PUBLIC, anon;");
  expect(m).toContain("GRANT EXECUTE ON FUNCTION public.definir_image_profil_locaux(TEXT, TEXT) TO authenticated;");
  // aucune policy ni GRANT UPDATE sur la table
  expect(m).not.toMatch(/GRANT\s+UPDATE/i);
  expect(m).not.toMatch(/CREATE\s+POLICY/i);
  // le côté application appelle cette fonction et le même chemin que la règle SQL
  const p = lire("mobile/src/lib/profilLocaux.ts");
  expect(p).toContain("supabase.rpc('definir_image_profil_locaux'");
  expect(p).toContain("upsert: true");
  expect(p).toContain("const BUCKET_VISITEUR: Record<TypeImageProfil, string> = { couverture: 'covers', photo: 'avatars' };");
});

test("images : recadrage avant l'enregistrement, galerie ou appareil photo, réduction à l'envoi", () => {
  const p = lire("mobile/src/lib/profilLocaux.ts");
  expect(p).toContain("allowsEditing: true, aspect");
  expect(p).toContain("launchCameraAsync");
  expect(p).toContain("requestCameraPermissionsAsync");
  expect(p).toContain("launchImageLibraryAsync");
  expect(p).toContain("manipulateAsync(image.uri, [{ resize: taille }]");
  const v = lire("mobile/src/lib/vendeur.ts");
  // boutique : mêmes réductions, ancienne image supprimée
  expect(v).toContain("largeurMax: number = LARGEUR_MAX");
  expect(v).toContain("export async function supprimerPhotoBoutique(");
  const mb = lire("mobile/src/app/marketplace/vendre/ma-boutique.tsx");
  // Ma boutique : même feuille « galerie / appareil photo / retirer », mêmes réductions (3:1 et 1 200 px, carré et 400 px), ancienne image supprimée
  expect(mb).toContain("const image = await choisirImageProfil(type, source);");
  expect(mb).toContain("envoyerPhotoArticle(image.uri, { width: image.width, height: image.height }, userId, reglagesImage(type).largeur)");
  expect(mb).toContain("await supprimerPhotoBoutique(boutique.cover_photo);");
  expect(mb).toContain("await supprimerPhotoBoutique(boutique.logo_photo);");
  const ob = lire("mobile/src/app/marketplace/vendre/modifier-boutique.tsx");
  expect(ob).toContain("type === 'logo' ? FORMAT_PHOTO : FORMAT_COUVERTURE, type === 'logo' ? LARGEUR_PHOTO : LARGEUR_COUVERTURE");
  expect(ob).toContain("await supprimerPhotoBoutique(boutique.logo_photo);");
  expect(ob).toContain("await supprimerPhotoBoutique(boutique.cover_photo);");
  expect(ob).not.toContain("[16, 7]");
  expect(mb).not.toContain("[16, 7]");
});

test("en-tête du profil Locaux : couverture par défaut, ronds sombres, photo à contour blanc, nom + chiffres (ni badge vérifié ni @identifiant)", () => {
  const c = lire("mobile/src/components/EnteteCouverture.tsx");
  expect(c).toContain("if (!uri && !degradeParDefaut) return <>{children}</>;"); // sans couverture et sans défaut : comme avant (Profil Facilité, page d'une boutique)
  expect(c).toContain("const hauteur = m.hauteur + margeHaut;");
  expect(c).toContain("top: margeHaut + 12");
  expect(c).toContain("top: hauteur - m.chevauchement - 46");
  const e = lire("mobile/src/components/EnteteProfilLocaux.tsx");
  expect(e).toContain("const COULEURS_PAR_DEFAUT: [string, string, ...string[]] = ['#0d3b34', '#0f766e', '#34d399'];");
  expect(e).toContain("backgroundColor: 'rgba(0,0,0,0.45)'"); // ronds sombres
  expect(e).toContain('icone="chevron-back" libelle="Retour"');
  expect(e).toContain('icone="notifications-outline" libelle="Notifications"');
  expect(e).toContain('icone="arrow-redo-outline" libelle="Partager"');
  expect(e).toContain("borderWidth: 3, borderColor: '#fff'"); // contour blanc de la photo
  // plus de badge « vérifié » (retiré le 15/11/2026) : ni propriété, ni icône, ni lecture de la colonne
  expect(e).not.toContain("verifie");
  expect(e).not.toContain("checkmark-circle");
  expect(e).toContain("text-[26px] font-black"); // nom en gros
  expect(e).toContain("formaterChiffre(c.valeur)");
  expect(e).toContain("<AvatarProfil valeur={null} nom={nom}"); // sans photo : l'avatar actuel (initiale du nom)
  // même disposition que le Profil Facilité : photo ronde à droite, tailles prises des dimensions de l'écran
  expect(e).toContain("useMetriquesCouverture");
});

test("écran « Mon profil » de Locaux : jamais la photo ni la couverture de Facilité ; images de la boutique ou du visiteur ; feuille galerie / appareil photo / retirer", () => {
  const m = lire("mobile/src/app/marketplace/mon-profil.tsx");
  expect(m).toContain("<EnteteProfilLocaux");
  expect(m).toContain("margeHaut={insets.top}");
  expect(m).not.toContain("verifie");
  expect(lire("mobile/src/lib/vendeur.ts")).not.toContain("verifie?: boolean | null");
  expect(m).toContain("const couvertureUri = boutique ? urlPhoto(boutique.cover_photo) : couvertureVisiteur;");
  expect(m).toContain("const photoUri = boutique ? urlPhoto(boutique.logo_photo) : photoVisiteur;");
  expect(m).toContain("profile?.locaux_cover_url");
  expect(m).toContain("profile?.locaux_avatar_url");
  expect(m).not.toContain("profile?.cover_url");
  expect(m).not.toContain("profile?.avatar_url");
  expect(m).toContain("const peutChoisir = estActif || visiteurPeutChoisirImages(profile);");
  expect(m).toContain("<FeuilleImageProfil");
  expect(m).toContain("<PanneauNotifications");
  expect(m).toContain("Share.share(");
  // page « Devenir actif » (visiteur) : seulement le retour, ni notifications, ni partage, ni nombre d'articles ; un vendeur garde les trois (demande du 15/11/2026)
  expect(m).toContain("chiffres={estActif ? chiffres : []}");
  expect(m).toContain("onNotifications={estActif ? () => setNotifsOuvertes(true) : undefined}");
  expect(m).toContain("notificationsNonLues={estActif ? compteurs.notifications : undefined}");
  expect(m).toContain("onPartager={estActif ? partager : undefined}");
  expect(m).toContain("onRetour={retour}");
  // les lignes du bas ne changent pas
  expect(m).toContain("Foire aux questions");
  expect(m).toContain("Devenez actif pour publier vos articles");
  // la carte du bas ne garde que l'icône et le titre (demande du 15/11/2026) : ni texte d'explication, ni second bouton « Devenir actif »
  expect(m).not.toContain("BoutonAction");
  expect(m).not.toContain("Vous naviguez pour");
  expect(m).not.toContain("Créer ma boutique");
  const f = lire("mobile/src/components/FeuilleImageProfil.tsx");
  expect(f).toContain("Choisir dans la galerie");
  expect(f).toContain("Prendre une photo");
  expect(f).toContain("Retirer l’image");
});

test("le bouton « Profil » d'un VENDEUR ouvre « Ma boutique » directement (UNE page, pas de deux temps), qui porte le profil façon TikTok", () => {
  const p = lire("mobile/src/app/marketplace/profil.tsx");
  expect(p).toContain('if (!chargement && userId && estVendeur) return <Redirect href="/marketplace/vendre/ma-boutique?profil=1" />;');
  expect(p).not.toContain('href="/marketplace/mon-profil" />');
  const mb = lire("mobile/src/app/marketplace/vendre/ma-boutique.tsx");
  // l'en-tête façon TikTok est DANS Ma boutique
  expect(mb).toContain("<EnteteProfilLocaux");
  expect(mb).toContain("margeHaut={insets.top}");
  expect(mb).toContain("nom={boutique.nom}");
  expect(mb).toContain("chiffres={chiffres}");
  expect(mb).toContain("setChiffres(await chargerChiffresBoutique([active.id]).catch(() => []));");
  expect(mb).toContain("onPartager={partager}");
  expect(mb).toContain("messagePartage({ id: boutique.id, nom: boutique.nom }, plateforme, SITE_URL)");
  expect(mb).toContain("<FeuilleImageProfil");
  expect(mb).toContain("<PanneauNotifications");
  expect(mb).toContain("router.push('/marketplace/modifier-infos?boutique=1' as Href)"); // « Modifier infos » reste
  expect(mb).toContain('titre="Page de facturation"'); // le reste de la page ne change pas
  // l'ancien bandeau de couverture repliable et la ligne photo / nom ont disparu
  expect(mb).not.toContain("couvertureOuverte");
  expect(mb).not.toContain("Bandeau de la boutique");
  expect(mb).not.toContain("changerLogo");
  // la barre « Locaux » du haut ne reste que pendant le chargement et sans boutique
  expect((mb.match(/<MarketplaceHeader \/>/g) || []).length).toBe(2);
  // la barre du bas allume Profil quand Ma boutique est ouverte depuis Profil
  const b = lire("mobile/src/components/MarketplaceBottomBar.tsx");
  expect(b).toContain("if (depuisProfil && chemin.startsWith('/marketplace/vendre')) return 'profil';");
});
