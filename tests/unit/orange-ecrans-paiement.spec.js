const { test, expect, devices } = require("@playwright/test");
const { monterPage, ORIGINE } = require("../helpers/pageCliente");

/**
 * Écrans après paiement, joués dans un vrai navigateur (ordinateur et téléphone) avec les vraies pages et une API simulée : retour de
 * Max it, page rouverte, succès, confirmation en cours, annulation. Règle : jamais de bouton de paiement après un paiement comme si rien
 * ne s'était passé.
 */
const APPAREILS = {
  ordinateur: { viewport: { width: 1280, height: 800 } },
  téléphone: { userAgent: devices["iPhone 13"].userAgent, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
};
const AUTH = { user: { id: "u1" }, session: { access_token: "jeton-de-test" } };
const boutique = (solde = 80) => ({ boutiques: [{ id: "b1" }], taux: { cout_jeton_fcfa: 100, jetons_requis_premium_an: 50 }, solde, premium: null });
const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const LIENS = { deepLinkMaxit: "https://sugu.orange-sonatel.com/mp/1", deepLinkOm: "https://sugu.orange-sonatel.com/mp/2", qrCodeBase64: PIXEL, qrId: "QR", validForSeconds: 300 };
const AUCUN = { json: { status: "aucune" } };

const boutonPaiement = (page) => page.getByRole("button", { name: /Payer|Générer mon QR/ });
const sansPaiementPossible = async (page) => {
  await expect(boutonPaiement(page)).toHaveCount(0);
  await expect(page.getByTestId("qr-paiement")).toHaveCount(0);
  await expect(page.getByTestId("ouvrir-maxit")).toHaveCount(0);
};

/** Ouvre une page dans un contexte neuf ; `reponses` est modifiable en cours de test. */
async function ouvrir(browser, appareil, { page: module_, chemin, etat, reponses }) {
  const contexte = await browser.newContext(APPAREILS[appareil]);
  const monte = await monterPage(contexte, {
    page: module_,
    chemin,
    etat,
    api: (url, methode) => reponses(url, methode),
  });
  return { ...monte, fermer: () => contexte.close() };
}

for (const appareil of Object.keys(APPAREILS)) {
  test.describe(`jetons sur ${appareil}`, () => {
    const PAGE = "@/app/premium/PremiumClient";

    test("retour de Max it : « confirmation en cours » sans bouton, puis « Paiement validé » tout seul, puis nouvel achat", async ({ browser }) => {
      let statut = { status: "pending", transactionId: "C1", paiementAnnonce: true };
      const m = await ouvrir(browser, appareil, {
        page: PAGE,
        chemin: "/premium?statut=succes&commande=C1",
        etat: { auth: AUTH, donnees: boutique(80) },
        reponses: (url) => (url.searchParams.get("transactionId") === "C1" ? { json: statut } : AUCUN),
      });
      const { page } = m;
      await expect(page.getByTestId("paiement-a-confirmer")).toContainText("Paiement en cours de confirmation");
      await expect(page.getByTestId("paiement-a-confirmer")).toContainText("Ne payez pas une deuxième fois");
      await sansPaiementPossible(page);

      statut = { status: "success", transactionId: "C1", jetons: 10, solde: 80 };
      await page.clock.runFor(4100);
      const succes = page.getByTestId("paiement-valide");
      await expect(succes).toContainText("Paiement validé ✓");
      await expect(succes).toContainText("Vos 10 jetons ont été ajoutés. Nouveau solde : 80 jetons.");
      await expect(succes.getByRole("button", { name: "Acheter d'autres jetons" })).toBeVisible();
      await expect(succes.getByRole("link", { name: "Aller à l'accueil" })).toHaveAttribute("href", "/");
      await expect(succes.getByRole("button", { name: "Activer Premium" })).toBeVisible();
      await sansPaiementPossible(page);

      await succes.getByRole("button", { name: "Acheter d'autres jetons" }).click();
      await expect(boutonPaiement(page)).toBeVisible();
      await expect(page.getByTestId("paiement-valide")).toHaveCount(0);
      expect(page.url()).toBe(`${ORIGINE}/premium`);
      expect(m.erreurs).toEqual([]);
      await m.fermer();
    });

    test("paiement depuis le QR : le QR et les boutons disparaissent, « Activer Premium » fonctionne", async ({ browser }) => {
      let statut = { status: "pending", transactionId: "C2" };
      const m = await ouvrir(browser, appareil, {
        page: PAGE,
        chemin: "/premium",
        etat: { auth: AUTH, donnees: boutique(70) },
        reponses: (url, methode) => {
          if (methode === "POST") return { json: { ...LIENS, transactionId: "C2", quantiteJetons: 10, montantXof: 10 } };
          return url.searchParams.get("transactionId") === "C2" ? { json: statut } : AUCUN;
        },
      });
      const { page } = m;
      await boutonPaiement(page).click();
      await expect(page.getByTestId("qr-paiement")).toBeVisible();
      statut = { status: "success", transactionId: "C2", jetons: 10, solde: 80 };
      await page.evaluate(() => (window.__etat.donnees.solde = 80)); // la base porte aussi le nouveau solde
      await page.clock.runFor(4100);
      await expect(page.getByTestId("paiement-valide")).toContainText("Vos 10 jetons ont été ajoutés. Nouveau solde : 80 jetons.");
      await sansPaiementPossible(page);
      await page.getByRole("button", { name: "Activer Premium" }).click();
      await expect(page.getByTestId("paiement-valide")).toContainText("Premium Locaux est actif.");
      await expect(page.getByRole("button", { name: "Activer Premium" })).toHaveCount(0);
      expect(m.erreurs).toEqual([]);
      await m.fermer();
    });

    test("page rouverte sans retour d'Orange : succès récent, paiement annoncé, ou simple mise en garde", async ({ browser }) => {
      const cas = async (recent, attendu) => {
        const m = await ouvrir(browser, appareil, {
          page: PAGE,
          chemin: "/premium",
          etat: { auth: AUTH, donnees: boutique(30) },
          reponses: (url) => (url.searchParams.get("recent") === "1" ? { json: recent } : { json: recent }),
        });
        await attendu(m.page);
        expect(m.erreurs).toEqual([]);
        await m.fermer();
      };
      await cas({ status: "success", transactionId: "C3", jetons: 10, solde: 30 }, async (page) => {
        await expect(page.getByTestId("paiement-valide")).toContainText("Nouveau solde : 30 jetons.");
        await expect(page.getByRole("button", { name: "Activer Premium" })).toHaveCount(0); // 30 < 50
        await sansPaiementPossible(page);
      });
      await cas({ status: "pending", transactionId: "C4", paiementAnnonce: true }, async (page) => {
        await expect(page.getByTestId("paiement-a-confirmer")).toBeVisible();
        await sansPaiementPossible(page);
      });
      await cas({ status: "pending", transactionId: "C5", paiementAnnonce: false }, async (page) => {
        await expect(page.getByText("Vous venez de payer ? Ne payez pas une deuxième fois")).toBeVisible();
        await expect(boutonPaiement(page)).toBeVisible();
      });
      await cas({ status: "aucune" }, async (page) => {
        await expect(boutonPaiement(page)).toBeVisible();
        await expect(page.getByTestId("paiement-a-confirmer")).toHaveCount(0);
        await expect(page.getByText("Vous venez de payer ?")).toHaveCount(0);
      });
    });

    test("annulation dans Max it : « Paiement annulé », on peut recommencer ; si Orange a annoncé un paiement, on attend", async ({ browser }) => {
      for (const [annonce, attendu] of [
        [false, "annule"],
        [true, "attente"],
      ]) {
        const m = await ouvrir(browser, appareil, {
          page: PAGE,
          chemin: "/premium?statut=annule&commande=C6",
          etat: { auth: AUTH, donnees: boutique() },
          reponses: () => ({ json: { status: "pending", transactionId: "C6", paiementAnnonce: annonce } }),
        });
        if (attendu === "annule") {
          await expect(m.page.getByText("Paiement annulé. Aucun montant n'a été débité.")).toBeVisible();
          await expect(boutonPaiement(m.page)).toBeVisible();
        } else {
          await expect(m.page.getByTestId("paiement-a-confirmer")).toBeVisible();
          await sansPaiementPossible(m.page);
        }
        await m.fermer();
      }
    });

    test("confirmation très longue : on arrête de redemander après 10 minutes, avec « Vérifier à nouveau »", async ({ browser }) => {
      const m = await ouvrir(browser, appareil, {
        page: PAGE,
        chemin: "/premium?statut=succes&commande=C7",
        etat: { auth: AUTH, donnees: boutique() },
        reponses: () => ({ json: { status: "pending", transactionId: "C7", paiementAnnonce: true } }),
      });
      await expect(m.page.getByTestId("paiement-a-confirmer")).toBeVisible();
      await m.page.clock.runFor(11 * 60_000);
      await expect(m.page.getByTestId("paiement-a-confirmer")).toContainText("plus de temps que prévu");
      await expect(m.page.getByRole("button", { name: "Vérifier à nouveau" })).toBeVisible();
      await sansPaiementPossible(m.page);
      await m.fermer();
    });
  });

  test.describe(`formation CV sur ${appareil}`, () => {
    const PAGE = "@/app/formation-redaction-cv/FormationRedactionCvClient";
    const attente = (champs = {}) => ({ status: "pending", prixXof: 10, ...champs });

    test("compte de test : 10 FCFA ; retour de Max it, confirmation, « Paiement validé » et « Commencer la formation »", async ({ browser }) => {
      let statut = attente({ paiementAnnonce: true });
      const m = await ouvrir(browser, appareil, {
        page: PAGE,
        chemin: "/formation-redaction-cv?statut=succes&commande=I1",
        etat: { auth: AUTH, inscription: { id: "I1", paye: false, provider_reference: "QR" } },
        reponses: () => ({ json: statut }),
      });
      const { page } = m;
      await expect(page.getByTestId("paiement-a-confirmer")).toContainText("Ne payez pas une deuxième fois");
      await sansPaiementPossible(page);
      statut = { status: "success", certifie: false, payeLe: new Date().toISOString(), prixXof: 10 };
      await page.clock.runFor(4100);
      const succes = page.getByTestId("paiement-valide");
      await expect(succes).toContainText("Paiement validé ✓");
      await expect(succes).toContainText("Vous êtes inscrit à la formation Rédaction de CV.");
      await expect(succes.getByRole("link", { name: "Commencer la formation" })).toHaveAttribute("href", "/formation-redaction-cv/modules");
      await expect(succes.getByRole("link", { name: "Aller à l'accueil" })).toHaveAttribute("href", "/");
      await sansPaiementPossible(page);
      expect(m.erreurs).toEqual([]);
      await m.fermer();
    });

    test("prix affiché : 10 FCFA (test) ou 15 000 FCFA (autres comptes)", async ({ browser }) => {
      for (const [prixXof, texte, test_] of [
        [10, /10 FCFA/, true],
        [15000, /15\s000 FCFA/, false],
      ]) {
        const m = await ouvrir(browser, appareil, {
          page: PAGE,
          chemin: "/formation-redaction-cv",
          etat: { auth: AUTH, inscription: null },
          reponses: () => ({ json: { status: "pending", prixXof } }),
        });
        await expect(m.page.getByText("Accès permanent", { exact: true }).locator("..")).toContainText(texte);
        await expect(m.page.getByText("Prix de test, pour votre compte seulement.")).toHaveCount(test_ ? 1 : 0);
        await expect(boutonPaiement(m.page)).toBeVisible();
        if (appareil === "ordinateur") await expect(boutonPaiement(m.page)).toContainText(texte);
        await m.fermer();
      }
    });

    test("paiement depuis le QR : 10 FCFA sous le QR, puis écran de succès sans QR", async ({ browser }) => {
      let statut = attente();
      const m = await ouvrir(browser, appareil, {
        page: PAGE,
        chemin: "/formation-redaction-cv",
        etat: { auth: AUTH, inscription: null },
        reponses: (url, methode) => ({ json: methode === "POST" ? { ...LIENS, inscriptionId: "I2", montantXof: 10 } : statut }),
      });
      const { page } = m;
      await boutonPaiement(page).click();
      await expect(page.getByTestId("qr-paiement")).toBeVisible();
      await expect(page.getByText("10 FCFA", { exact: true }).first()).toBeVisible();
      statut = { status: "success", certifie: false, payeLe: new Date().toISOString(), prixXof: 10 };
      await page.clock.runFor(4100);
      await expect(page.getByTestId("paiement-valide")).toContainText("Vous êtes inscrit");
      await sansPaiementPossible(page);
      await m.fermer();
    });

    test("page rouverte avec un paiement annoncé, ou nouveau QR refusé par le serveur : « confirmation en cours », sans bouton", async ({ browser }) => {
      for (const serveurRefuse of [false, true]) {
        const m = await ouvrir(browser, appareil, {
          page: PAGE,
          chemin: "/formation-redaction-cv",
          etat: { auth: AUTH, inscription: { id: "I3", paye: false, provider_reference: "QR" } },
          reponses: (url, methode) =>
            methode === "POST"
              ? { status: 409, json: { error: "Un paiement est en cours de confirmation.", enConfirmation: true } }
              : { json: attente({ paiementAnnonce: !serveurRefuse }) },
        });
        if (serveurRefuse) await boutonPaiement(m.page).click();
        await expect(m.page.getByTestId("paiement-a-confirmer")).toBeVisible();
        await sansPaiementPossible(m.page);
        await m.fermer();
      }
    });

    // Entrée dans la formation : un inscrit ne revoit ni la page d'achat ni « Paiement validé ».
    const MODULES = "/formation-redaction-cv/modules";
    const navigations = (page) => page.evaluate(() => window.__navigations || []);
    const entreDansLaFormation = async (page) => {
      await expect.poll(() => navigations(page)).toEqual([["replace", MODULES]]);
      await expect(page.getByTestId("paiement-valide")).toHaveCount(0);
      await sansPaiementPossible(page);
    };
    const inscrit = (payeLe) => ({ id: "I4", paye: true, paye_le: payeLe, certifie: false });
    const reussi = (payeLe) => ({ status: "success", certifie: false, payeLe, prixXof: 10 });
    const ILYALONGTEMPS = "2026-01-02T10:00:00Z";

    test("déjà inscrit : lien rouvert, autre appareil, ancien lien de retour ou serveur en panne → directement dans la formation", async ({ browser }) => {
      for (const [chemin, payeLe, reponse] of [
        ["/formation-redaction-cv", ILYALONGTEMPS, { json: reussi(ILYALONGTEMPS) }],
        ["/formation-redaction-cv", new Date().toISOString(), { json: reussi(new Date().toISOString()) }], // payé à l'instant, sur un autre appareil
        ["/formation-redaction-cv?statut=succes&commande=I4", ILYALONGTEMPS, { json: reussi(ILYALONGTEMPS) }],
        ["/formation-redaction-cv?statut=annule&commande=I4", ILYALONGTEMPS, { json: reussi(ILYALONGTEMPS) }],
        ["/formation-redaction-cv", ILYALONGTEMPS, { status: 500, json: { error: "panne" } }],
      ]) {
        const m = await ouvrir(browser, appareil, { page: PAGE, chemin, etat: { auth: AUTH, inscription: inscrit(payeLe) }, reponses: () => reponse });
        await entreDansLaFormation(m.page);
        expect(m.erreurs).toEqual([]);
        await m.fermer();
      }
    });

    test("retour de Max it : « Paiement validé » une seule fois ; page rechargée → formation", async ({ browser }) => {
      const payeLe = new Date().toISOString();
      const m = await ouvrir(browser, appareil, {
        page: PAGE,
        chemin: "/formation-redaction-cv?statut=succes&commande=I4",
        etat: { auth: AUTH, inscription: inscrit(payeLe) },
        reponses: () => ({ json: reussi(payeLe) }),
      });
      await expect(m.page.getByTestId("paiement-valide")).toContainText("Vous êtes inscrit");
      await expect(m.page.getByRole("link", { name: "Commencer la formation" })).toHaveAttribute("href", MODULES);
      expect(await navigations(m.page)).toEqual([]);
      await m.page.reload();
      await entreDansLaFormation(m.page);
      await m.fermer();
    });

    for (const [cas, rechargeAvantSucces] of [["QR resté à l'écran", false], ["onglet rechargé sans retour d'Orange", true]]) {
      test(`achat lancé ici, ${cas} : « Paiement validé » une fois, puis formation au rechargement`, async ({ browser }) => {
        let statut = attente();
        const etat = { auth: AUTH, inscription: null };
        const m = await ouvrir(browser, appareil, {
          page: PAGE,
          chemin: "/formation-redaction-cv",
          etat,
          reponses: (url, methode) => ({ json: methode === "POST" ? { ...LIENS, inscriptionId: "I4", montantXof: 10 } : statut }),
        });
        await boutonPaiement(m.page).click();
        await expect(m.page.getByTestId("qr-paiement")).toBeVisible();
        const payeLe = new Date().toISOString();
        statut = reussi(payeLe);
        etat.inscription = inscrit(payeLe);
        if (rechargeAvantSucces) await m.page.reload();
        else await m.page.clock.runFor(4100);
        await expect(m.page.getByTestId("paiement-valide")).toContainText("Vous êtes inscrit");
        expect(await navigations(m.page)).toEqual([]);
        await m.page.reload();
        await entreDansLaFormation(m.page);
        await m.fermer();
      });
    }

    for (const [cas, annonce] of [["Orange a annoncé le paiement", true], ["Orange n'a encore rien annoncé", false]]) {
      test(`pas encore confirmé (${cas}) : aucune entrée dans la formation, même après rechargement ; puis « Paiement validé »`, async ({ browser }) => {
        let statut = attente({ paiementAnnonce: annonce });
        const etat = { auth: AUTH, inscription: { id: "I6", paye: false, provider_reference: "QR" } };
        const m = await ouvrir(browser, appareil, { page: PAGE, chemin: "/formation-redaction-cv?statut=succes&commande=I6", etat, reponses: () => ({ json: statut }) });
        const enAttente = async () => {
          await expect(m.page.getByTestId("paiement-a-confirmer")).toBeVisible();
          await m.page.clock.runFor(12000);
          expect(await navigations(m.page)).toEqual([]);
          await expect(m.page.getByTestId("paiement-valide")).toHaveCount(0);
          await sansPaiementPossible(m.page);
        };
        await enAttente();
        await m.page.reload();
        await enAttente();
        const payeLe = new Date().toISOString();
        statut = reussi(payeLe);
        etat.inscription = inscrit(payeLe);
        await m.page.clock.runFor(4100);
        await expect(m.page.getByTestId("paiement-valide")).toContainText("Vous êtes inscrit");
        expect(await navigations(m.page)).toEqual([]);
        await m.fermer();
      });
    }

    test("compte non inscrit : la page d'achat reste, aucune entrée forcée", async ({ browser }) => {
      for (const inscription of [null, { id: "I5", paye: false, provider_reference: null }]) {
        const m = await ouvrir(browser, appareil, {
          page: PAGE,
          chemin: "/formation-redaction-cv",
          etat: { auth: AUTH, inscription },
          reponses: () => ({ json: attente() }),
        });
        await expect(boutonPaiement(m.page)).toBeVisible();
        expect(await navigations(m.page)).toEqual([]);
        await m.fermer();
      }
    });

    test("page des modules : un inscrit revient vers la liste des formations, pas vers la page d'achat (pas de boucle)", async ({ browser }) => {
      for (const [inscription, lien, certifie] of [
        [{ paye: true, certifie: true }, "/formations", true],
        [{ paye: true, certifie: false }, "/formations", false],
        [null, "/formation-redaction-cv", false],
      ]) {
        const m = await ouvrir(browser, appareil, {
          page: "@/app/formation-redaction-cv/modules/ModulesFormationCvClient",
          chemin: MODULES,
          etat: { auth: AUTH, inscription, modules: [{ id: "m1", titre: "Structure du CV", ordre: 1 }] },
          reponses: () => ({ json: {} }),
        });
        await expect(m.page.getByRole("heading", { name: "Structure du CV" })).toBeVisible();
        await expect(m.page.locator("a", { hasText: /^Formation/ })).toHaveAttribute("href", lien);
        await expect(m.page.getByText("Vous êtes certifié « Rédacteur CV ».")).toHaveCount(certifie ? 1 : 0);
        expect(m.erreurs).toEqual([]);
        await m.fermer();
      }
    });
  });
}
