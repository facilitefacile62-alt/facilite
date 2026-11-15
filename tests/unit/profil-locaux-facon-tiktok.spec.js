const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");
const ts = require("typescript");

/**
 * Profil des utilisateurs de Locaux — 15/11/2026 : même mise en page que les profils TikTok (capture comme modèle, pour la disposition seulement) : grande couverture fondue, photo ronde à contour
 * blanc à cheval à droite, nom en gros avec badge « vérifié », @identifiant en gris, chiffres côte à côte, retour / notifications / partager en ronds sombres sur la couverture ; couverture par
 * défaut (dégradé aux couleurs de Locaux) ; images recadrées (3:1 et carré) et réduites à l'envoi (1 200 px et 400 px) ; une seule couverture et une seule photo par compte, remplacées.
 *
 * Limites constatées dans la base (14/11/2026) : aucune table d'abonnés / de suivis / de « j'aime » reçus (donc le profil d'un visiteur montre ses Favoris et ses Commandes, celui d'une boutique
 * ses Articles et ses Ventes) ; aucun compte n'a d'identifiant (profiles.slug vide sur 717) : la ligne @identifiant n'apparaît que quand le compte en a un. Les images d'un VISITEUR exigent la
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

test("chiffres à la façon TikTok et @identifiant", () => {
  const l = logique();
  expect(l.formaterChiffre(0)).toBe("0");
  expect(l.formaterChiffre(365)).toBe("365");
  expect(l.formaterChiffre(1000)).toBe("1 K");
  expect(l.formaterChiffre(1234)).toBe("1,2 K");
  expect(l.formaterChiffre(259300)).toBe("259,3 K");
  expect(l.formaterChiffre(1500000)).toBe("1,5 M");
  expect(l.formaterChiffre(-4)).toBe("0");
  expect(l.identifiantAffiche("moussa_kane")).toBe("@moussa_kane");
  expect(l.identifiantAffiche("@moussa_kane")).toBe("@moussa_kane");
  expect(l.identifiantAffiche("   ")).toBeNull();
  expect(l.identifiantAffiche(null)).toBeNull();
});

test("chiffres du profil : favoris et commandes (visiteur), articles et ventes (boutique) ; une valeur illisible n'est pas affichée", () => {
  const l = logique();
  expect(l.chiffresVisiteur(12, 3)).toEqual([{ valeur: 12, libelle: "Favoris" }, { valeur: 3, libelle: "Commandes" }]);
  expect(l.chiffresVisiteur(null, 3)).toEqual([{ valeur: 3, libelle: "Commandes" }]);
  expect(l.chiffresBoutique(24, 1250)).toEqual([{ valeur: 24, libelle: "Articles" }, { valeur: 1250, libelle: "Ventes" }]);
  expect(l.chiffresBoutique(null, null)).toEqual([]);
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
  expect(mb).toContain("choisirEtEnvoyerPhotoBoutique(userId, FORMAT_COUVERTURE, LARGEUR_COUVERTURE)");
  expect(mb).toContain("await supprimerPhotoBoutique(boutique.cover_photo);");
  const ob = lire("mobile/src/app/marketplace/vendre/modifier-boutique.tsx");
  expect(ob).toContain("type === 'logo' ? FORMAT_PHOTO : FORMAT_COUVERTURE, type === 'logo' ? LARGEUR_PHOTO : LARGEUR_COUVERTURE");
  expect(ob).toContain("await supprimerPhotoBoutique(boutique.logo_photo);");
  expect(ob).toContain("await supprimerPhotoBoutique(boutique.cover_photo);");
  expect(ob).not.toContain("[16, 7]");
  expect(mb).not.toContain("[16, 7]");
});

test("en-tête du profil Locaux : couverture par défaut, ronds sombres, photo à contour blanc, nom + badge vérifié + @identifiant + chiffres", () => {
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
  expect(e).toContain('{verifie ? <Ionicons name="checkmark-circle"');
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
  expect(m).toContain("verifie={Boolean(boutique?.verifie)}");
  expect(m).toContain("identifiant={identifiantAffiche(profile?.slug)}");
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
