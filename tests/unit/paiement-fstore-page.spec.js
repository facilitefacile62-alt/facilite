const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Lot 4 : page /fstore, page admin, conditions de vente, branchement des frais. Tout se prouve ici sans navigateur ni réseau : calcul des offres affichées
 * (module pur), puis lecture du code des pages pour les garanties qui tiennent à leur forme (interrupteur, jamais de montant venant du navigateur,
 * statut lu en base et non dans l'adresse, rien dans l'application mobile).
 */
const lire = (p) => fs.readFileSync(path.join(__dirname, "../..", p), "utf8");
const sansCommentaires = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const charger = {
  offres: () => import("../../src/lib/paiement/offres.js"),
  catalogue: () => import("../../src/lib/paiement/catalogueServices.js"),
};

const actif = (id, libelle, description = "") => ({ id, libelle, description, actif: () => true });
const registre = { "orange-direct": actif("orange-direct", "Orange Money"), saspay: actif("saspay", "Wave, carte bancaire et autres", "Page de paiement sécurisée.") };

test.describe("offres affichées sur /fstore (calculées sur le serveur)", () => {
  test("chaque service montre, pour chaque moyen actif, prix + frais + total ; le total est celui qui sera facturé", async () => {
    const { construireOffres } = await charger.offres();
    const { calculerMontants, regleDeFrais, trouverService } = await charger.catalogue();
    const reglages = { "orange-direct": { mode: "inclus", pourcentage: 0 }, saspay: { mode: "ajoutes", pourcentage: 5.25 } };
    const offres = construireOffres({ env: {}, registre, reglagesFrais: reglages });
    expect(offres.moyens.map((m) => m.id)).toEqual(["orange-direct", "saspay"]);
    const services = offres.categories.flatMap((c) => c.services);
    expect(services.length).toBeGreaterThanOrEqual(9);
    for (const s of services) {
      expect(s.devis.map((d) => d.fournisseurId)).toEqual(["orange-direct", "saspay"]);
      for (const d of s.devis) {
        const attendu = calculerMontants(trouverService(s.id), regleDeFrais(reglages, d.fournisseurId));
        expect({ m: d.montantXof, f: d.fraisXof, t: d.totalXof }).toEqual({ m: attendu.montantXof, f: attendu.fraisXof, t: attendu.totalXof });
        expect(d.totalXof).toBe(d.montantXof + d.fraisXof);
      }
    }
    const cv = services.find((s) => s.id === "cv-canadien");
    expect(cv.devis.find((d) => d.fournisseurId === "orange-direct")).toMatchObject({ totalXof: 3000, fraisXof: 0, fraisAjoutes: false });
    expect(cv.devis.find((d) => d.fournisseurId === "saspay")).toMatchObject({ montantXof: 3000, fraisXof: 167, totalXof: 3167, fraisAjoutes: true, pourcentageFrais: 5.25 });
  });

  test("un moyen inactif n'apparaît pas ; aucun moyen actif : aucun devis (la page n'existe pas dans ce cas)", async () => {
    const { construireOffres } = await charger.offres();
    const inactif = { ...registre.saspay, actif: () => false };
    const seul = construireOffres({ env: {}, registre: { "orange-direct": registre["orange-direct"], saspay: inactif } });
    expect(seul.moyens.map((m) => m.id)).toEqual(["orange-direct"]);
    expect(seul.categories.flatMap((c) => c.services).every((s) => s.devis.length === 1)).toBe(true);
    const aucun = construireOffres({ env: {}, registre: { "orange-direct": { ...registre["orange-direct"], actif: () => false }, saspay: inactif } });
    expect(aucun.moyens).toEqual([]);
  });

  test("frais « inclus » : le client voit le prix du catalogue ; une règle invalide retire le moyen plutôt que d'afficher un montant douteux", async () => {
    const { construireOffres } = await charger.offres();
    const inclus = construireOffres({ env: {}, registre, reglagesFrais: { saspay: { mode: "inclus", pourcentage: 5.25 } } });
    const devis = inclus.categories[0].services[0].devis.find((d) => d.fournisseurId === "saspay");
    expect(devis).toMatchObject({ fraisXof: 0, totalXof: devis.montantXof, fraisAjoutes: false });
    const invalide = construireOffres({ env: {}, registre, reglagesFrais: { saspay: { mode: "ajoutes", pourcentage: 99 } } });
    // la règle invalide est ramenée à la règle par défaut du moyen par regleDeFrais ; dans tous les cas aucun total incohérent n'est affiché
    for (const s of invalide.categories.flatMap((c) => c.services)) for (const d of s.devis) expect(d.totalXof).toBeGreaterThanOrEqual(d.montantXof);
  });

  test("ce qui est envoyé à la page ne contient aucun secret ni empreinte : seulement libellés, prix, délais, champs et devis", async () => {
    const { construireOffres } = await charger.offres();
    const json = JSON.stringify(construireOffres({ env: { SASPAY_SANDBOX_SECRET_KEY: "cle-factice-xyz", ORANGE_MONEY_CLIENT_SECRET: "autre-secret" }, registre }));
    expect(json).not.toMatch(/cle-factice-xyz|autre-secret|callback_token|hash|SECRET|password/i);
    expect(Object.keys(JSON.parse(json))).toEqual(["moyens", "categories"]);
  });
});

test.describe("la page /fstore : interrupteur, montants et statut", () => {
  test("elle est introuvable (404) tant que l'interrupteur est éteint, et ne figée rien au build", () => {
    const page = lire("src/app/fstore/page.js");
    expect(page).toContain("force-dynamic");
    expect(page).toMatch(/if \(!paiementFstoreActif\(\)\) notFound\(\);/);
    expect(page).toContain("index: false"); // jamais référencée par les moteurs de recherche
  });

  test("le navigateur n'envoie QUE le service, le moyen et les précisions : aucun montant, aucune devise, aucun statut", () => {
    const client = sansCommentaires(lire("src/app/fstore/FstoreClient.jsx"));
    const corps = client.split("JSON.stringify(").slice(1).map((c) => c.slice(0, c.indexOf("\n")));
    expect(corps.length).toBeGreaterThan(0);
    for (const c of corps) expect(c).not.toMatch(/montant|total|prix|devise|statut|frais/i);
    expect(client).toContain("serviceId: service.id, fournisseurId: moyenId, details");
  });

  test("l'adresse de retour ne donne que l'identifiant de la commande : son statut n'est jamais lu dans l'adresse, il est relu en base par le serveur", () => {
    const client = sansCommentaires(lire("src/app/fstore/FstoreClient.jsx"));
    expect(client).toContain('.get("commande")');
    expect(client).not.toMatch(/\.get\(["']statut["']\)/);
    expect(client).not.toMatch(/searchParams|useSearchParams/); // seule la lecture explicite ci-dessus existe
    expect(client).toContain("/api/fstore/commandes/${id}");
    // « payée » ne s'affiche que depuis l'état renvoyé par le serveur
    expect(client).toMatch(/commande\.statut === "payee"/);
    expect(client).not.toMatch(/setPhase\("termine"\)[^;]*statut/); // pas de passage direct à « terminé » sur la foi d'une valeur locale
  });

  test("détail prix, frais et total affiché AVANT le paiement ; conditions de vente et contact WhatsApp présents", () => {
    const client = lire("src/app/fstore/FstoreClient.jsx");
    expect(client).toContain("{t.aPayer} : {formaterXof(devis.totalXof)}");
    expect(client).toContain("formaterXof(devis.montantXof)} + ${formaterXof(devis.fraisXof)}");
    expect(client.indexOf("<Total devis=")).toBeLessThan(client.indexOf("data-testid={`payer-${r.id}`}")); // le total avant les boutons
    expect(client).toContain("/conditions#vente-fstore");
    expect(client).toContain("77 140 08 32");
    expect(client).toContain("wa.me/221771400832");
  });

  test("masquée dans une TWA Android (même défense que /premium) et absente de l'application mobile : aucun écran, aucune route, aucun prix", () => {
    expect(lire("src/app/fstore/FstoreClient.jsx")).toMatch(/estDansAppPlay\(\)/);
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.name === "node_modules" || e.name === ".expo" ? [] : e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
    const mobile = path.join(__dirname, "../../mobile/src");
    if (fs.existsSync(mobile)) {
      const touches = walk(mobile).filter((f) => /\.(ts|tsx|js|jsx|json)$/.test(f) && /fstore|paiement[-_/]fstore|commandes_paiement/i.test(fs.readFileSync(f, "utf8")));
      expect(touches.map((f) => path.relative(mobile, f))).toEqual([]);
    }
    expect(lire("mobile/src/lib/webEcrans.ts")).not.toMatch(/fstore/i);
  });

  test("la création de commande lit les frais réglés en base (et ne fait confiance à aucun montant du navigateur)", () => {
    const route = lire("src/app/api/fstore/commandes/route.js");
    expect(route).toContain("lireReglagesFrais(admin)");
    expect(route).toMatch(/lancerCommande\(\{ admin, userId: user\.id, entree: analyse\.data, reglagesFrais, client \}\)/);
    expect(route).toContain('const client = { email: user.email, nom: profil?.full_name || user.user_metadata?.full_name };');
    expect(route).toContain(".strict()");
  });
});

test.describe("page et API admin", () => {
  test("API admin : administrateur exigé pour lire, livrer, rembourser à la main et régler les frais ; réglage strict (moyen, mode, pourcentage borné)", () => {
    const route = lire("src/app/api/admin/commandes-fstore/route.js");
    for (const methode of ["GET", "PATCH", "PUT"]) expect(route).toMatch(new RegExp(`export async function ${methode}\\(`));
    expect(route.match(/await verifierAdmin\(req\)/g).length).toBe(3); // une vérification d'administrateur par méthode
    expect(route).toMatch(/fraisSchema[\s\S]*?\.strict\(\)/);
    expect(route).toContain("POURCENTAGE_FRAIS_MAX");
    expect(route).not.toMatch(/\bfetch\s*\(/); // aucun remboursement automatique : aucun appel sortant
  });

  test("la page admin affiche le moyen de paiement, la référence du fournisseur, le statut, et ne rembourse jamais toute seule", () => {
    const page = lire("src/app/admin/commandes-fstore/page.js");
    expect(page).toContain("transaction_fournisseur_id || l.reference_fournisseur");
    expect(page).toContain("LIBELLES_MOYENS");
    expect(page).toContain("Payées, à livrer");
    expect(page).toContain("Remboursé à la main");
    expect(page).toContain("Ce site ne renvoie aucun argent");
    expect(lire("src/app/admin/page.js")).toContain("/admin/commandes-fstore");
    expect(lire("src/lib/paiement/adminCommandes.js")).toMatch(/reference_fournisseur, transaction_fournisseur_id/);
  });
});

test.describe("conditions de vente", () => {
  test("section « Vente des services FStore » : prix en FCFA affichés avant paiement, délai, remboursement manuel, contact WhatsApp ; aucun prix écrit en dur", () => {
    const conditions = lire("src/app/conditions/page.js");
    expect(conditions).toContain('id: "vente-fstore"');
    expect(conditions).toContain('<section id="vente-fstore"');
    const section = conditions.slice(conditions.indexOf('<section id="vente-fstore"'));
    expect(section).toMatch(/Francs CFA \(FCFA\)/);
    expect(section).toContain("Nous vous livrons rapidement. En cas de retard, écrivez-nous sur WhatsApp 77 140 08 32.");
    expect(section).not.toMatch(/\d+ ?heures/); // aucun délai chiffré tant que le propriétaire ne l'a pas fixé
    expect(section).toMatch(/Remboursement/);
    expect(section).toContain("77 140 08 32");
    expect(section).not.toMatch(/\d[\d\s]{2,}\s?(FCFA|F CFA|XOF)/); // les prix vivent dans le catalogue (provisoire), jamais dans les conditions
  });
});

test.describe("textes courts : français livré, wolof éteint et à relire", () => {
  test("mêmes clés dans les deux langues ; le délai affiché est celui du service ; wolof proposé seulement si FSTORE_WOLOF vaut « true »", async () => {
    const { TEXTES_FR, TEXTES_WO, textesDe } = await import("../../src/lib/paiement/textes.js");
    expect(Object.keys(TEXTES_WO).sort()).toEqual(Object.keys(TEXTES_FR).sort());
    expect(textesDe("fr")).toBe(TEXTES_FR);
    // aucun délai de livraison n'est annoncé tant que le propriétaire ne l'a pas fixé
    for (const textes of [TEXTES_FR, TEXTES_WO]) expect(textes.prepare).not.toMatch(/\d|heure|waxtu/);
    expect(lire("src/app/fstore/page.js")).toContain('wolofPropose={process.env.FSTORE_WOLOF === "true"}');
    expect(lire("src/lib/paiement/textes.js")).toContain("À RELIRE");
    expect(lire("src/app/fstore/FstoreClient.jsx")).not.toMatch(/24 heures|48 heures|\.delai\b/);
  });
});

test("fenêtre de paiement : deux moyens, numéro demandé seulement s'il manque, paiement en attente à vérifier avant d'en refaire un", () => {
  const client = lire("src/app/fstore/FstoreClient.jsx");
  const textes = lire("src/lib/paiement/textes.js");
  expect(client).toContain('role="dialog"');
  // téléphone : aucun champ si le numéro est connu ; ordinateur : champ prérempli
  expect(client).toContain("const etapeNumero = estMobile && (!numeroConnu || numeroRefuse);");
  expect(client).toContain("{(etapeNumero || !estMobile) && (");
  expect(client).toContain("{!etapeNumero && RESEAUX.map(");
  expect(client).toContain("if (!profile?.phone) {"); // jamais à la place d'un numéro de contact déjà enregistré
  expect(client).toContain("{t.unique}");
  expect(client).toContain("onClick={verifierMaintenant}");
  for (const phrase of ["Choisis ton moyen de paiement", "Un paiement est en attente. Vérifie-le avant d'en refaire un.", "Paiement unique. Pas de renouvellement automatique."]) expect(textes).toContain(phrase);
  const recommencer = client.slice(client.indexOf("const recommencer"), client.indexOf("const verifierMaintenant"));
  expect(recommencer.indexOf("lireEtat(id, true)")).toBeGreaterThan(-1);
  expect(recommencer.indexOf("lireEtat(id, true)")).toBeLessThan(recommencer.indexOf('method: "DELETE"'));
});
