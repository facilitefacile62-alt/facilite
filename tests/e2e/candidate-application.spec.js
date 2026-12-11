const { test, expect } = require("@playwright/test");
const path = require("node:path");

/**
 * Parcours candidat complet : connexion -> vitrine recruteur publique ->
 * ouverture d'une affiche -> vérification d'éligibilité -> candidature.
 *
 * Nécessite les données créées par `supabase/seed.sql` (recruteur de démo
 * "SeneTech Solutions" + ses offres actives) et un compte candidat de test.
 * Les deux sont surchargeables via variables d'environnement pour pouvoir
 * lancer ce test contre n'importe quel environnement (staging, autre projet
 * Supabase...) sans modifier le code.
 *
 * Note sur "L'Examinateur" (cahier des charges initial) : aucun module de ce
 * nom n'existe dans l'application. Le plus proche fonctionnellement est soit
 * la vérification d'éligibilité (niveau d'étude requis vs profil du
 * candidat, qui active/désactive le bouton "Postuler"), soit le "Diagnostic
 * CV" de la page d'accueil (`DiagnosticModal`, sans rapport avec le parcours
 * vitrine -> candidature). Ce test couvre le premier, qui fait réellement
 * partie de ce parcours.
 */

const CANDIDATE_EMAIL = process.env.E2E_CANDIDATE_EMAIL || "e2e-test-candidate@facilite-demo.local";
const CANDIDATE_PASSWORD = process.env.E2E_CANDIDATE_PASSWORD || "FaciliteE2ETest2026!";
// "SeneTech Solutions", créé par supabase/seed.sql.
const RECRUITER_ID = process.env.E2E_RECRUITER_ID || "00000000-0000-4000-a000-000000000001";

const TEST_CV_PATH = path.join(__dirname, "fixtures", "test-cv.pdf");

test.describe("Parcours candidat : vitrine recruteur -> candidature", () => {
  test("connexion, consultation d'une offre, vérification d'éligibilité et candidature", async ({ page }) => {
    // 1. Connexion du candidat de test.
    await page.goto("/login");
    await page.getByPlaceholder("nom@exemple.com").fill(CANDIDATE_EMAIL);
    await page.getByRole("button", { name: "Continuer avec l'e-mail" }).click();
    await page.getByPlaceholder("Saisissez votre mot de passe").fill(CANDIDATE_PASSWORD);
    await page.getByRole("button", { name: "Se connecter" }).click();

    // Connexion réussie : src/app/login/page.js redirige via
    // window.location.replace() après un délai fixe de 500ms (setTimeout).
    // Attendre précisément l'URL finale /messagerie, puis l'état "réseau
    // inactif", évite une course avec ce setTimeout qui écraserait sinon la
    // navigation suivante en plein vol.
    await page.waitForURL("**/messagerie", { timeout: 20_000 });
    await page.waitForLoadState("networkidle");

    // 2. Navigation vers la vitrine publique du recruteur.
    await page.goto(`/recruteurs/${RECRUITER_ID}`);
    await expect(page.getByRole("heading", { name: "SeneTech Solutions" })).toBeVisible();

    // 3. Ouverture d'une affiche d'emploi depuis la galerie.
    const offerCard = page.getByRole("button", { name: /Développeur Full-Stack/ });
    await expect(offerCard).toBeVisible();
    await offerCard.click();

    const applyButton = page.getByRole("button", { name: /Postuler à cette offre|Offre clôturée|Niveau insuffisant/ });
    await expect(applyButton).toBeVisible();

    // 4. Vérification d'éligibilité (le plus proche fonctionnel de
    // "L'Examinateur" dans cette application — voir note en tête de fichier) :
    // le bouton doit être activé et libellé "Postuler à cette offre" pour
    // que la candidature soit possible. Le candidat de test a
    // education_level='Master' >= 'Licence' requis par cette offre.
    await expect(applyButton).toHaveText("Postuler à cette offre");
    await expect(applyButton).toBeEnabled();
    await applyButton.click();

    // 5. Formulaire de candidature (ApplyModal — le plus proche de "style
    // Gmail" dans cette application : objet implicite via le titre, corps de
    // message, pièce jointe CV, bouton d'envoi).
    await expect(page.getByRole("heading", { name: "Candidature Rapide" })).toBeVisible();

    await page.getByPlaceholder("Parlez-nous brièvement de vos motivations ou ajoutez un message à l'attention du recruteur...")
      .fill("Candidature automatisée par le test E2E Playwright — merci de ne pas en tenir compte.");

    // Sélectionne explicitement "Importer un nouveau CV" : ce compte de test
    // partagé accumule des brouillons (resumes sans file_url) au fil des
    // autres suites E2E de cette session (creer-cv -> PricingModal), ce qui
    // change le choix par défaut de la modale ("CV déjà enregistré") et fait
    // échouer la candidature si on ne le force pas explicitement ici.
    // Sélecteur scopé à la modale (#apply-modal-overlay) : le widget
    // assistant IA, toujours monté en arrière-plan, a aussi son propre
    // input[type="file"] caché.
    const importRadio = page.locator('#apply-modal-overlay input[type="radio"][value="new"]');
    // Le radio n'existe que si des CV existants ont eu le temps de charger
    // (resumes.length > 0) ; attend son apparition sans échouer si le compte
    // n'en a réellement aucun (cas nominal du test, cvChoice="new" par défaut).
    await importRadio.waitFor({ state: "visible", timeout: 5_000 }).catch(() => {});
    if (await importRadio.count() > 0) {
      await importRadio.click({ force: true });
    }
    await page.locator('#apply-modal-overlay input[type="file"]').setInputFiles(TEST_CV_PATH);

    await page.getByRole("button", { name: "Envoyer ma candidature" }).click();

    // 6. Soumission réussie. Libellé exact de ApplyModal.jsx ("Candidature
    // Envoyée !") — corrigé le 2026-08-08, le test attendait un texte
    // obsolète ("Candidature transmise !") alors que l'API répondait déjà
    // 200 avec succès (vérifié par capture réseau directe).
    // 11/12/2026 : si l'e-mail au recruteur n'est pas parti (clé Resend absente ou factice en test), l'écran dit « Candidature enregistrée » au lieu de
    // « succès » — dans les deux cas la candidature est bien créée.
    await expect(page.getByText(/Candidature Envoyée !|Candidature enregistrée/)).toBeVisible({ timeout: 30_000 });
  });
});
