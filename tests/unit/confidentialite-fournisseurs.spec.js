const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Décision du 11/12/2026 : la page /confidentialite doit être EXACTE par rapport au code. Elle disait « Groq et DeepSeek : modèles de secours »,
 * attribuait à OpenAI des fonctions qui passent par DeepSeek et ne citait jamais la Chine. La liste des prestataires vit maintenant dans un registre
 * (src/lib/fournisseursDonnees.js) lu par la page ET par ce test, qui compare le registre avec ce que le code appelle vraiment :
 *  - toute clé d'API / jeton / secret, tout nom d'hôte du code doit être déclaré (ou classé « interne » / « simple lien » ci-dessous) ;
 *  - toute entrée du registre doit encore avoir une trace dans le code ;
 *  - l'ensemble des routes qui envoient des données à DeepSeek, à Groq et à OpenAI est figé : en ajouter une oblige à relire la page.
 */
const racine = path.join(__dirname, "../..");
const SRC = path.join(racine, "src");
const registre = () => import("../../src/lib/fournisseursDonnees.js");

function fichiers(dossier) {
  const sortie = [];
  for (const e of fs.readdirSync(dossier, { withFileTypes: true })) {
    const p = path.join(dossier, e.name);
    if (e.isDirectory()) sortie.push(...fichiers(p));
    else if (/\.(js|jsx|ts|tsx|mjs|cjs)$/.test(e.name)) sortie.push(p);
  }
  return sortie;
}
const rel = (p) => path.relative(racine, p).replace(/\\/g, "/");
const lire = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");

const FICHIERS_SRC = fichiers(SRC).map((p) => ({ chemin: rel(p), texte: lire(p) }));
const CORPUS_SRC = FICHIERS_SRC.map((f) => f.texte).join("\n");
const CORPUS_TRACES = [CORPUS_SRC, lire(path.join(racine, "package.json")), lire(path.join(racine, "vercel.json"))].join("\n");

/** Secrets de Facilité elle-même : ils ne désignent aucun prestataire. */
const SECRETS_INTERNES = [
  "AUTH_TOKEN", // simple mention de TWILIO_AUTH_TOKEN dans un commentaire de notifications.js
  "COMPTE_CODE_SECRET",
  "CRON_SECRET",
  "RATTRAPAGE_CRON_SECRET",
  "SEND_SMS_HOOK_SECRET",
];

/** Fichiers de CONTENU (annuaires d'entreprises, offres de secours, universités) : leurs adresses sont des données, pas des services appelés. */
const FICHIERS_DE_CONTENU = [
  "src/lib/spontaneousData.js",
  "src/lib/offresSecours.js",
  "src/lib/documentParser.js",
  "src/lib/offerContact.js",
  "src/app/recrutement-journalier/RecrutementJournalierClient.jsx",
  "src/components/ScraperDashboard.jsx",
];

/** Hôtes qui sont de simples liens ouverts par l'utilisateur, des métadonnées ou notre propre site : aucun envoi de données par Facilité. */
const LIENS_SANS_ENVOI = [
  "ffacilite.com",
  "facilite.sn",
  "schema.org",
  "www.w3.org",
  "wa.me",
  "api.whatsapp.com",
  "t.me",
  "twitter.com",
  "www.facebook.com",
  "www.linkedin.com",
  "www.google.com", // liens Google Maps ouverts par l'utilisateur
  "maps.google.com",
  "docs.google.com",
  "myaccount.google.com",
  "www.youtube.com",
  "youtu.be",
  "canva.link",
  "entreprise.com",
  "exemple.com",
];

const CLE_RE = /\b(RABBITMQ_URL|[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*_(?:API_KEY|TOKEN|SECRET|SECRET_KEY|CLIENT_ID|CLIENT_SECRET|SID|MASTER_KEY|PRIVATE_KEY|PUBLIC_KEY|AUTHORIZATION_HEADER|DSN|REST_URL|SERVICE_KEY|ROLE_KEY|ANON_KEY))\b/g;
const HOTE_RE = /https?:\/\/(?:\{[a-z]\}\.)?([a-z0-9.-]+\.[a-z]{2,})/gi;

const correspond = (hote, motif) => hote === motif || hote.endsWith(`.${motif}`);

test("chaque prestataire a ses champs, un identifiant unique et un pays (ou la mention « à confirmer »)", async () => {
  const { FOURNISSEURS } = await registre();
  expect(FOURNISSEURS.length).toBeGreaterThan(15);
  const ids = FOURNISSEURS.map((f) => f.id);
  expect(new Set(ids).size).toBe(ids.length);
  for (const f of FOURNISSEURS) {
    for (const champ of ["id", "nom", "role", "detail"]) expect(typeof f[champ] === "string" && f[champ].trim().length > 0, `${f.id} : ${champ}`).toBe(true);
    // Jamais de pays deviné : sans pays, l'entrée est marquée « à confirmer ».
    if (!f.pays) expect(f.paysAConfirmer, `${f.id} : pays vide sans « à confirmer »`).toBe(true);
    const signaux = [...(f.hotes || []), ...(f.cles || []), ...(f.traces || [])];
    expect(signaux.length, `${f.id} : aucune trace cherchée dans le code`).toBeGreaterThan(0);
  }
});

test("aucune entrée périmée : chaque hôte, clé et trace déclarés existe encore dans le code", async () => {
  const { FOURNISSEURS } = await registre();
  for (const f of FOURNISSEURS) {
    for (const h of f.hotes || []) expect(CORPUS_SRC.includes(h), `${f.id} : hôte ${h} introuvable dans src/`).toBe(true);
    for (const c of f.cles || []) expect(CORPUS_SRC.includes(c), `${f.id} : variable ${c} introuvable dans src/`).toBe(true);
    for (const t of f.traces || []) expect(CORPUS_TRACES.includes(t), `${f.id} : trace ${t} introuvable`).toBe(true);
  }
});

test("toute clé d'API, jeton ou secret cité par le code est déclaré dans le registre (ou est un secret interne)", async () => {
  const { FOURNISSEURS } = await registre();
  const declarees = new Set(FOURNISSEURS.flatMap((f) => f.cles || []));
  const connues = new Set([...declarees, ...SECRETS_INTERNES]);
  const trouvees = new Map();
  for (const f of FICHIERS_SRC) for (const m of f.texte.matchAll(CLE_RE)) if (!trouvees.has(m[1])) trouvees.set(m[1], f.chemin);
  const inconnues = [...trouvees].filter(([nom]) => !connues.has(nom)).map(([nom, fichier]) => `${nom} (${fichier})`);
  expect(inconnues, "variables non déclarées : ajouter le prestataire à src/lib/fournisseursDonnees.js").toEqual([]);
});

test("tout nom d'hôte appelé par le code est déclaré dans le registre (ou est un simple lien)", async () => {
  const { FOURNISSEURS } = await registre();
  const motifs = FOURNISSEURS.flatMap((f) => f.hotes || []);
  const inconnus = [];
  for (const f of FICHIERS_SRC) {
    if (FICHIERS_DE_CONTENU.includes(f.chemin)) continue;
    for (const m of f.texte.matchAll(HOTE_RE)) {
      const hote = m[1].toLowerCase();
      if (motifs.some((x) => correspond(hote, x)) || LIENS_SANS_ENVOI.some((x) => correspond(hote, x))) continue;
      inconnus.push(`${hote} (${f.chemin})`);
    }
  }
  expect([...new Set(inconnus)], "hôtes non déclarés : ajouter le prestataire à src/lib/fournisseursDonnees.js").toEqual([]);
});

test("la page lit le registre : plus aucune liste de prestataires écrite en dur, et chaque pays est affiché", async () => {
  const page = lire(path.join(racine, "src/app/confidentialite/ConfidentialiteContenu.jsx"));
  expect(page).toContain('from "@/lib/fournisseursDonnees"');
  expect(page).toContain("const sousTraitants = fournisseursSelonMode(sansDeepseek);");
  expect(page).toContain("lignePays(s)");
  expect(page).not.toMatch(/\{\s*nom:\s*"/);
});

test("exactitude sur l'intelligence artificielle : DeepSeek est le principal pour le texte des CV et traite en Chine ; OpenAI est limité à la recherche par photo", async () => {
  const { FOURNISSEURS } = await registre();
  const par = Object.fromEntries(FOURNISSEURS.map((f) => [f.id, f]));
  // Ensemble des prestataires d'IA : en ajouter ou en retirer un se décide ici, en connaissance de cause.
  expect(FOURNISSEURS.filter((f) => f.ia).map((f) => f.id).sort()).toEqual(["deepseek", "gemini", "groq", "openai"]);

  const d = par.deepseek;
  expect(d.role.toLowerCase()).toContain("principal");
  expect(d.pays).toBe("Chine");
  expect(d.hebergement).toContain("Chine");
  for (const fonction of ["import de CV", "diagnostic de CV", "amélioration de texte", "matching", "remplissage automatique", "classement des documents"]) {
    expect(d.detail, `DeepSeek : « ${fonction} »`).toContain(fonction);
  }
  // L'ancienne phrase fausse ne doit plus exister, ni côté registre ni côté page.
  const tout = JSON.stringify(FOURNISSEURS) + lire(path.join(racine, "src/app/confidentialite/ConfidentialiteContenu.jsx")) + lire(path.join(racine, "src/lib/confidentialiteIA.js"));
  expect(tout).not.toContain("Modèles de secours lorsque le service principal est indisponible");
  expect(tout).not.toContain("Groq et DeepSeek");

  // OpenAI : un seul usage réel dans le code (repli de la recherche par photo).
  const o = par.openai;
  expect(o.detail).toContain("Marketplace");
  expect(o.detail).not.toContain("Diagnostic");
  expect(o.detail).not.toContain("matching");
  expect(o.pays).toBe("États-Unis");
});

test("routes qui envoient des données à DeepSeek, Groq et OpenAI : liste figée (en ajouter une oblige à relire la page de confidentialité)", async () => {
  const routesAvec = (nomCle) =>
    FICHIERS_SRC.filter((f) => f.chemin.startsWith("src/app/api/") && f.texte.includes(nomCle)).map((f) => f.chemin.replace("src/app/api/", "").replace("/route.js", "")).sort();
  // DeepSeek : texte de CV (import, diagnostic, classement, amélioration, matching, remplissage automatique, « magique ») + textes d'annonces et assistant vocal.
  expect(routesAvec("DEEPSEEK_API_KEY")).toEqual([
    "cv/improve-text",
    "diagnostic-cv",
    "documents/classify",
    "magique",
    "marketplace/optimize-product",
    "nlp",
    "parse-document",
    "recruteur/rag-matching",
    "voice-assistant",
  ]);
  // Groq : secours pour l'import et le diagnostic seulement (retiré de l'amélioration de texte et du matching le 11/12/2026 : son modèle n'existait plus).
  expect(routesAvec("GROQ_API_KEY")).toEqual(["diagnostic-cv", "parse-document"]);
  // OpenAI : uniquement le repli de la recherche par photo.
  expect(routesAvec("OPENAI_API_KEY")).toEqual(["marketplace/scan-product"]);
});

test("la page (mode actuel) dit la Chine et les fonctions concernées, et explique l'envoi du CV à DeepSeek", async () => {
  // Le texte vit dans src/lib/confidentialiteIA.js (deux modes, voir confidentialite-suit-interrupteur.spec.js) ; ici le mode actuel, interrupteur fermé.
  const page = lire(path.join(racine, "src/app/confidentialite/ConfidentialiteContenu.jsx"));
  const textes = lire(path.join(racine, "src/lib/confidentialiteIA.js"));
  expect(page).toContain("Intelligence artificielle et CV");
  expect(textes).toContain("pour DeepSeek, en Chine");
  for (const mot of ["l'import de CV", "le diagnostic de CV", "l'amélioration de texte", "mise en correspondance"]) expect(textes, mot).toContain(mot);
  expect(textes).toContain("loi chinoise");
  // L'ancienne phrase qui ne citait que l'Europe et les États-Unis a disparu.
  expect(page + textes).not.toContain("notamment en Europe et aux États-Unis");
});

test("lignePays : le pays est affiché tel quel, jamais deviné ; sans pays, « à confirmer »", async () => {
  const { lignePays, FOURNISSEURS, FOURNISSEURS_A_CONFIRMER } = await registre();
  expect(lignePays({ pays: "Sénégal" })).toBe("Société : Sénégal");
  expect(lignePays({ pays: "États-Unis (société)", hebergement: "Irlande" })).toBe("Société : États-Unis (société) · Traitement des données : Irlande");
  expect(lignePays({ pays: "", paysAConfirmer: true })).toBe("Pays de la société : à confirmer");
  expect(lignePays({ pays: "France", paysAConfirmer: true })).toBe("Société : France (à confirmer)");
  // Société connue, lieu de stockage à lire dans le tableau de bord du service.
  expect(lignePays({ pays: "Suède", hebergementAConfirmer: true })).toBe("Société : Suède · Lieu de traitement des données : à confirmer");
  expect(lignePays({ pays: "États-Unis", hebergement: "Irlande ou Iowa", hebergementAConfirmer: true })).toBe("Société : États-Unis · Traitement des données : Irlande ou Iowa (à confirmer)");
  for (const f of FOURNISSEURS.filter((x) => x.paysAConfirmer || x.hebergementAConfirmer)) expect(lignePays(f), f.id).toContain("à confirmer");
  expect(FOURNISSEURS_A_CONFIRMER.length).toBe(FOURNISSEURS.filter((x) => x.paysAConfirmer || x.hebergementAConfirmer).length);
});

test("pays établis le 11/12/2026 d'après la documentation officielle (rien n'est deviné) : sociétés connues, régions et deux sociétés encore inconnues", async () => {
  const { FOURNISSEURS } = await registre();
  const par = Object.fromEntries(FOURNISSEURS.map((f) => [f.id, f]));
  // Sentry : Functional Software, Inc. (San Francisco) ; région US (Iowa) ou UE (Francfort) = réglage de l'organisation, à lire dans Sentry.
  expect(par.sentry.pays).toContain("États-Unis");
  expect(par.sentry.hebergementAConfirmer).toBe(true);
  // Orange SMS : le contrat « SMS Senegal » est avec Sonatel Mobiles (Sénégal), pas avec Orange SA (France) : l'ancienne hypothèse « France » est corrigée.
  expect(par["orange-sms"].pays).toContain("Sénégal");
  expect(par["orange-sms"].pays).not.toContain("France");
  // CloudAMQP (84codes AB, Suède) ; Upstash, Inc. (Californie).
  expect(par.rabbitmq.pays).toContain("Suède");
  expect(par.upstash.pays).toContain("Californie");
  // FlagCDN : un indépendant en République tchèque, hébergé sur Cloudflare.
  expect(par.flagcdn.pays).toContain("République tchèque");
  // KPay (site en maintenance, aucune mention légale lisible) et Pollinations (aucun exploitant indiqué) : on n'invente rien.
  for (const id of ["kpay", "pollinations"]) {
    expect(par[id].pays, id).toBe("");
    expect(par[id].paysAConfirmer, id).toBe(true);
  }
});
