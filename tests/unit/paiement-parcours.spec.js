const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");
const { creerBase } = require("./_aides/fauxSupabaseMemoire.js");

/**
 * Lot 3 : catalogue (prix provisoires côté serveur), création de commande, lecture d'état avec vérification serveur, actions admin.
 * Fournisseur et base SIMULÉS : aucun appel réseau, aucune clé.
 */
const charger = {
  catalogue: () => import("../../src/lib/paiement/catalogueServices.js"),
  parcours: () => import("../../src/lib/paiement/parcours.js"),
  admin: () => import("../../src/lib/paiement/adminCommandes.js"),
};
const lire = (p) => fs.readFileSync(path.join(__dirname, "../..", p), "utf8");

const U1 = "11111111-1111-4111-8111-111111111111";
const U2 = "22222222-2222-4222-8222-222222222222";
const ENV = { PAIEMENT_FSTORE_ACTIF: "true" };
const HASH = "a".repeat(64);

/** Fournisseur simulé conforme au contrat ; `scenario` pilote ce qu'il répond. */
function faussefournisseur(scenario = {}) {
  const appels = { creer: [], verifier: [] };
  const f = {
    id: "orange-direct",
    libelle: "Orange Money",
    actif: () => scenario.actif !== false,
    async creerPaiement(commande, contexte) {
      appels.creer.push({ commande, contexte });
      if (scenario.creerEchoue) throw Object.assign(new Error("QR 500 détail technique secret"), { httpStatus: scenario.httpStatus ?? 502 });
      return { empreinteCallback: HASH, referenceFournisseur: "qr-1", expireLe: "2026-12-28T23:59:00.000Z", affichage: { qrCodeBase64: "AAAA", deepLinkMaxit: "https://maxit.test/x", deepLinkOm: null, validForSeconds: 300 } };
    },
    async verifierPaiement(commande) {
      appels.verifier.push(commande);
      if (scenario.verifierLeve) throw new Error("Orange indisponible");
      return scenario.verification ?? { etat: "attente", raison: "pas encore", transactionId: null };
    },
    traiterNotification: async () => new Response(null, { status: 202 }),
    messageErreur: () => "Le paiement Orange Money n'a pas pu être lancé. Réessayez dans un instant.",
  };
  return { f, appels, registre: { [f.id]: f } };
}

const base = (lignes = []) => creerBase({ tables: { commandes_paiement: lignes }, unicites: { commandes_paiement: [["fournisseur", "transaction_fournisseur_id"]] } });
const entree = (extra = {}) => ({ serviceId: "cv-canadien", fournisseurId: "orange-direct", ...extra });
const commandeEnAttente = (extra = {}) => ({ id: "c0000000-0000-4000-8000-000000000001", user_id: U1, service_id: "cv-canadien", service_libelle: "CV canadien", montant_xof: 3000, frais_xof: 0, total_xof: 3000, devise: "XOF", fournisseur: "orange-direct", statut: "en_attente", livraison_statut: null, expire_le: null, ...extra });

test.describe("catalogue : prix provisoires lus côté serveur", () => {
  test("le catalogue est valide : identifiants uniques, prix entiers raisonnables, délais, catégories", async () => {
    const { CATALOGUE_SERVICES, defautsDuCatalogue, servicesParCategorie } = await charger.catalogue();
    expect(defautsDuCatalogue()).toEqual([]);
    expect(CATALOGUE_SERVICES.length).toBeGreaterThanOrEqual(9);
    const ids = CATALOGUE_SERVICES.map((s) => s.id);
    for (const attendu of ["cv-canadien", "cv-professionnel", "cv-classique", "demande-offre-emploi", "demande-manuscrite", "traduction-document"]) expect(ids).toContain(attendu);
    expect(ids.filter((i) => i.startsWith("lettre-motivation")).length).toBeGreaterThanOrEqual(2);
    expect(servicesParCategorie().map((c) => c.id)).toEqual(["cv", "lettres", "demandes", "traduction"]);
  });

  test("un catalogue défectueux est détecté (doublon, prix à virgule, prix nul, catégorie inconnue)", async () => {
    const { defautsDuCatalogue } = await charger.catalogue();
    const mauvais = [
      { id: "a-b", categorie: "cv", libelle: "Service A", prixXof: 1000, delai: "24 h" },
      { id: "a-b", categorie: "cv", libelle: "Service A bis", prixXof: 1000.5, delai: "24 h" },
      { id: "c", categorie: "inconnue", libelle: "Service C", prixXof: 0, delai: "" },
    ];
    const defauts = defautsDuCatalogue(mauvais, [{ id: "cv", libelle: "CV" }]).join(" | ");
    expect(defauts).toMatch(/en double/);
    expect(defauts).toMatch(/prix invalide : a-b/);
    expect(defauts).toMatch(/catégorie inconnue : c/);
    expect(defauts).toMatch(/délai absent : c/);
  });

  test("montants : frais inclus par défaut (total = prix) ; frais ajoutés arrondis à l'entier supérieur ; prix douteux refusé", async () => {
    const { calculerMontants, trouverService } = await charger.catalogue();
    const s = trouverService("cv-canadien");
    expect(calculerMontants(s)).toEqual({ montantXof: s.prixXof, fraisXof: 0, totalXof: s.prixXof, devise: "XOF" });
    // frais ajoutés : le fournisseur prélève sur le TOTAL, donc total = prix ÷ (1 − pourcentage), arrondi au franc supérieur
    expect(calculerMontants({ prixXof: 3000 }, { mode: "ajoutes", pourcentage: 5.25 })).toEqual({ montantXof: 3000, fraisXof: 167, totalXof: 3167, devise: "XOF" });
    expect(calculerMontants({ prixXof: 1000 }, { mode: "ajoutes", pourcentage: 0 })).toMatchObject({ fraisXof: 0, totalXof: 1000 });
    for (const prix of [0, -5, 99, 12.5, "3000", NaN, 10_000_000, undefined]) expect(() => calculerMontants({ prixXof: prix }), String(prix)).toThrow();
    for (const mauvaise of [{ mode: "ajoutes", pourcentage: 80 }, { mode: "ajoutes", pourcentage: -1 }, { mode: "ajoutes", pourcentage: 5.255 }, { mode: "offert", pourcentage: 1 }, { mode: "ajoutes", pourcentage: "x" }, null])
      expect(() => calculerMontants({ prixXof: 1000 }, mauvaise), JSON.stringify(mauvaise)).toThrow();
  });

  test("identifiant de service : seul un identifiant du catalogue répond ; rien d'autre n'a de prix", async () => {
    const { trouverService } = await charger.catalogue();
    expect(trouverService("cv-classique")?.libelle).toBe("CV classique");
    for (const mauvais of ["", "CV-CLASSIQUE", "cv classique", "__proto__", "../cv", null, undefined, 3, {}]) expect(trouverService(mauvais)).toBeNull();
  });

  test("précisions : champs prévus seulement, nettoyés et bornés, toujours sous la limite de la base (2 000 octets)", async () => {
    const { nettoyerDetails, trouverService } = await charger.catalogue();
    const s = trouverService("lettre-motivation-emploi");
    const net = nettoyerDetails(s, { poste: "  Comptable \u0000 <b>senior</b> ", entreprise: "A".repeat(500), note: "Bonjour\u200B\n\n\n  😀  merci", montant: 1, statut: "payee", inconnu: "x", mauvais: ["a"] });
    expect(net.poste).toBe("Comptable bsenior/b");
    expect(net.entreprise).toHaveLength(100);
    expect(net.note).toBe("Bonjour\nmerci");
    expect(Object.keys(net).sort()).toEqual(["entreprise", "note", "poste"]);
    const pire = nettoyerDetails(s, { poste: "é".repeat(500), entreprise: "é".repeat(500), note: "€".repeat(500) });
    expect(Buffer.byteLength(JSON.stringify(pire), "utf8")).toBeLessThan(2000);
    for (const brut of [null, undefined, "texte", 42, ["a"]]) expect(nettoyerDetails(s, brut)).toEqual({});
  });
});

test.describe("lancerCommande : le montant vient du catalogue, jamais du navigateur", () => {
  test("succès : commande « en attente » au prix du catalogue, code renvoyé, aucune empreinte ni jeton dans la réponse", async () => {
    const { lancerCommande } = await charger.parcours();
    const { CATALOGUE_SERVICES } = await charger.catalogue();
    const { admin, donnees } = base();
    const { f, appels, registre } = faussefournisseur();
    const r = await lancerCommande({ admin, userId: U1, entree: entree({ details: { note: "urgent" } }), env: ENV, registre, alerter: () => {} });
    expect(r.http).toBe(200);
    const prix = CATALOGUE_SERVICES.find((s) => s.id === "cv-canadien").prixXof;
    expect(r.corps).toMatchObject({ totalXof: prix, devise: "XOF", service: { id: "cv-canadien" }, fournisseur: { id: "orange-direct" }, qrCodeBase64: "AAAA", validForSeconds: 300 });
    const [ligne] = donnees.commandes_paiement;
    expect(ligne).toMatchObject({ user_id: U1, montant_xof: prix, frais_xof: 0, total_xof: prix, devise: "XOF", statut: "en_attente", callback_token_hash: HASH, reference_fournisseur: "qr-1", details: { note: "urgent" } });
    expect(JSON.stringify(r.corps)).not.toMatch(/callback_token_hash|aaaaaaaa|jeton|token/i);
    expect(appels.creer[0].commande).toMatchObject({ id: ligne.id, total_xof: prix });
    expect(appels.creer[0].contexte.urlSite).toMatch(/^https:\/\//);
  });

  test("un montant, une devise ou un statut envoyés par le navigateur ne sont jamais lus", async () => {
    const { lancerCommande } = await charger.parcours();
    const { CATALOGUE_SERVICES } = await charger.catalogue();
    const { admin, donnees } = base();
    const { registre } = faussefournisseur();
    const r = await lancerCommande({ admin, userId: U1, entree: { ...entree(), montant: 1, totalXof: 1, devise: "USD", statut: "payee", prixXof: 1, details: { montant: 1, statut: "payee" } }, env: ENV, registre, alerter: () => {} });
    expect(r.http).toBe(200);
    expect(donnees.commandes_paiement[0]).toMatchObject({ total_xof: CATALOGUE_SERVICES[0].prixXof, devise: "XOF", statut: "en_attente", details: {} });
  });

  test("la route refuse tout champ en trop (montant, devise…) et ne contient aucun champ de montant dans son schéma", () => {
    const route = lire("src/app/api/fstore/commandes/route.js");
    expect(route).toMatch(/\.strict\(\)/);
    const schema = route.slice(route.indexOf("const corpsSchema"), route.indexOf(".strict()"));
    expect(schema).not.toMatch(/montant|amount|prix|price|devise|currency|total|statut|status/i);
  });

  test("interrupteur éteint : 503 et aucune commande créée ; service ou moyen de paiement inconnu : 404 / 400", async () => {
    const { lancerCommande } = await charger.parcours();
    const { admin, donnees } = base();
    const { registre } = faussefournisseur();
    expect((await lancerCommande({ admin, userId: U1, entree: entree(), env: {}, registre })).http).toBe(503);
    expect((await lancerCommande({ admin, userId: U1, entree: entree({ serviceId: "gratuit" }), env: ENV, registre })).http).toBe(404);
    expect((await lancerCommande({ admin, userId: U1, entree: entree({ fournisseurId: "wave" }), env: ENV, registre })).http).toBe(400);
    expect((await lancerCommande({ admin, userId: U1, entree: entree({ fournisseurId: "__proto__" }), env: ENV, registre })).http).toBe(400);
    expect(donnees.commandes_paiement ?? []).toHaveLength(0);
  });

  test("moyen de paiement non configuré : l'interrupteur FStore ouvert ne suffit pas (503)", async () => {
    const { lancerCommande } = await charger.parcours();
    const { admin, donnees } = base();
    const { registre } = faussefournisseur({ actif: false });
    const r = await lancerCommande({ admin, userId: U1, entree: entree(), env: ENV, registre });
    expect(r.http).toBe(503);
    expect(donnees.commandes_paiement ?? []).toHaveLength(0);
  });

  test("le fournisseur échoue : commande « échouée », message clair en français, aucun détail technique au navigateur", async () => {
    const { lancerCommande } = await charger.parcours();
    const { admin, donnees } = base();
    const { registre } = faussefournisseur({ creerEchoue: true });
    const alertes = [];
    const r = await lancerCommande({ admin, userId: U1, entree: entree(), env: ENV, registre, alerter: (...a) => alertes.push(a) });
    expect(alertes).toHaveLength(1);
    expect(r.http).toBe(502);
    expect(r.corps.error).toBe("Le paiement Orange Money n'a pas pu être lancé. Réessayez dans un instant.");
    expect(JSON.stringify(r.corps)).not.toMatch(/QR 500|secret|détail technique/);
    expect(donnees.commandes_paiement[0].statut).toBe("echouee");
    expect(donnees.commandes_paiement[0].callback_token_hash).toBeUndefined();
  });

  test("trop de paiements en attente : 429, aucune nouvelle commande", async () => {
    const { lancerCommande } = await charger.parcours();
    const ouvertes = Array.from({ length: 5 }, (_, i) => commandeEnAttente({ id: `c000000${i}-0000-4000-8000-000000000001`, created_at: new Date().toISOString() }));
    const { admin, donnees } = base(ouvertes);
    const { registre } = faussefournisseur();
    expect((await lancerCommande({ admin, userId: U1, entree: entree(), env: ENV, registre })).http).toBe(429);
    expect(donnees.commandes_paiement).toHaveLength(5);
    // la limite est PAR personne
    expect((await lancerCommande({ admin, userId: U2, entree: entree(), env: ENV, registre, alerter: () => {} })).http).toBe(200);
  });

  test("l'adresse de rappel vient de la configuration du site, jamais d'un en-tête du navigateur", async () => {
    const { urlDuSite } = await charger.parcours();
    expect(urlDuSite({ NEXT_PUBLIC_APP_URL: "https://ffacilite.com/" })).toBe("https://ffacilite.com");
    for (const mauvais of [undefined, "", "http://ffacilite.com", "javascript:alert(1)", "https://evil.test/chemin?x=1", "ffacilite.com"]) expect(urlDuSite({ NEXT_PUBLIC_APP_URL: mauvais })).toBe("https://ffacilite.com");
    expect(lire("src/lib/paiement/parcours.js")).not.toMatch(/headers\.get\(["']origin/i);
  });
});

test.describe("lireEtatCommande : état et vérification serveur", () => {
  test("une commande d'une autre personne répond comme une commande inexistante (404)", async () => {
    const { lireEtatCommande } = await charger.parcours();
    const { admin } = base([commandeEnAttente()]);
    expect((await lireEtatCommande({ admin, userId: U2, commandeId: "c0000000-0000-4000-8000-000000000001" })).http).toBe(404);
    expect((await lireEtatCommande({ admin, userId: U1, commandeId: "c0000000-0000-4000-8000-000000000001" })).http).toBe(200);
    expect((await lireEtatCommande({ admin, userId: U1, commandeId: "ffffffff-ffff-4fff-8fff-ffffffffffff" })).http).toBe(404);
  });

  test("sans demande de vérification, le fournisseur n'est jamais interrogé ; la réponse ne contient aucun secret", async () => {
    const { lireEtatCommande, oublierVerifications } = await charger.parcours();
    oublierVerifications();
    const { admin } = base([commandeEnAttente({ callback_token_hash: HASH, details: { note: "x" } })]);
    const { appels, registre } = faussefournisseur();
    const r = await lireEtatCommande({ admin, userId: U1, commandeId: "c0000000-0000-4000-8000-000000000001", registre });
    expect(r.corps).toMatchObject({ statut: "en_attente", totalXof: 3000 });
    expect(appels.verifier).toHaveLength(0);
    expect(JSON.stringify(r.corps)).not.toMatch(/callback_token_hash|aaaaaaaa|details/);
  });

  test("vérification serveur : succès exact → payée à livrer ; la demande suivante dans les 15 s n'interroge pas le fournisseur", async () => {
    const { lireEtatCommande, oublierVerifications } = await charger.parcours();
    oublierVerifications();
    const { admin, donnees } = base([commandeEnAttente()]);
    const { appels, registre } = faussefournisseur({ verification: { etat: "succes", raison: "ok", transactionId: "MP1" } });
    const alertes = [];
    const dependances = { alerter: (...a) => alertes.push(a) };
    const r = await lireEtatCommande({ admin, userId: U1, commandeId: "c0000000-0000-4000-8000-000000000001", verifier: true, registre, maintenant: 1_000_000, dependances });
    expect(r.corps).toMatchObject({ statut: "payee", livraison: "a_livrer" });
    expect(donnees.commandes_paiement[0]).toMatchObject({ statut: "payee", transaction_fournisseur_id: "MP1", livraison_statut: "a_livrer" });
    const encore = await lireEtatCommande({ admin, userId: U1, commandeId: "c0000000-0000-4000-8000-000000000001", verifier: true, registre, maintenant: 1_005_000, dependances });
    expect(encore.corps.statut).toBe("payee");
    expect(appels.verifier).toHaveLength(1);
  });

  test("vérification : échec → échouée ; attente ou incohérent → inchangée (incohérent signalé) ; fournisseur indisponible → inchangée", async () => {
    const { lireEtatCommande, oublierVerifications } = await charger.parcours();
    const cas = [
      [{ etat: "echec", raison: "FAILED", transactionId: "MP2" }, "echouee", 0],
      [{ etat: "attente", raison: "PENDING", transactionId: null }, "en_attente", 0],
      [{ etat: "incoherent", raison: "montant absent ou différent", transactionId: "MP3" }, "en_attente", 1],
    ];
    for (const [verification, attendu, nbAlertes] of cas) {
      oublierVerifications();
      const { admin } = base([commandeEnAttente()]);
      const { registre } = faussefournisseur({ verification });
      const alertes = [];
      const r = await lireEtatCommande({ admin, userId: U1, commandeId: "c0000000-0000-4000-8000-000000000001", verifier: true, registre, dependances: { alerter: (...a) => alertes.push(a) } });
      expect(r.corps.statut, verification.etat).toBe(attendu);
      expect(alertes).toHaveLength(nbAlertes);
    }
    oublierVerifications();
    const { admin } = base([commandeEnAttente()]);
    const { registre } = faussefournisseur({ verifierLeve: true });
    expect((await lireEtatCommande({ admin, userId: U1, commandeId: "c0000000-0000-4000-8000-000000000001", verifier: true, registre })).corps.statut).toBe("en_attente");
  });

  test("une commande déjà payée n'est jamais revérifiée ni modifiée", async () => {
    const { lireEtatCommande, oublierVerifications } = await charger.parcours();
    oublierVerifications();
    const { admin, journal } = base([commandeEnAttente({ statut: "payee", livraison_statut: "a_livrer" })]);
    const { appels, registre } = faussefournisseur({ verification: { etat: "echec", raison: "FAILED", transactionId: "MP9" } });
    const r = await lireEtatCommande({ admin, userId: U1, commandeId: "c0000000-0000-4000-8000-000000000001", verifier: true, registre });
    expect(r.corps.statut).toBe("payee");
    expect(appels.verifier).toHaveLength(0);
    expect(journal.misesAJour).toHaveLength(0);
  });

  test("annulation : seulement sa propre commande ouverte ; une commande payée ne s'annule jamais", async () => {
    const { annulerCommandeDeUtilisateur } = await charger.parcours();
    const { admin, donnees } = base([commandeEnAttente(), commandeEnAttente({ id: "c0000000-0000-4000-8000-000000000002", statut: "payee", livraison_statut: "a_livrer" })]);
    expect((await annulerCommandeDeUtilisateur({ admin, userId: U2, commandeId: "c0000000-0000-4000-8000-000000000001" })).http).toBe(404);
    expect((await annulerCommandeDeUtilisateur({ admin, userId: U1, commandeId: "c0000000-0000-4000-8000-000000000001" })).corps).toEqual({ annulee: true });
    expect((await annulerCommandeDeUtilisateur({ admin, userId: U1, commandeId: "c0000000-0000-4000-8000-000000000002" })).corps).toEqual({ annulee: false });
    expect(donnees.commandes_paiement.map((c) => c.statut)).toEqual(["annulee", "payee"]);
  });
});

test.describe("administration : remise à la main et remboursement manuel", () => {
  const payee = (extra = {}) => commandeEnAttente({ statut: "payee", livraison_statut: "a_livrer", paye_le: "2026-12-28T10:00:00.000Z", ...extra });

  test("la liste met les commandes payées à livrer d'abord, avec la personne, sans empreinte de jeton", async () => {
    const { listerCommandesAdmin } = await charger.admin();
    const { admin } = creerBase({
      tables: {
        commandes_paiement: [payee(), commandeEnAttente({ id: "c0000000-0000-4000-8000-000000000002", callback_token_hash: HASH })],
        profiles: [{ id: U1, full_name: "Awa Diop", email: "awa@test.local", phone: "+221700000000" }],
      },
    });
    const r = await listerCommandesAdmin(admin);
    expect(r.aLivrer).toHaveLength(1);
    expect(r.aLivrer[0].personne).toMatchObject({ nom: "Awa Diop" });
    expect(r.recentes).toHaveLength(1);
    expect(JSON.stringify(r)).not.toMatch(/callback_token_hash|aaaaaaaa/);
  });

  test("« livrée » : seulement payée et encore à livrer, une seule fois ; une commande remboursée disparaît de la liste à livrer", async () => {
    const { marquerLivree, marquerRemboursee, listerCommandesAdmin } = await charger.admin();
    const { admin, donnees } = base([payee(), payee({ id: "c0000000-0000-4000-8000-000000000002" }), commandeEnAttente({ id: "c0000000-0000-4000-8000-000000000003" })]);
    expect((await marquerLivree(admin, "c0000000-0000-4000-8000-000000000001", "admin-1", "remis par WhatsApp")).ok).toBe(true);
    expect((await marquerLivree(admin, "c0000000-0000-4000-8000-000000000001", "admin-1")).ok).toBe(false);
    expect((await marquerLivree(admin, "c0000000-0000-4000-8000-000000000003", "admin-1")).ok).toBe(false);
    expect(donnees.commandes_paiement[0]).toMatchObject({ livraison_statut: "livree", livree_par: "admin-1", note_admin: "remis par WhatsApp" });
    expect((await marquerRemboursee(admin, "c0000000-0000-4000-8000-000000000002", "admin-1", "remboursé à la main")).ok).toBe(true);
    expect((await listerCommandesAdmin(admin)).aLivrer).toHaveLength(0);
  });

  test("« remboursée » : seulement une commande payée ; jamais une commande non payée ni déjà remboursée", async () => {
    const { marquerRemboursee } = await charger.admin();
    const { admin, donnees } = base([payee(), commandeEnAttente({ id: "c0000000-0000-4000-8000-000000000002" }), commandeEnAttente({ id: "c0000000-0000-4000-8000-000000000003", statut: "echouee" })]);
    expect((await marquerRemboursee(admin, "c0000000-0000-4000-8000-000000000002", "a")).ok).toBe(false);
    expect((await marquerRemboursee(admin, "c0000000-0000-4000-8000-000000000003", "a")).ok).toBe(false);
    expect((await marquerRemboursee(admin, "c0000000-0000-4000-8000-000000000001", "a", "<b>fait</b>")).ok).toBe(true);
    expect((await marquerRemboursee(admin, "c0000000-0000-4000-8000-000000000001", "a")).ok).toBe(false);
    expect(donnees.commandes_paiement[0]).toMatchObject({ statut: "remboursee", note_admin: "bfait/b" });
    expect(donnees.commandes_paiement.map((c) => c.statut)).toEqual(["remboursee", "en_attente", "echouee"]);
  });
});

test.describe("routes : contrôles de sécurité sur le code source", () => {
  test("toutes les routes FStore exigent une session, sauf la notification Orange (jeton par commande)", () => {
    for (const f of ["src/app/api/fstore/commandes/route.js", "src/app/api/fstore/commandes/[id]/route.js", "src/app/api/admin/commandes-fstore/route.js"]) {
      expect(lire(f), f).toContain("requireUser");
      expect(lire(f), f).toContain("checkRateLimit");
    }
    expect(lire("src/app/api/admin/commandes-fstore/route.js")).toContain("isCallerAdmin");
    const webhook = lire("src/app/api/pay/fstore-webhook/route.js");
    expect(webhook).toContain('fournisseurParId("orange-direct").traiterNotification(req)');
    expect(webhook.replace(/\/\/.*$/gm, "")).not.toMatch(/getSupabaseAdmin|PAIEMENT_FSTORE_ACTIF|paiementFstoreActif/);
  });

  test("la route de notification est inscrite à la liste des endpoints publics justifiés de l'invariant 5", () => {
    expect(lire("tests/security/invariants.spec.js")).toContain('"src/app/api/pay/fstore-webhook/route.js"');
  });

  test("le parcours n'écrit ni PIN ni secret, et rien du paiement FStore n'existe dans les applications mobiles", () => {
    for (const f of ["src/lib/paiement/parcours.js", "src/lib/paiement/catalogueServices.js", "src/lib/paiement/adminCommandes.js"]) expect(lire(f), f).not.toMatch(/pinCode|ORANGE_MONEY_PIN|process\.env\.ORANGE_MONEY_CLIENT_SECRET/);
    const mobile = path.join(__dirname, "../../mobile/src");
    const trouves = [];
    const parcourir = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) parcourir(p);
        else if (/\.(ts|tsx|js)$/.test(e.name) && /fstore|paiement-fstore|commandes_paiement|api\/fstore/i.test(fs.readFileSync(p, "utf8"))) trouves.push(path.relative(mobile, p));
      }
    };
    parcourir(mobile);
    expect(trouves).toEqual([]);
  });
});
