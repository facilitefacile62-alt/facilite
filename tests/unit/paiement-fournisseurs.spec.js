const { test, expect } = require("@playwright/test");

/**
 * Couche « fournisseur de paiement » (lot 1) : comportement réel avec un Orange SIMULÉ et une base simulée.
 * Aucun appel réseau, aucune clé : tout ce qui touche Orange est injecté.
 */
const chargerFournisseurs = () => import("../../src/lib/paiement/fournisseurs.js");
const chargerOrangeDirect = () => import("../../src/lib/paiement/orangeDirect.js");
const chargerCommandes = () => import("../../src/lib/paiement/commandes.js");
const chargerStatuts = () => import("../../src/lib/paiement/statuts.js");
const chargerOrange = () => import("../../src/lib/orangeMoney.js");

const REF = "c993bb1b-3f08-4c46-936a-92879f811868";
const TX1 = "MP261228.1253.A58062";
const TX2 = "MP261228.1301.B71234";
const TOTAL = 2000;

/** Base simulée : UNE commande et son journal d'événements ; les écritures obéissent aux mêmes conditions que la vraie base. */
function fausseBase({ statut = "en_attente", empreinte, transactionsPrises = [] } = {}) {
  const etat = {
    commande: { id: REF, user_id: "u1", total_xof: TOTAL, devise: "XOF", statut, callback_token_hash: empreinte, transaction_fournisseur_id: null, livraison_statut: null },
    journal: [],
    retraits: 0,
    passagesEnPayee: 0,
    transactionsPrises: new Set(transactionsPrises),
  };
  const tableCommandes = {
    select: () => {
      const conditions = [];
      const chaine = {
        eq: (c, v) => (conditions.push((x) => x[c] === v), chaine),
        in: () => chaine,
        gte: () => chaine,
        limit: () => chaine,
        maybeSingle: async () => ({ data: conditions.every((f) => f(etat.commande)) ? { ...etat.commande } : null, error: null }),
      };
      return chaine;
    },
    update: (charge) => {
      const conditions = [];
      const appliquer = () => {
        if (!conditions.every((f) => f(etat.commande))) return { data: [], error: null };
        if (charge.transaction_fournisseur_id && etat.transactionsPrises.has(charge.transaction_fournisseur_id)) return { data: null, error: { code: "23505", message: "doublon" } };
        Object.assign(etat.commande, charge);
        if (charge.statut === "payee") etat.passagesEnPayee += 1;
        return { data: [{ id: etat.commande.id }], error: null };
      };
      const chaine = {
        eq: (c, v) => (conditions.push((x) => x[c] === v), chaine),
        in: (c, vs) => (conditions.push((x) => vs.includes(x[c])), chaine),
        select: async () => appliquer(),
        then: (ok, ko) => Promise.resolve(appliquer()).then(ok, ko),
      };
      return chaine;
    },
  };
  const tableJournal = {
    insert: async (ligne) => {
      if (etat.journal.some((l) => l.idempotency_key === ligne.idempotency_key)) return { error: { code: "23505", message: "doublon" } };
      etat.journal.push({ ...ligne });
      return { error: null };
    },
    delete: () => ({
      eq: async (_c, cle) => {
        etat.retraits += 1;
        etat.journal = etat.journal.filter((l) => l.idempotency_key !== cle);
        return { error: null };
      },
    }),
    update: (charge) => ({
      eq: async (_c, cle) => {
        etat.journal = etat.journal.map((l) => (l.idempotency_key === cle ? { ...l, ...charge } : l));
        return { error: null };
      },
    }),
  };
  const admin = { from: (table) => (table === "commandes_paiement_evenements" ? tableJournal : tableCommandes) };
  return { admin, etat };
}

async function contexte(options = {}) {
  const { genererJetonCallback } = await chargerOrange();
  const { jeton, empreinte } = genererJetonCallback();
  const { admin, etat } = fausseBase({ ...options, empreinte });
  const alertes = [];
  const appelsOrange = [];
  const orange = (reponse) => async (args) => {
    appelsOrange.push(args);
    return typeof reponse === "function" ? reponse(args) : reponse;
  };
  const dependances = (reponseOrange) => ({ admin, rechercher: orange(reponseOrange), alerter: (...a) => alertes.push(a), attendre: async () => {} });
  return { jeton, etat, alertes, appelsOrange, dependances };
}

const notification = (tx = TX1, statut = "SUCCESS", montant = TOTAL, unite = "XOF") => ({ type: "MERCHANT_PAYMENT", reference: REF, transactionId: tx, status: statut, amount: { value: montant, unit: unite } });
const reponseOrange = (tx = TX1, statut = "SUCCESS", montant = TOTAL, unite = "XOF", reference = REF) => ({ status: statut, reference, amount: { value: montant, unit: unite }, transactionId: tx, source: "recherche+statut" });
const requete = (jeton, corps, entetes = {}) =>
  new Request(`https://exemple.test/api/pay/fstore-webhook${jeton === null ? "" : `?t=${jeton}`}`, { method: "POST", headers: { "content-type": "application/json", ...entetes }, body: JSON.stringify(corps) });

test.describe("couche fournisseur : contrat et interrupteur", () => {
  test("Orange direct respecte le contrat ; un faux fournisseur incomplet est refusé", async () => {
    const { elementsManquants, FOURNISSEURS } = await chargerFournisseurs();
    expect(elementsManquants(FOURNISSEURS["orange-direct"])).toEqual([]);
    expect(elementsManquants({ id: "saspay", libelle: "SasPay", actif: () => true })).toEqual(["creerPaiement", "verifierPaiement", "traiterNotification", "messageErreur"]);
    const complet = { id: "saspay", libelle: "SasPay (Wave et carte)", actif: () => true, creerPaiement() {}, verifierPaiement() {}, traiterNotification() {}, messageErreur() {} };
    expect(elementsManquants(complet)).toEqual([]);
  });

  test("identifiant inconnu : aucun repli silencieux vers un autre moyen de paiement", async () => {
    const { fournisseurParId } = await chargerFournisseurs();
    expect(fournisseurParId("orange-direct")?.id).toBe("orange-direct");
    for (const mauvais of ["", "wave", "ORANGE-DIRECT", "__proto__", "constructor", "toString", null, undefined, 42, {}]) expect(fournisseurParId(mauvais)).toBeNull();
  });

  test("un second fournisseur s'ajoute au registre sans toucher au reste", async () => {
    const { fournisseursActifs, fournisseurParId, paiementFstoreActif } = await chargerFournisseurs();
    const orange = (await chargerOrangeDirect()).orangeDirect;
    const saspay = { id: "saspay", libelle: "SasPay", actif: (env) => env.SASPAY_ACTIF === "true", creerPaiement() {}, verifierPaiement() {}, traiterNotification() {}, messageErreur() {} };
    const registre = { [orange.id]: orange, [saspay.id]: saspay };
    const env = { PAIEMENT_FSTORE_ACTIF: "true", SASPAY_ACTIF: "true" };
    expect(fournisseursActifs(env, registre).map((f) => f.id)).toEqual(["saspay"]);
    expect(fournisseurParId("saspay", registre)?.libelle).toBe("SasPay");
    expect(paiementFstoreActif(env, registre)).toBe(true);
  });

  test("interrupteur : éteint par défaut, ouvert seulement avec « true » exact ET un moyen de paiement configuré", async () => {
    const { paiementFstoreActif } = await chargerFournisseurs();
    const orangeOk = { ORANGE_MONEY_ENABLED: "true", ORANGE_MONEY_CLIENT_ID: "x", ORANGE_MONEY_CLIENT_SECRET: "y", ORANGE_MONEY_MERCHANT_CODE: "123456" };
    expect(paiementFstoreActif({})).toBe(false);
    expect(paiementFstoreActif({ ...orangeOk })).toBe(false); // Orange prêt mais interrupteur FStore absent
    for (const valeur of ["TRUE", "1", "oui", " true", "false", ""]) expect(paiementFstoreActif({ ...orangeOk, PAIEMENT_FSTORE_ACTIF: valeur })).toBe(false);
    expect(paiementFstoreActif({ PAIEMENT_FSTORE_ACTIF: "true" })).toBe(false); // interrupteur ouvert mais Orange non configuré
    expect(paiementFstoreActif({ ...orangeOk, ORANGE_MONEY_ENABLED: "false", PAIEMENT_FSTORE_ACTIF: "true" })).toBe(false);
    expect(paiementFstoreActif({ ...orangeOk, PAIEMENT_FSTORE_ACTIF: "true" })).toBe(true);
  });
});

test.describe("transitions de statut", () => {
  test("une commande payée ne peut qu'être remboursée ; remboursée est final ; échouée ou annulée peuvent encore être payées", async () => {
    const { transitionAutorisee, STATUTS_PAYABLES, TOUS_LES_STATUTS } = await chargerStatuts();
    expect(TOUS_LES_STATUTS).toEqual(["creee", "en_attente", "payee", "echouee", "annulee", "remboursee"]);
    for (const vers of TOUS_LES_STATUTS) {
      expect(transitionAutorisee("payee", vers)).toBe(vers === "remboursee");
      expect(transitionAutorisee("remboursee", vers)).toBe(false);
    }
    expect(transitionAutorisee("echouee", "payee")).toBe(true);
    expect(transitionAutorisee("annulee", "payee")).toBe(true);
    expect(transitionAutorisee("creee", "remboursee")).toBe(false);
    expect(STATUTS_PAYABLES).not.toContain("payee");
    expect(STATUTS_PAYABLES).not.toContain("remboursee");
  });
});

test.describe("fournisseur Orange direct : création et vérification du paiement (Orange simulé)", () => {
  test("creerPaiement : la référence est l'identifiant de la commande, le jeton voyage dans l'adresse, seule son empreinte est renvoyée", async () => {
    const { orangeDirect } = await chargerOrangeDirect();
    const { hasherJetonCallback } = await chargerOrange();
    const appels = [];
    const resultat = await orangeDirect.creerPaiement(
      { id: REF, total_xof: TOTAL, service_libelle: "CV canadien" },
      { urlSite: "https://ffacilite.com/" },
      { genererQrCodePaiement: async (args) => (appels.push(args), { qrId: "qr-1", qrCodeBase64: "AAAA", deepLinkMaxit: "https://maxit.test/x", deepLinkOm: "https://om.test/x" }) },
    );
    const [appel] = appels;
    expect(appel).toMatchObject({ reference: REF, montantXof: TOTAL, nom: "CV canadien" });
    expect(appel.callbackUrl).toMatch(/^https:\/\/ffacilite\.com\/api\/pay\/fstore-webhook\?t=[A-Za-z0-9_-]{40,}$/);
    const jeton = new URL(appel.callbackUrl).searchParams.get("t");
    expect(resultat.empreinteCallback).toBe(hasherJetonCallback(jeton));
    expect(JSON.stringify(resultat)).not.toContain(jeton); // le jeton secret n'est jamais renvoyé à l'appelant
    expect(resultat.referenceFournisseur).toBe("qr-1");
    expect(resultat.affichage).toMatchObject({ qrCodeBase64: "AAAA", deepLinkMaxit: "https://maxit.test/x", validForSeconds: 300 });
    expect(appel.callbackSuccessUrl).toContain(`commande=${REF}`);
  });

  test("verifierPaiement : succès, refus, attente, montant ou devise différents", async () => {
    const { orangeDirect } = await chargerOrangeDirect();
    const verifier = (reponse) => orangeDirect.verifierPaiement({ id: REF, total_xof: TOTAL }, { rechercher: async () => reponse });
    expect(await verifier(reponseOrange())).toMatchObject({ etat: "succes", transactionId: TX1 });
    expect(await verifier(reponseOrange(TX1, "FAILED"))).toMatchObject({ etat: "echec" });
    expect(await verifier(reponseOrange(TX1, "REJECTED"))).toMatchObject({ etat: "echec" });
    expect(await verifier(reponseOrange(TX1, "PENDING"))).toMatchObject({ etat: "attente" });
    expect(await verifier(reponseOrange(TX1, "SUCCESS", 1))).toMatchObject({ etat: "incoherent" });
    expect(await verifier(reponseOrange(TX1, "SUCCESS", TOTAL, "USD"))).toMatchObject({ etat: "incoherent" });
    expect(await verifier(reponseOrange(TX1, "SUCCESS", TOTAL, "XOF", "autre-reference"))).toMatchObject({ etat: "incoherent" });
  });
});

test.describe("notification Orange : une commande n'est payée que par une confirmation exacte, une seule fois", () => {
  test("paiement réussi : 202, commande payée, à livrer, transaction mémorisée", async () => {
    const { orangeDirect } = await chargerOrangeDirect();
    const c = await contexte();
    const reponse = await orangeDirect.traiterNotification(requete(c.jeton, notification()), c.dependances(reponseOrange()));
    expect(reponse.status).toBe(202);
    expect(c.etat.commande).toMatchObject({ statut: "payee", livraison_statut: "a_livrer", transaction_fournisseur_id: TX1 });
    expect(c.etat.passagesEnPayee).toBe(1);
    expect(c.alertes).toHaveLength(0);
  });

  test("paiement refusé (FAILED) : 202, commande échouée, jamais payée", async () => {
    const { orangeDirect } = await chargerOrangeDirect();
    const c = await contexte();
    const reponse = await orangeDirect.traiterNotification(requete(c.jeton, notification(TX1, "FAILED")), c.dependances(reponseOrange(TX1, "FAILED")));
    expect(reponse.status).toBe(202);
    expect(c.etat.commande.statut).toBe("echouee");
    expect(c.etat.passagesEnPayee).toBe(0);
    expect(c.etat.commande.livraison_statut).toBeNull();
  });

  test("code expiré (EXPIRED) : commande échouée ; un SUCCESS exact reçu ensuite la paie UNE fois", async () => {
    const { orangeDirect } = await chargerOrangeDirect();
    const c = await contexte();
    await orangeDirect.traiterNotification(requete(c.jeton, notification(TX1, "EXPIRED")), c.dependances(reponseOrange(TX1, "EXPIRED")));
    expect(c.etat.commande.statut).toBe("echouee");
    const reponse = await orangeDirect.traiterNotification(requete(c.jeton, notification(TX1, "SUCCESS")), c.dependances(reponseOrange(TX1, "SUCCESS")));
    expect(reponse.status).toBe(202);
    expect(c.etat.commande).toMatchObject({ statut: "payee", livraison_statut: "a_livrer" });
    expect(c.etat.passagesEnPayee).toBe(1);
  });

  test("notification en double (même événement envoyé deux fois) : une seule mise à « payée »", async () => {
    const { orangeDirect } = await chargerOrangeDirect();
    const c = await contexte();
    const entetes = { "x-sonatel-idempotency-key": "evt-1" };
    expect((await orangeDirect.traiterNotification(requete(c.jeton, notification(), entetes), c.dependances(reponseOrange()))).status).toBe(202);
    const appelsAvant = c.appelsOrange.length;
    expect((await orangeDirect.traiterNotification(requete(c.jeton, notification(), entetes), c.dependances(reponseOrange()))).status).toBe(202);
    expect(c.appelsOrange.length).toBe(appelsAvant); // le doublon n'interroge même pas Orange
    expect(c.etat.passagesEnPayee).toBe(1);
    expect(c.etat.journal).toHaveLength(1);
  });

  test("même commande payée deux fois (autre transaction) : aucun second passage, paiement en double signalé", async () => {
    const { orangeDirect } = await chargerOrangeDirect();
    const c = await contexte();
    await orangeDirect.traiterNotification(requete(c.jeton, notification(TX1), { "x-sonatel-idempotency-key": "evt-1" }), c.dependances(reponseOrange(TX1)));
    const reponse = await orangeDirect.traiterNotification(requete(c.jeton, notification(TX2), { "x-sonatel-idempotency-key": "evt-2" }), c.dependances(reponseOrange(TX2)));
    expect(reponse.status).toBe(202);
    expect(c.etat.passagesEnPayee).toBe(1);
    expect(c.etat.commande.transaction_fournisseur_id).toBe(TX1);
    expect(c.etat.journal.find((l) => l.idempotency_key === "evt-2")?.status).toBe("DOUBLE_PAIEMENT");
    expect(c.alertes.some((a) => String(a[0]).includes("Paiement en double"))).toBe(true);
  });

  test("fausse authentification : jeton faux, absent ou d'une autre commande → 404, Orange jamais interrogé, commande intacte", async () => {
    const { orangeDirect } = await chargerOrangeDirect();
    const c = await contexte();
    for (const mauvais of ["jeton-invente", "", "A".repeat(43), null]) {
      const reponse = await orangeDirect.traiterNotification(requete(mauvais, notification()), c.dependances(reponseOrange()));
      expect(reponse.status, `jeton ${JSON.stringify(mauvais)}`).toBe(404);
    }
    expect(c.appelsOrange).toHaveLength(0);
    expect(c.etat.commande.statut).toBe("en_attente");
    expect(c.etat.journal).toHaveLength(0);
    expect(c.etat.passagesEnPayee).toBe(0);
  });

  test("commande sans jeton enregistré (empreinte absente) : toute notification est refusée", async () => {
    const { orangeDirect } = await chargerOrangeDirect();
    const c = await contexte();
    c.etat.commande.callback_token_hash = null;
    const reponse = await orangeDirect.traiterNotification(requete(c.jeton, notification()), c.dependances(reponseOrange()));
    expect(reponse.status).toBe(404);
    expect(c.etat.passagesEnPayee).toBe(0);
  });

  test("référence qui n'est pas un UUID ou commande inconnue : 404 sans toucher à Orange", async () => {
    const { orangeDirect } = await chargerOrangeDirect();
    const c = await contexte();
    expect((await orangeDirect.traiterNotification(requete(c.jeton, { ...notification(), reference: "pas-un-uuid" }), c.dependances(reponseOrange()))).status).toBe(404);
    expect((await orangeDirect.traiterNotification(requete(c.jeton, { ...notification(), reference: "11111111-1111-4111-8111-111111111111" }), c.dependances(reponseOrange()))).status).toBe(404);
    expect(c.appelsOrange).toHaveLength(0);
  });

  test("montant incorrect : Orange confirme un autre montant → aucune commande payée, alerte", async () => {
    const { orangeDirect } = await chargerOrangeDirect();
    const c = await contexte();
    const reponse = await orangeDirect.traiterNotification(requete(c.jeton, notification(TX1, "SUCCESS", 1)), c.dependances(reponseOrange(TX1, "SUCCESS", 1)));
    expect(reponse.status).toBe(202); // inutile qu'Orange la renvoie
    expect(c.etat.commande.statut).toBe("en_attente");
    expect(c.etat.passagesEnPayee).toBe(0);
    expect(c.alertes.some((a) => String(a[0]).includes("incohérente"))).toBe(true);
  });

  test("la notification ne décide pas seule : elle annonce SUCCESS pour le bon montant mais Orange dit PENDING → rien n'est payé, 503 pour réessayer", async () => {
    const { orangeDirect } = await chargerOrangeDirect();
    const c = await contexte();
    const reponse = await orangeDirect.traiterNotification(requete(c.jeton, notification(TX1, "SUCCESS")), c.dependances(reponseOrange(TX1, "PENDING")));
    expect(reponse.status).toBe(503);
    expect(c.etat.passagesEnPayee).toBe(0);
    expect(c.etat.journal).toHaveLength(0); // retiré : la relance d'Orange ne sera pas prise pour un doublon
  });

  test("mauvaise devise : confirmation en USD → aucune commande payée", async () => {
    const { orangeDirect } = await chargerOrangeDirect();
    const c = await contexte();
    await orangeDirect.traiterNotification(requete(c.jeton, notification(TX1, "SUCCESS", TOTAL, "USD")), c.dependances(reponseOrange(TX1, "SUCCESS", TOTAL, "USD")));
    expect(c.etat.passagesEnPayee).toBe(0);
    expect(c.etat.commande.statut).toBe("en_attente");
  });

  test("une commande déjà payée ne redevient jamais « échouée » (notification FAILED tardive)", async () => {
    const { orangeDirect } = await chargerOrangeDirect();
    const c = await contexte({ statut: "payee" });
    await orangeDirect.traiterNotification(requete(c.jeton, notification(TX2, "FAILED")), c.dependances(reponseOrange(TX2, "FAILED")));
    expect(c.etat.commande.statut).toBe("payee");
  });

  test("une commande remboursée ne repasse jamais « payée » (SUCCESS tardif)", async () => {
    const { orangeDirect } = await chargerOrangeDirect();
    const c = await contexte({ statut: "remboursee" });
    const reponse = await orangeDirect.traiterNotification(requete(c.jeton, notification(TX1)), c.dependances(reponseOrange(TX1)));
    expect(reponse.status).toBe(202);
    expect(c.etat.commande.statut).toBe("remboursee");
    expect(c.etat.passagesEnPayee).toBe(0);
  });

  test("un même transactionId ne peut payer qu'UNE commande (contrainte d'unicité) : aucune validation, alerte", async () => {
    const { orangeDirect } = await chargerOrangeDirect();
    const c = await contexte({ transactionsPrises: [TX1] });
    const reponse = await orangeDirect.traiterNotification(requete(c.jeton, notification(TX1)), c.dependances(reponseOrange(TX1)));
    expect(reponse.status).toBe(202);
    expect(c.etat.commande.statut).toBe("en_attente");
    expect(c.etat.passagesEnPayee).toBe(0);
    expect(c.alertes.some((a) => String(a[0]).includes("déjà utilisé"))).toBe(true);
  });

  test("Orange indisponible pendant la confirmation : 502 pour réessayer, rien n'est payé", async () => {
    const { orangeDirect } = await chargerOrangeDirect();
    const c = await contexte();
    const reponse = await orangeDirect.traiterNotification(requete(c.jeton, notification()), c.dependances(() => {
      throw new Error("Orange indisponible");
    }));
    expect(reponse.status).toBe(502);
    expect(c.etat.passagesEnPayee).toBe(0);
  });
});

test.describe("commandes : appliquerConfirmationCommande", () => {
  test("deux confirmations simultanées : une seule passe à « payée »", async () => {
    const { appliquerConfirmationCommande } = await chargerCommandes();
    const c = await contexte();
    const admin = { from: (t) => ({ ...c.dependances(null).admin.from(t) }) };
    const confirmation = { etat: "succes", raison: "ok" };
    const resultats = await Promise.all([
      appliquerConfirmationCommande(admin, { id: REF }, confirmation, TX1),
      appliquerConfirmationCommande(admin, { id: REF }, confirmation, TX1),
      appliquerConfirmationCommande(admin, { id: REF }, confirmation, TX1),
    ]);
    expect(resultats.filter((r) => r.resultat === "credite")).toHaveLength(1);
    expect(resultats.filter((r) => r.resultat === "deja_traite")).toHaveLength(2);
    expect(c.etat.passagesEnPayee).toBe(1);
  });
});

test.describe("hygiène : ni secret ni PIN dans la couche paiement", () => {
  test("aucun PIN, aucune clé ni valeur de secret dans src/lib/paiement ; les journaux n'impriment pas le jeton", async () => {
    const fs = require("fs");
    const path = require("path");
    const dossier = path.join(__dirname, "../../src/lib/paiement");
    for (const nom of fs.readdirSync(dossier)) {
      const source = fs.readFileSync(path.join(dossier, nom), "utf8");
      expect(source, nom).not.toMatch(/pinCode|PIN_MARCHAND|ORANGE_MONEY_PIN|encryptedPin/i);
      expect(source, nom).not.toMatch(/console\.(log|info|warn|error)\([^)]*(jeton|token|secret|callback_token)/i);
      expect(source, nom).not.toMatch(/(sk_(live|test)_[A-Za-z0-9]{8,}|-----BEGIN|eyJ[A-Za-z0-9_-]{20,})/);
    }
  });
});
