// La VRAIE route /api/postuler, exécutée avec de faux services : la réponse part avant les étapes lentes, after() les exécute toutes, et une
// étape qui échoue est journalisée sans toucher à la candidature.
const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

const RACINE = path.join(__dirname, "..", "..");
const OFFRE = "11111111-1111-4111-8111-111111111111";

// Les services extérieurs sont remplacés ; les bibliothèques du projet restent les vraies.
const FAUX = {
  "next/server": {
    NextResponse: { json: (b, i) => ({ status: i?.status || 200, body: b }) },
    after: (fn) => globalThis.__f.apres.push(fn),
  },
  "@supabase/supabase-js": { createClient: () => globalThis.__f.base },
  resend: { Resend: class { constructor() { this.emails = { send: (m) => globalThis.__f.envoyer(m) }; } } },
  "@/lib/apiAuth": { requireUser: async () => ({ user: { id: "u1", email_confirmed_at: "2026-01-01" } }), checkRateLimit: async () => ({ allowed: true }) },
  "@/lib/supabaseAdmin": { getSupabaseAdmin: () => globalThis.__f.base },
  "@/lib/env": { SUPABASE_URL: "http://faux", SUPABASE_ANON_KEY: "faux" },
  "@/lib/resumeEmbedding": { extractAndEmbedResume: async () => globalThis.__f.journal.push("analyse") },
  "@/lib/validation": { validateUploadedFile: () => ({ valid: true }) },
  "@/lib/eligibility": { isEducationEligible: () => true, calculateCvMatchScore: () => 0 },
};

function chargerRoute() {
  const importer = async (nom) => FAUX[nom] || require(path.join(RACINE, "src", nom.slice(2)));
  const charger = (nom) => FAUX[nom] || require(path.join(RACINE, "src", nom.slice(2)));
  const code = fs
    .readFileSync(path.join(RACINE, "src/app/api/postuler/route.js"), "utf8")
    .replace(/^import \{([^}]*)\} from "([^"]+)";/gm, 'const {$1} = charger("$2");')
    .replace(/await import\(/g, "await importer(")
    .replace(/^export (const|async function)/gm, "$1");
  return new Function("charger", "importer", code + "\nreturn { POST };")(charger, importer);
}

function fauxServices({ envoyer } = {}) {
  const journal = [];
  const lignes = {
    job_offers: { application_email: "recruteur@exemple.test", recruiter_id: "r1", description: "", requires_cover_letter: false },
    resumes: { id: "cv1", title: "cv.pdf", file_url: "u1/cv.pdf" },
    profiles: {},
    conversations: { id: "c1" },
  };
  const requete = (table) => {
    let ecriture = null;
    const q = {};
    for (const m of ["select", "eq", "or", "limit"]) q[m] = () => q;
    q.insert = (v) => { ecriture = v; journal.push("ajout:" + table); return q; };
    q.update = () => { journal.push("maj:" + table); return q; };
    const resultat = () => ({ data: table === "candidatures" ? (ecriture ? { id: "k1" } : []) : lignes[table] ?? null, error: null });
    q.single = q.maybeSingle = async () => resultat();
    q.then = (ok, ko) => Promise.resolve(resultat()).then(ok, ko);
    return q;
  };
  const f = {
    apres: [], journal,
    base: {
      from: requete,
      rpc: async (nom) => ({ data: nom === "publieur_recoit_les_candidatures" ? true : null, error: null }),
      storage: { from: (s) => ({ download: async () => ({ data: new Blob(["%PDF-"]), error: null }), upload: async () => { journal.push("fichier:" + s); return { error: null }; } }) },
    },
    envoyer: envoyer || (async (m) => { journal.push("email:" + m.to); return { error: null }; }),
  };
  globalThis.__f = f;
  return f;
}

function demande() {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ jobId: OFFRE, jobTitle: "Poste", company: "Société", fullName: "Candidat Essai", email: "candidat@exemple.test", existingCvIds: "cv1" })) fd.append(k, v);
  return { headers: { get: () => "Bearer jeton" }, formData: async () => fd };
}

test("la réponse part avant les étapes lentes, que after() exécute ensuite", async () => {
  const f = fauxServices();
  const rep = await (chargerRoute()).POST(demande());
  expect(rep.status).toBe(200);
  expect(f.journal).toEqual(["ajout:candidatures", "maj:candidatures"]); // enregistrement et score : rien de lent avant la réponse
  expect(f.apres).toHaveLength(1);
  await f.apres[0]();
  expect(f.journal).toEqual(expect.arrayContaining(["fichier:chat-attachments", "ajout:messages", "email:recruteur@exemple.test", "email:candidat@exemple.test"]));
  expect(f.journal.filter((l) => l === "ajout:candidatures")).toHaveLength(1);
});

test("un e-mail en échec est journalisé ; l'autre part et la candidature reste", async () => {
  let n = 0;
  const f = fauxServices({ envoyer: async (m) => { if (++n === 1) throw new Error("panne Resend"); f.journal.push("email:" + m.to); return { error: null }; } });
  const erreurs = [];
  const ancien = console.error;
  console.error = (...a) => erreurs.push(a.join(" "));
  try {
    const rep = await (chargerRoute()).POST(demande());
    await f.apres[0]();
    expect(rep.body.success).toBe(true);
  } finally {
    console.error = ancien;
  }
  expect(erreurs.join("\n")).toContain("panne Resend");
  expect(f.journal).toContain("email:candidat@exemple.test");
  expect(f.journal.filter((l) => l === "ajout:messages").length).toBe(2);
  expect(f.journal.filter((l) => l === "ajout:candidatures")).toHaveLength(1);
});
