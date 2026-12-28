const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Suppression de compte, scénario court : demande sur la page du site, plus d'annulation à la reconnexion, fichiers effacés avant le compte.
 * Tout tourne sur une DOUBLURE en mémoire avec des comptes inventés : rien n'est lu ni écrit en base.
 */
const fichiers = () => import("../../src/lib/suppressionCompte/fichiers.js");
const purge = () => import("../../src/lib/suppressionCompte/purge.js");
const regles = () => import("../../src/lib/suppressionCompte/regles.js");
const racine = path.join(__dirname, "../..");
const lire = (p) => fs.readFileSync(path.join(racine, p), "utf8").replace(/\r\n/g, "\n");

const A = "11111111-1111-4111-8111-111111111111"; // compte de test
const B = "22222222-2222-4222-8222-222222222222"; // compte ordinaire inventé
const ADMIN = "33333333-3333-4333-8333-333333333333";
const AUTRE = "44444444-4444-4444-8444-444444444444";
const HIER = "2026-12-01T00:00:00Z";

/** Base et stockage en mémoire, avec le journal de tout ce qui est effacé. */
function doublure({ objets = {}, profils = [], roles = [], offres = [], signalements = [], messages = [], pannes = {} } = {}) {
  const stockage = new Map(Object.entries(objets).map(([b, l]) => [b, new Set(l)]));
  const evenements = [];
  const tables = { profiles: profils, user_roles: roles, job_offers: offres, messages_signalements: signalements, messages };

  const condition = (clause) => {
    const [colonne, operateur, ...reste] = clause.split(".");
    const valeur = reste.join(".");
    if (operateur === "is") return (l) => l[colonne] == null;
    if (operateur === "neq") return (l) => l[colonne] != null && l[colonne] !== valeur;
    if (operateur === "ilike") return (l) => String(l[colonne] || "").includes(valeur.replace(/\*/g, ""));
    throw new Error(`clause inconnue : ${clause}`);
  };

  const requete = (table) => {
    const filtres = [];
    let maj = null;
    const q = {
      select: () => q,
      update: (v) => ((maj = v), q),
      eq: (c, v) => (filtres.push((l) => l[c] === v), q),
      in: (c, v) => (filtres.push((l) => v.includes(l[c])), q),
      not: (c) => (filtres.push((l) => l[c] != null), q),
      is: (c) => (filtres.push((l) => l[c] == null), q),
      lte: (c, v) => (filtres.push((l) => l[c] != null && l[c] <= v), q),
      or: (texte) => {
        const clauses = texte.split(",").map(condition);
        filtres.push((l) => clauses.some((f) => f(l)));
        return q;
      },
      then: (resoudre) => {
        if (pannes[table]) return resoudre({ data: null, error: { message: "panne" } });
        const lignes = tables[table].filter((l) => filtres.every((f) => f(l)));
        if (maj) lignes.forEach((l) => Object.assign(l, maj));
        return resoudre({ data: lignes, error: null });
      },
    };
    return q;
  };

  const admin = {
    from: requete,
    storage: {
      from: (nom) => ({
        list: async (dossier, { limit, offset }) => {
          if (pannes[`liste:${nom}`]) return { data: null, error: { message: "panne" } };
          const enfants = new Map();
          for (const chemin of stockage.get(nom) || []) {
            if (!chemin.startsWith(`${dossier}/`)) continue;
            const [premier, ...suite] = chemin.slice(dossier.length + 1).split("/");
            enfants.set(premier, { name: premier, id: suite.length ? null : chemin });
          }
          return { data: [...enfants.values()].sort((x, y) => x.name.localeCompare(y.name)).slice(offset, offset + limit), error: null };
        },
        remove: async (chemins) => {
          if (pannes[`efface:${nom}`]) return { error: { message: "panne" } };
          chemins.forEach((c) => stockage.get(nom)?.delete(c));
          evenements.push(`efface ${nom} ${chemins.length}`);
          return { error: null };
        },
      }),
    },
    auth: {
      admin: {
        getUserById: async (id) => ({ data: { user: { id, email: `test-${id.slice(0, 4)}@exemple.test` } } }),
        deleteUser: async (id) => (evenements.push(`compte ${id}`), { error: null }),
      },
    },
    rpc: async () => ({ error: null }),
  };
  return { admin, stockage, evenements, restants: (b) => [...(stockage.get(b) || [])].sort() };
}

const silence = { warn: () => {}, error: () => {} };
const profil = (id, plus = {}) => ({ id, deleted_at: HIER, is_test_account: false, ...plus });

test.describe("effacement des fichiers d'un compte", () => {
  test("tous les stockages de la personne, sous-dossiers et plus de 1000 fichiers compris ; rien chez les autres ; factures et banque de CV gardées", async () => {
    const f = await fichiers();
    const beaucoup = Array.from({ length: 1205 }, (_, i) => `${A}/photo-${String(i).padStart(4, "0")}.jpg`);
    const d = doublure({
      objets: {
        resumes: [`${A}/cvs/1.pdf`, `${A}/documents/a/b.pdf`, `${B}/cvs/2.pdf`],
        "marketplace-photos": [...beaucoup, `${B}/x.jpg`],
        avatars: [`${A}/avatar.jpg`],
        invoices: [`${A}/facture.pdf`],
        "banque-cv": [`${A}/cv.pdf`],
      },
    });
    const bilan = await f.effacerFichiersCompte(d.admin, A, { simuler: false });
    expect(bilan).toMatchObject({ trouves: 1208, effaces: 1208, gardes: 0, erreurs: [] });
    expect(d.restants("resumes")).toEqual([`${B}/cvs/2.pdf`]);
    expect(d.restants("marketplace-photos")).toEqual([`${B}/x.jpg`]);
    expect(d.restants("invoices")).toEqual([`${A}/facture.pdf`]);
    expect(d.restants("banque-cv")).toEqual([`${A}/cv.pdf`]);
  });

  test("simulation : tout est compté, rien n'est effacé", async () => {
    const f = await fichiers();
    const d = doublure({ objets: { resumes: [`${A}/cvs/1.pdf`] } });
    const bilan = await f.effacerFichiersCompte(d.admin, A);
    expect(bilan).toMatchObject({ trouves: 1, effaces: 0 });
    expect(d.restants("resumes")).toHaveLength(1);
    expect(d.evenements).toEqual([]);
  });

  test("gardés : image d'une offre d'un autre compte (avec ses variantes) et pièce jointe d'un message signalé", async () => {
    const f = await fichiers();
    const base = `https://x.supabase.co/storage/v1/object/public/job-offers/${A}/offers-1`;
    const d = doublure({
      objets: {
        "job-offers": [`${A}/offers-1-w480.webp`, `${A}/offers-1-w960.webp`, `${A}/offers-1-w1280.webp`, `${A}/offers-2.jpg`],
        "chat-attachments": [`${A}/signale.jpg`, `${A}/normal.jpg`],
      },
      offres: [
        { recruiter_id: AUTRE, image_url: `${base}-w1280.webp`, audio_url: null },
        { recruiter_id: A, image_url: `https://x.supabase.co/storage/v1/object/public/job-offers/${A}/offers-2.jpg`, audio_url: null },
      ],
      signalements: [{ message_id: "m1" }],
      messages: [
        { id: "m1", sender_id: A, attachment_url: `${A}/signale.jpg` },
        { id: "m2", sender_id: A, attachment_url: `${A}/normal.jpg` },
      ],
    });
    const bilan = await f.effacerFichiersCompte(d.admin, A, { simuler: false });
    expect(bilan).toMatchObject({ trouves: 6, gardes: 4, effaces: 2 });
    expect(d.restants("job-offers")).toHaveLength(3);
    expect(d.restants("chat-attachments")).toEqual([`${A}/signale.jpg`]);
  });

  test("garde-fous : identifiant vide ou faux refusé ; signalements illisibles = rien n'est effacé", async () => {
    const f = await fichiers();
    const d = doublure({ objets: { resumes: [`${A}/cvs/1.pdf`] } });
    for (const faux of ["", null, "a", `${A}/..`]) await expect(f.effacerFichiersCompte(d.admin, faux, { simuler: false })).rejects.toThrow(/invalide/);
    const panne = doublure({ objets: { resumes: [`${A}/cvs/1.pdf`] }, pannes: { messages_signalements: true } });
    await expect(f.effacerFichiersCompte(panne.admin, A, { simuler: false })).rejects.toThrow(/signalements/);
    expect(panne.restants("resumes")).toHaveLength(1);
  });

  test("chaque stockage déclaré dans les migrations est soit effacé, soit gardé exprès", async () => {
    const f = await fichiers();
    const dossier = path.join(racine, "supabase/migrations");
    const declares = new Set();
    for (const nom of fs.readdirSync(dossier)) {
      for (const m of lire(`supabase/migrations/${nom}`).matchAll(/INSERT INTO storage\.buckets[^;]*?VALUES\s*\(\s*'([a-z0-9_-]+)'/gi)) declares.add(m[1]);
    }
    expect(declares.size).toBeGreaterThan(12);
    const connus = [...f.STOCKAGES_PERSONNELS, ...f.STOCKAGES_CONSERVES];
    expect([...declares].filter((b) => !connus.includes(b))).toEqual([]);
  });
});

test.describe("tâche de purge", () => {
  const preparer = (plus = {}) =>
    doublure({
      objets: { resumes: [`${A}/cvs/1.pdf`, `${B}/cvs/2.pdf`, `${ADMIN}/cvs/3.pdf`] },
      profils: [profil(A, { is_test_account: true }), profil(B), profil(ADMIN), profil(AUTRE, { deleted_at: null })],
      roles: [{ user_id: ADMIN, role: "admin" }],
      ...plus,
    });
  const lancer = async (d, mode, envois = []) =>
    (await purge()).purgerComptesDus({ admin: d.admin, mode, envoyerEmail: async (a) => envois.push(a), journal: silence });

  test("sans réglage (simulation) : les comptes dus sont supprimés comme aujourd'hui, aucun fichier effacé ; l'administrateur et les autres ne sont pas touchés", async () => {
    const f = await fichiers();
    expect([undefined, "", "oui", "ACTIF ", "test"].map(f.modeEffacement)).toEqual(["simulation", "simulation", "simulation", "actif", "test"]);
    const d = preparer();
    const bilan = await lancer(d, "simulation");
    expect(bilan).toMatchObject({ total: 3, purged: 2, skipped: 1, errors: 0 });
    expect(d.evenements).toEqual([`compte ${A}`, `compte ${B}`]);
    expect(d.restants("resumes")).toHaveLength(3);
  });

  test("mode « test » : fichiers effacés pour le seul compte de test", async () => {
    const d = preparer();
    await lancer(d, "test");
    expect(d.restants("resumes")).toEqual([`${B}/cvs/2.pdf`, `${ADMIN}/cvs/3.pdf`].sort());
  });

  test("mode « actif » : fichiers AVANT le compte, puis e-mail", async () => {
    const d = preparer();
    const envois = [];
    await lancer(d, "actif", envois);
    expect(d.evenements).toEqual(["efface resumes 1", `compte ${A}`, "efface resumes 1", `compte ${B}`]);
    expect(envois).toHaveLength(2);
    expect(d.restants("resumes")).toEqual([`${ADMIN}/cvs/3.pdf`]);
  });

  test("mode « actif » : si les fichiers ne s'effacent pas, le compte reste et aucun e-mail ne part", async () => {
    for (const panne of ["efface:resumes", "liste:resumes"]) {
      const d = preparer({ pannes: { [panne]: true } });
      const envois = [];
      const bilan = await lancer(d, "actif", envois);
      expect(bilan).toMatchObject({ purged: 0, errors: 2 });
      expect(d.evenements).toEqual([]);
      expect(envois).toEqual([]);
    }
  });

  test("rôles illisibles : personne n'est supprimé", async () => {
    const d = preparer({ pannes: { user_roles: true } });
    await expect(lancer(d, "actif")).rejects.toThrow(/rôles/);
    expect(d.evenements).toEqual([]);
  });
});

test.describe("demande sur la page et annulation", () => {
  test("le mot à taper, et le message envoyé à l'application", async () => {
    const r = await regles();
    expect(["SUPPRIMER", " supprimer ", "Supprimer"].every(r.motValide)).toBe(true);
    expect(["", "SUPPRIME", "OUI", null].some(r.motValide)).toBe(false);
    expect(JSON.parse(r.messagePourApp("2027-01-11T00:00:00Z"))).toEqual({ type: "facilite:suppression-demandee", prevueLe: "2027-01-11T00:00:00Z" });
  });

  test("se reconnecter n'annule plus rien ; seul le bouton annule", () => {
    expect(lire("src/app/api/auth/confirm-after-login/route.js")).not.toMatch(/deleted_at|account_deletion_cancelled/);
    for (const p of ["src/app/suppression-compte/SupprimerIci.jsx", "src/components/AvisSuppressionPrevue.jsx"]) {
      expect(lire(p)).toContain('rpc("cancel_own_account_deletion")');
    }
    expect(lire("src/app/layout.js")).toContain("<AvisSuppressionPrevue />");
  });

  test("les deux pages disent la même chose que le code", () => {
    const page = lire("src/app/suppression-compte/page.js");
    expect(page).toContain("<SupprimerIci />");
    expect(page).toContain("vous reconnecter seul n&apos;annule rien");
    expect(page).not.toContain("annulée automatiquement");
    const conf = lire("src/app/confidentialite/page.js");
    expect(conf).toContain("Les fichiers que vous avez envoyés sont effacés avec le compte");
    expect(conf).not.toContain("la demande s&apos;annule si vous revenez");
    expect(conf).toContain("Annuler la suppression");
  });
});
