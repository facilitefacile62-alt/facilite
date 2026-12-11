const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Formule Gratuit du recruteur (décision du 11/12/2026) : le recruteur publie sans payer mais ne reçoit pas les candidatures dans Facilité.
 * Côté candidat : sur l'offre d'un tel recruteur (candidatures_dans_facilite === false), JAMAIS « Postuler via Facilité » ni formulaire, seulement le contact externe.
 * Champ absent ou true = comportement inchangé (offres importées, ancienne lecture, serveur pas encore à jour).
 */
const racine = path.join(__dirname, "../..");
const lire = (p) => fs.readFileSync(path.join(racine, p), "utf8").replace(/\r\n/g, "\n");
const offres = () => import("../../src/lib/offerContact.js");
const externe = () => import("../../src/lib/contactExterne.js");

const AVEC_EMAIL = { id: "o1", title: "Comptable", company: "Alpha", application_email: "rh@alpha.sn" };

test("champ absent ou true : rien ne change (« Postuler via Facilité », formulaire de Facilité)", async () => {
  const { resolveOfferAction, candidaturesFermeesDansFacilite } = await offres();
  for (const offre of [AVEC_EMAIL, { ...AVEC_EMAIL, candidatures_dans_facilite: true }, { ...AVEC_EMAIL, candidatures_dans_facilite: null }]) {
    expect(candidaturesFermeesDansFacilite(offre)).toBe(false);
    const a = resolveOfferAction(offre);
    expect(a.type).toBe("email");
    expect(a.url).toBeNull(); // url nulle = formulaire de candidature de Facilité
    expect(a.label).toBe("Postuler via Facilité");
  }
  expect(resolveOfferAction({ id: "o2", title: "Sans contact" }).type).toBe("internal");
});

test("recruteur gratuit + e-mail : le bouton devient « Écrire par e-mail » (lien mailto), plus aucun formulaire de Facilité", async () => {
  const { resolveOfferAction, candidaturesFermeesDansFacilite } = await offres();
  const offre = { ...AVEC_EMAIL, candidatures_dans_facilite: false };
  expect(candidaturesFermeesDansFacilite(offre)).toBe(true);
  const a = resolveOfferAction(offre);
  expect(a.type).toBe("email");
  expect(a.url).toMatch(/^mailto:rh@alpha\.sn\?subject=/);
  expect(a.label).toBe("Écrire par e-mail");
  expect(a.label).not.toContain("Facilité");
});

test("recruteur gratuit + e-mail de contact seul, WhatsApp seul, lien seul : toujours un contact externe, jamais Facilité", async () => {
  const { resolveOfferAction } = await offres();
  const contactSeul = resolveOfferAction({ id: "o3", title: "Chauffeur", contact_email: "contact@beta.sn", candidatures_dans_facilite: false });
  expect(contactSeul.url).toMatch(/^mailto:contact@beta\.sn/);
  const wa = resolveOfferAction({ id: "o4", title: "Vendeuse", application_url: "https://wa.me/221771234567", candidatures_dans_facilite: false });
  expect(wa.type).toBe("whatsapp");
  expect(wa.url).toContain("wa.me/221771234567");
  const lien = resolveOfferAction({ id: "o5", title: "Gardien", external_link: "https://www.gamma.sn/recrutement", candidatures_dans_facilite: false });
  expect(lien.type).toBe("external");
  expect(lien.url).toBe("https://www.gamma.sn/recrutement");
  for (const a of [contactSeul, wa, lien]) expect(a.label).not.toContain("via Facilité");
});

test("recruteur gratuit sans aucun contact : « Contact non renseigné », bouton indisponible (jamais le formulaire)", async () => {
  const { resolveOfferAction, LIBELLE_CONTACT_NON_RENSEIGNE } = await offres();
  const a = resolveOfferAction({ id: "o6", title: "Sans contact", candidatures_dans_facilite: false });
  expect(a.type).toBe("aucun");
  expect(a.url).toBeNull();
  expect(a.indisponible).toBe(true);
  expect(a.label).toBe(LIBELLE_CONTACT_NON_RENSEIGNE);
});

test("JobPosting.directApply : faux dès que l'offre est fermée aux candidatures dans Facilité", async () => {
  const { candidatureDansFacilite } = await externe();
  expect(candidatureDansFacilite(AVEC_EMAIL)).toBe(true);
  expect(candidatureDansFacilite({ ...AVEC_EMAIL, candidatures_dans_facilite: false })).toBe(false);
});

test("site : la fenêtre de candidature, la fiche et l'accueil appliquent la règle ; le texte montré au candidat ne parle ni de formule ni de prix", () => {
  const modal = lire("src/components/ApplyModal.jsx");
  expect(modal).toContain("candidaturesFermeesDansFacilite(job)");
  expect(modal.indexOf("candidaturesFermeesDansFacilite(job)")).toBeGreaterThan(modal.indexOf("if (!isOpen || !job) return null;"));
  expect(lire("src/components/OffreApplySection.jsx")).toContain("candidaturesFermeesDansFacilite(offer) && !expiree");
  expect(lire("src/app/HomeClient.jsx")).toContain("candidaturesFermeesDansFacilite(job) && action.url");
  const panneau = lire("src/components/ContactExterneSeul.jsx");
  const visible = panneau.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
  for (const interdit of ["Essentiel", "FCFA", "formule", "Gratuit", "payer", "payant"]) expect(visible.replace("Ne payez jamais", ""), interdit).not.toContain(interdit);
});

// ---------------------------------------------------------------------------------------------------------------------------------------------
// APPLICATION (iPhone et Android : même règle que le site)
// ---------------------------------------------------------------------------------------------------------------------------------------------
const app = () => import("../../mobile/src/lib/actionOffre.ts");

test("app : champ absent ou true = inchangé (feuille « Candidature Rapide », « Postuler via Facilité »)", async () => {
  const { resoudreActionOffre } = await app();
  for (const extra of [{}, { candidaturesDansFacilite: true }, { candidaturesDansFacilite: null }]) {
    const a = resoudreActionOffre({ titre: "Comptable", applicationEmail: "rh@alpha.sn", ...extra });
    expect(a.type).toBe("facilite");
    expect(a.libelle).toBe("Postuler via Facilité");
  }
});

test("app : recruteur gratuit → e-mail, WhatsApp ou lien ; jamais la feuille de candidature de Facilité", async () => {
  const { resoudreActionOffre } = await app();
  const mail = resoudreActionOffre({ titre: "Comptable", applicationEmail: "rh@alpha.sn", candidaturesDansFacilite: false });
  expect(mail.type).toBe("courriel");
  expect(mail.url).toMatch(/^mailto:rh@alpha\.sn\?subject=/);
  expect(mail.libelle).toBe("Écrire par e-mail");
  const contact = resoudreActionOffre({ titre: "Chauffeur", contactEmail: "contact@beta.sn", candidaturesDansFacilite: false });
  expect(contact.type).toBe("courriel");
  const wa = resoudreActionOffre({ titre: "Vendeuse", applicationUrl: "https://wa.me/221771234567", candidaturesDansFacilite: false });
  expect(wa.type).toBe("whatsapp");
  const lien = resoudreActionOffre({ titre: "Gardien", externalLink: "https://www.gamma.sn/recrutement", candidaturesDansFacilite: false });
  expect(lien.type).toBe("externe");
  for (const a of [mail, contact, wa, lien]) expect(a.libelle).not.toContain("via Facilité");
});

test("app : recruteur gratuit sans aucun contact → « Contact non renseigné », bouton indisponible, jamais d'ouverture de lien vide", async () => {
  const { resoudreActionOffre } = await app();
  const a = resoudreActionOffre({ titre: "Sans contact", candidaturesDansFacilite: false });
  expect(a.type).toBe("aucun");
  expect(a.libelle).toBe("Contact non renseigné");
  const carte = lire("mobile/src/components/CarteOffre.tsx");
  expect(carte).toContain("if (action.type === 'aucun') return;");
  expect(carte).toContain("disabled={expiree || postulee || action.type === 'aucun'}");
  expect(lire("mobile/src/app/offre/[id].tsx")).toContain("disabled={postulee || action?.type === 'aucun'}");
});

test("app : AUCUN prix, AUCUN paiement, AUCUN lien vers les formules dans ce que voit le candidat (règles d'Apple sur les achats)", () => {
  for (const f of ["mobile/src/lib/actionOffre.ts", "mobile/src/components/CarteOffre.tsx", "mobile/src/app/offre/[id].tsx"]) {
    const visible = lire(f).replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter((l) => !l.trim().startsWith("//")).join("\n"); // texte réel : commentaires écartés
    for (const interdit of ["Essentiel", "FCFA", "devenir-recruteur", "formule", "Passez à", "Orange Money"]) expect(visible, f + " : " + interdit).not.toContain(interdit);
  }
});

test("site : le compteur « personnes ont postulé » disparaît de l'offre d'un recruteur Gratuit (aucune candidature n'arrive dans Facilité)", () => {
  const src = lire("src/components/SocialShareButtons.jsx");
  expect(src).toContain("candidaturesFermeesDansFacilite");
  const i = src.indexOf("{!candidaturesFermeesDansFacilite(offer) && (");
  expect(i).toBeGreaterThan(-1);
  expect(src.slice(i, i + 700)).toContain("personne a postulé");
});

test("app : le compteur de candidats disparaît de la fiche et de la carte d'une offre de recruteur Gratuit (même règle que le site)", () => {
  const fiche = lire("mobile/src/app/offre/[id].tsx");
  const i = fiche.indexOf("{offre.candidaturesDansFacilite !== false && (");
  expect(i).toBeGreaterThan(-1);
  expect(fiche.slice(i, i + 400)).toContain("Candidats");
  const carte = lire("mobile/src/components/CarteOffre.tsx");
  const j = carte.indexOf("{offre.candidaturesDansFacilite !== false && (");
  expect(j).toBeGreaterThan(-1);
  expect(carte.slice(j, j + 600)).toContain("personne a postulé");
});
