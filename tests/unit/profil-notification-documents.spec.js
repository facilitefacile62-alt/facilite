const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");
const ts = require("typescript");

/**
 * Profil — 14/11/2026 : quand un administrateur dépose un document (CV, lettre…) dans l'espace d'une personne (RPC livrer_document → table document_deliveries →
 * notification « document_delivery » vers /candidat/securite), la pastille de l'onglet Profil s'allume ; elle retombe quand la personne ouvre Profil > Documents.
 * Les fonctions sont exécutées ici contre une base SIMULÉE (aucune requête réelle).
 */
const racine = path.join(__dirname, "../..");
const lire = (p) => fs.readFileSync(path.join(racine, p), "utf8").replace(/\r\n/g, "\n");

// Base simulée : enregistre chaque appel ; la réponse finale est celle fixée par le test.
function baseSimulee(reponse) {
  const appels = [];
  const constructeur = (table) => {
    const etapes = [{ table }];
    const b = {
      select: (...a) => (etapes.push({ select: a }), b),
      eq: (...a) => (etapes.push({ eq: a }), b),
      like: (...a) => (etapes.push({ like: a }), b),
      then: (ok, ko) => { appels.push(etapes); return Promise.resolve(reponse(etapes)).then(ok, ko); },
    };
    return b;
  };
  const rpcs = [];
  return { appels, rpcs, client: { from: constructeur, rpc: async (nom, args) => { rpcs.push([nom, args]); return { error: null }; } } };
}

function chargerNotifications(client) {
  const code = ts.transpileModule(fs.readFileSync(path.join(racine, "mobile/src/lib/notifications.ts"), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const module_ = { exports: {} };
  new Function("exports", "module", "require", code)(module_.exports, module_, (nom) => { if (nom === "@/lib/supabase") return { supabase: client }; throw new Error("import inattendu : " + nom); });
  return module_.exports;
}

test("compterLivraisonsNonLues : seulement les notifications « document_delivery » non lues dont le lien est côté candidat", async () => {
  const base = baseSimulee(() => ({ count: 3, error: null }));
  const { compterLivraisonsNonLues } = chargerNotifications(base.client);
  expect(await compterLivraisonsNonLues()).toBe(3);
  const etapes = base.appels[0];
  expect(etapes[0]).toEqual({ table: "notifications" });
  expect(etapes.filter((e) => e.eq).map((e) => e.eq)).toEqual([["type", "document_delivery"], ["is_read", false]]);
  // la réponse de l'administrateur (« Livraison acceptée… », lien /admin/…) ne compte pas
  expect(etapes.find((e) => e.like).like).toEqual(["link", "/candidat/%"]);
});

test("compterLivraisonsNonLues : erreur du serveur = exception (le compteur l'attrape et vaut 0)", async () => {
  const base = baseSimulee(() => ({ count: null, error: { message: "boom" } }));
  const { compterLivraisonsNonLues } = chargerNotifications(base.client);
  await expect(compterLivraisonsNonLues()).rejects.toThrow("boom");
});

test("marquerLivraisonsLues : chaque notification non lue passe par la fonction serveur mark_notification_read (comme la cloche)", async () => {
  const base = baseSimulee(() => ({ data: [{ id: "n1" }, { id: "n2" }], error: null }));
  const { marquerLivraisonsLues } = chargerNotifications(base.client);
  expect(await marquerLivraisonsLues()).toBe(2);
  expect(base.rpcs).toEqual([["mark_notification_read", { notification_id: "n1" }], ["mark_notification_read", { notification_id: "n2" }]]);
  // rien à marquer : aucun appel serveur de plus
  const vide = baseSimulee(() => ({ data: [], error: null }));
  expect(await chargerNotifications(vide.client).marquerLivraisonsLues()).toBe(0);
  expect(vide.rpcs).toEqual([]);
});

test("pastille de l'onglet Profil de FACILITÉ = dossiers de candidature + documents livrés ; dans LOCAUX (barre du bas et cloche) un document livré ne figure pas", () => {
  expect(lire("mobile/src/components/FaciliteBottomBar.tsx")).toContain("{e.id === 'profil' ? <PastilleCompteur valeur={compteurs.candidatures + compteurs.documents} /> : null}");
  // Locaux : seulement les dossiers de candidature (comme avant) ; la cloche retire les livraisons du total
  const locaux = lire("mobile/src/components/MarketplaceBottomBar.tsx");
  expect(locaux).toContain("{e.id === 'profil' ? <PastilleCompteur valeur={compteurs.candidatures} /> : null}");
  expect(locaux).not.toContain("compteurs.candidatures + compteurs.documents");
  expect(lire("mobile/src/components/MarketplaceHeader.tsx")).toContain("<PastilleCompteur valeur={Math.max(0, compteurs.notifications - compteurs.documents)} />");
  // la cloche de Facilité garde le total
  expect(lire("mobile/src/components/FaciliteHeader.tsx")).toContain("<PastilleCompteur valeur={compteurs.notifications} />");
  const c = lire("mobile/src/lib/useCompteursNonLus.ts");
  expect(c).toContain("export type Compteurs = { notifications: number; messages: number; candidatures: number; documents: number };");
  expect(c).toContain("compterLivraisonsNonLues().catch(() => 0)");
  expect(c).toContain("return { notifications, messages, candidatures, documents };");
  const n = lire("mobile/src/lib/notifications.ts");
  expect(n).toContain("| 'document_delivery'");
  expect(n).toContain("document_delivery: '#0EA5E9',");
});

test("Profil > Documents affichés : les livraisons passent à « lues » et la pastille est remise à jour", () => {
  const p = lire("mobile/src/app/(tabs)/profil.tsx");
  expect(p).toContain("const documentsAffiches = onglet === 'documents' && documents !== null;");
  expect(p).toContain("marquerLivraisonsLues()");
  expect(p).toContain("if (n > 0) invaliderCompteurs();");
  expect(p).toContain("}, [userId, documentsAffiches]);");
  // chaque RETOUR sur Profil (et non plus seulement la première ouverture de la liste) : après le rechargement de la liste, les livraisons passent à « lues »
  expect(p).toContain("const ongletAffiche = useRef<Onglet>(onglet);");
  expect(p).toContain("if (ongletAffiche.current === 'documents') {\n            marquerLivraisonsLues()");
  expect(p.indexOf("if (ongletAffiche.current === 'documents') {")).toBeGreaterThan(p.indexOf("chargerMesDocuments(userId)"));
  // seulement quand l'onglet Documents est affiché : ouvrir directement « Fonctionnalités » ou « Achat de CV » ne les efface pas
  expect(p.indexOf("const documentsAffiches")).toBeGreaterThan(p.indexOf("const [onglet, setOnglet]"));
});

test("notification de livraison : cliquable (ouvre Profil > Documents), absente du panneau de Locaux, signalée « Voir le document »", () => {
  const { estLivraisonPourCandidat } = chargerNotifications({});
  expect(estLivraisonPourCandidat({ type: "document_delivery", lien: "/candidat/securite" })).toBe(true);
  // la réponse qui revient à l'administrateur, et les autres types, ne sont pas des livraisons pour le candidat
  expect(estLivraisonPourCandidat({ type: "document_delivery", lien: "/admin/banque-donnees" })).toBe(false);
  expect(estLivraisonPourCandidat({ type: "document_delivery", lien: null })).toBe(false);
  expect(estLivraisonPourCandidat({ type: "message", lien: "/candidat/securite" })).toBe(false);
  const p = lire("mobile/src/components/PanneauNotifications.tsx");
  expect(p).toContain("plateforme = 'facilite' }: { visible: boolean; onFermer: () => void; plateforme?: 'facilite' | 'locaux' })");
  expect(p).toContain("const visibles = (liste ?? []).filter((n) => plateforme !== 'locaux' || !estLivraisonPourCandidat(n));");
  expect(p).toContain("router.navigate('/profil' as Href);");
  expect(p).toContain("Voir le document ›");
  // l'appui ferme le panneau avant de naviguer, et ne laisse pas une livraison déjà lue sans destination
  expect(p.indexOf("onFermer();\n      router.navigate")).toBeGreaterThan(p.indexOf("if (estLivraisonPourCandidat(n)) {"));
  expect(lire("mobile/src/components/MarketplaceHeader.tsx")).toContain('plateforme="locaux"');
  expect(lire("mobile/src/components/FaciliteHeader.tsx")).not.toContain('plateforme="locaux"');
});
