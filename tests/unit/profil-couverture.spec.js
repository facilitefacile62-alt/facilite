const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");
const ts = require("typescript");

/**
 * Profil — photo de couverture (14/11/2026, modèle de réseau social fourni par l'utilisateur) : couverture pleine largeur qui s'estompe vers le fond de la page,
 * nom en gros en bas à gauche, photo de profil en rond à droite, bouton « appareil photo » pour choisir / changer / retirer la couverture.
 * Même stockage que le site : bucket privé `covers`, fichier `{user_id}/cover.jpg`, `profiles.cover_url` (lecture signée déjà faite dans AuthContext).
 */
const racine = path.join(__dirname, "../..");
const lire = (p) => fs.readFileSync(path.join(racine, p), "utf8").replace(/\r\n/g, "\n");

function chargerPhotoProfil(client) {
  const code = ts.transpileModule(fs.readFileSync(path.join(racine, "mobile/src/lib/photoProfil.ts"), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const module_ = { exports: {} };
  const faux = { "expo-image-manipulator": {}, "expo-image-picker": {}, "@/lib/galerie": { permissionGalerie: async () => ({ granted: true }) }, "@/lib/supabase": { supabase: client } };
  new Function("exports", "module", "require", code)(module_.exports, module_, (nom) => { if (nom in faux) return faux[nom]; throw new Error("import inattendu : " + nom); });
  return module_.exports;
}

function clientSimule({ erreurProfil = null, erreurSuppression = false } = {}) {
  const journal = [];
  return {
    journal,
    from: (table) => ({ update: (valeurs) => ({ eq: async (col, val) => { journal.push(['update', table, valeurs, col, val]); return { error: erreurProfil }; } }) }),
    storage: { from: (bucket) => ({ remove: (chemins) => { journal.push(['remove', bucket, chemins]); return erreurSuppression ? Promise.reject(new Error('réseau')) : Promise.resolve({ error: null }); } }) },
  };
}

test("retirerPhotoCouverture : cover_url repasse à null PUIS le fichier {user_id}/cover.jpg est supprimé du bucket privé covers", async () => {
  const c = clientSimule();
  await chargerPhotoProfil(c).retirerPhotoCouverture("u1");
  expect(c.journal[0].slice(0, 2)).toEqual(["update", "profiles"]);
  expect(c.journal[0][2].cover_url).toBeNull();
  expect(c.journal[0].slice(3)).toEqual(["id", "u1"]);
  expect(c.journal[1]).toEqual(["remove", "covers", ["u1/cover.jpg"]]);
});

test("retirerPhotoCouverture : une erreur de la base est signalée (rien n'est supprimé) ; un échec de suppression du fichier ne bloque pas", async () => {
  const c = clientSimule({ erreurProfil: { message: "refusé" } });
  await expect(chargerPhotoProfil(c).retirerPhotoCouverture("u1")).rejects.toThrow("Retrait de la couverture impossible : refusé");
  expect(c.journal.filter((l) => l[0] === "remove")).toEqual([]);
  const c2 = clientSimule({ erreurSuppression: true });
  await expect(chargerPhotoProfil(c2).retirerPhotoCouverture("u1")).resolves.toBeUndefined();
});

test("Profil : l'en-tête est la couverture pleine largeur (EnteteProfil), avec les actions branchées et un format réduit sur petit écran", () => {
  const p = lire("mobile/src/app/(tabs)/profil.tsx");
  expect(p).toContain("<EnteteProfil");
  expect(p).toContain("couverture={profile?.cover_url}");
  for (const lu of ["onCouverture={ouvrirChoixCouverture}", "onPhoto={changerPhoto}", "onModifier={() => router.push('/mon-profil/a-propos')}", "compact={compact}", "const compact = useEcranCompact();"]) expect(p).toContain(lu);
  // sans couverture : un toucher ouvre directement la galerie ; avec : choix « autre photo » / « retirer »
  expect(p).toContain("executerCouverture(changerPhotoCouverture);");
  expect(p).toContain("{ text: 'Retirer la couverture', style: 'destructive', onPress: () => executerCouverture(retirerPhotoCouverture) },");
  // l'ancienne rangée « photo + nom + Modifier infos » n'existe plus (le contenu est dans l'en-tête)
  expect(p).not.toContain("w-[72px] h-[72px] rounded-full bg-[#E8E4DA]");
});

test("EnteteProfil : couverture pleine largeur, fondu vers le fond de la page, nom en gros en bas à gauche, rond de profil en bas à droite, bouton appareil photo", () => {
  const e = lire("mobile/src/components/EnteteProfil.tsx");
  expect(e).toContain("const hauteur = compact ? 184 : 244;");
  expect(e).toContain("style={StyleSheet.absoluteFill} contentFit=\"cover\"");
  expect(e).toContain("colors={['rgba(242,240,234,0)', 'rgba(242,240,234,0.05)', 'rgba(242,240,234,0.78)', FOND]}");
  expect(e).toContain("const FOND = '#F2F0EA';");
  expect(e).toContain("fontSize: compact ? 21 : 25");
  expect(e).toContain("accessibilityLabel={couverture ? 'Photo de couverture : changer ou retirer' : 'Ajouter une photo de couverture'}");
  expect(e).toContain("accessibilityLabel=\"Photo de profil\"");
  // sans couverture : dégradé vert doux à la place, jamais de bloc vide
  expect(e).toContain("colors={['#BFE3D3', '#DCEFE6']}");
});
