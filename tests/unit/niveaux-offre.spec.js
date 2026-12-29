const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

const lire = (p) => fs.readFileSync(path.join(__dirname, "../..", p), "utf8").replace(/\r\n/g, "\n");
const lib = () => import("../../src/lib/niveauxOffre.js");
const MIGRATION = "supabase/migrations/20261229120000_niveaux_etudes_offres.sql";

test.describe("niveaux d'études des offres", () => {
  test("publication avec un niveau : la case, et l'ancien champ rempli avec ce niveau", async () => {
    const { champsNiveaux, texteNiveaux } = await lib();
    const champs = champsNiveaux({ education_levels: ["BAC3"] });
    expect(champs).toEqual({ education_levels: ["BAC3"], education_other: null, min_education_level: "Licence", min_education_level_code: "LICENCE" });
    expect(texteNiveaux(champs)).toBe("Bac+3 (Licence)");
  });

  test("plusieurs niveaux : tous affichés, l'ancien champ reçoit le plus bas", async () => {
    const { champsNiveaux, texteNiveaux } = await lib();
    const champs = champsNiveaux({ education_levels: ["BAC5", "BAC2", "AUTRE"], education_other: "  géographie,\n cartographie/SIG  " });
    expect(champs.min_education_level_code).toBe("L2");
    expect(champs.education_other).toBe("géographie, cartographie/SIG");
    expect(texteNiveaux(champs)).toContain(" — géographie, cartographie/SIG");
  });

  test("« Autre » seul : la précision seule, aucun plancher inventé", async () => {
    const { champsNiveaux, texteNiveaux, erreurNiveaux } = await lib();
    const champs = champsNiveaux({ education_levels: ["AUTRE"], education_other: "Permis B" });
    expect(champs.min_education_level).toBe("Aucun");
    expect(champs.min_education_level_code).toBeNull();
    expect(texteNiveaux(champs)).toBe("Permis B");
    expect(erreurNiveaux(["AUTRE"], "   ")).toContain("Précisez");
  });

  test("texte trop long et valeur inconnue : refusés", async () => {
    const { erreurNiveaux, champsNiveaux } = await lib();
    expect(erreurNiveaux(["AUTRE"], "a".repeat(300))).toBeNull();
    expect(erreurNiveaux(["AUTRE"], "a".repeat(301))).toContain("300");
    expect(erreurNiveaux(["BAC", "BAC9"], "")).toContain("inconnu");
    expect(champsNiveaux({ education_levels: ["BAC9"] })).toEqual({});
  });

  test("cases : « Aucun niveau requis » et les diplômes s'excluent, « Autre » reste", async () => {
    const { basculerNiveau } = await lib();
    expect(basculerNiveau(["BAC", "AUTRE"], "AUCUN")).toEqual(["AUCUN", "AUTRE"]);
    expect(basculerNiveau(["AUCUN"], "BAC")).toEqual(["BAC"]);
    expect(basculerNiveau(["BAC", "BAC2"], "BAC")).toEqual(["BAC2"]);
  });

  test("modification d'une ancienne offre sans rien cocher : rien n'est envoyé, l'ancien niveau reste", async () => {
    const { champsNiveaux } = await lib();
    expect(champsNiveaux({ education_levels: [] }, { min_education_level: "Bac+3 en Comptabilité" })).toEqual({});
    // Tout décocher sur une offre qui avait des cases : on remet « Aucun ».
    expect(champsNiveaux({ education_levels: [] }, { education_levels: ["BAC"] })).toMatchObject({ education_levels: [], min_education_level: "Aucun" });
  });

  test("affichage d'une ancienne offre : comme avant", async () => {
    const { texteNiveaux } = await lib();
    expect(texteNiveaux({ min_education_level: "Bac+3 en Comptabilité" })).toBe("Bac+3 en Comptabilité");
    expect(texteNiveaux({ min_education_level: "Aucun", education_levels: [] })).toBe("");
    expect(texteNiveaux(null)).toBe("");
  });

  test("filtre : un des niveaux suffit ; une offre sans niveau reconnu reste toujours", async () => {
    const { correspondAuFiltre } = await lib();
    expect(correspondAuFiltre({ education_levels: ["BAC", "BAC2"] }, "BAC2")).toBe(true);
    expect(correspondAuFiltre({ education_levels: ["BAC", "BAC2"] }, "BAC5")).toBe(false);
    expect(correspondAuFiltre({ min_education_level_code: "MASTER" }, "BAC5")).toBe(true);
    expect(correspondAuFiltre({ min_education_level_code: "MASTER" }, "BAC")).toBe(false);
    for (const offre of [{}, { min_education_level_code: null }, { education_levels: ["AUTRE"] }, { education_levels: ["AUCUN"] }]) {
      expect(correspondAuFiltre(offre, "BAC5")).toBe(true);
    }
    expect(correspondAuFiltre({ education_levels: ["BAC"] }, "")).toBe(true);
  });

  test("ancienne offre sans code : le texte est lu au moment du filtre ; une offre « Master » n'apparaît pas quand on filtre « Bac »", async () => {
    const { correspondAuFiltre } = await lib();
    const master = { min_education_level: "Master", min_education_level_code: null };
    expect(correspondAuFiltre(master, "BAC")).toBe(false);
    expect(correspondAuFiltre(master, "BAC5")).toBe(true);
    const lus = { "Licence": "BAC3", "Bac+2": "BAC2", "BTS": "BAC2", "DEUG": "BAC2", "Master 1": "BAC4", "Ingénieur": "BAC5", "Bac+3 Informatique": "BAC3", "Professionnel / Technique": "PRO", "Primaire": "CEP", "Médecine": "DOCTORAT" };
    for (const [texte, attendu] of Object.entries(lus)) {
      for (const choisi of ["CEP", "BFEM", "BAC", "BAC2", "BAC3", "BAC4", "BAC5", "DOCTORAT", "PRO"]) {
        expect(correspondAuFiltre({ min_education_level: texte }, choisi), texte + " / " + choisi).toBe(choisi === attendu);
      }
    }
  });

  test("texte ambigu : l'offre reste visible dans tous les filtres, même si un code est enregistré", async () => {
    const { correspondAuFiltre } = await lib();
    const ambigus = ["Bac / Bac+2 / Licence / Master", "Bac+2 à Bac+5", "Bac+4/5 en Gestion", "Bac minimum + Parfait français", "Baccalauréat exigé, BTS apprécié",
      "Bac+3 en Comptabilité ou BTS/DUT + 3 ans", "Niveau Secondaire", "Permis de conduire valide", "Aucun exigé (Maîtrise langue Halpular)", "Tous niveaux (Ouvriers, Techniciens, Ingénieurs)", "Selon poste", ""];
    for (const texte of ambigus) {
      for (const choisi of ["CEP", "BFEM", "BAC", "BAC5", "PRO"]) {
        expect(correspondAuFiltre({ min_education_level: texte }, choisi), texte + " / " + choisi).toBe(true);
      }
    }
    expect(correspondAuFiltre({ min_education_level: "Bac+2 à Bac+5", min_education_level_code: "L2" }, "BAC5")).toBe(true);
  });

  test("les listes du site chargent le texte dont le filtre a besoin", async () => {
    const { COLONNES_LISTE_OFFRES } = await import("../../src/lib/colonnesOffres.js");
    expect(COLONNES_LISTE_OFFRES).toContain("min_education_level");
  });

  test("menu fermé : les niveaux choisis, puis leur nombre au-delà de deux", async () => {
    const { resumeNiveaux } = await lib();
    expect(resumeNiveaux([])).toBe("");
    expect(resumeNiveaux(["BAC2", "BAC"])).toBe("Bac, Bac+2");
    expect(resumeNiveaux(["AUTRE"])).toBe("Autre");
    expect(resumeNiveaux(["BAC", "BAC2", "AUTRE"])).toBe("3 niveaux choisis");
  });

  test("les trois formulaires utilisent le menu à choix multiples, à la place de l'ancienne liste", async () => {
    for (const f of ["src/app/recruteur/page.js", "src/app/admin/offres/page.js", "src/app/offres/[id]/OffreDetailClient.js"]) {
      const source = lire(f);
      expect(source, f).toMatch(/<ChampNiveauxOffre\n[\s\S]{0,80}(libelle|classeLabel)=/);
      expect(source, f).not.toContain("DETAILED_EDUCATION_LEVELS");
    }
  });

  test("le menu : replié par défaut, grandes zones de clic, clavier", async () => {
    const source = lire("src/components/ChampNiveauxOffre.jsx");
    for (const attendu of ["useState(false)", "aria-expanded={ouvert}", "min-h-[44px]", '"Escape"', '"ArrowDown"', 'e.key === "Enter" && e.target.type === "checkbox"', "maxLength={LONGUEUR_PRECISION}"]) {
      expect(source, attendu).toContain(attendu);
    }
  });

  test("la base accepte exactement les mêmes codes et la même longueur", async () => {
    const { NIVEAUX_OFFRE, LONGUEUR_PRECISION } = await lib();
    const sql = lire(MIGRATION);
    const codes = sql.match(/ARRAY\[([^\]]+)\]::text\[\]/)[1].split(",").map((c) => c.trim().replace(/'/g, ""));
    expect(codes).toEqual(NIVEAUX_OFFRE.map((n) => n.valeur));
    expect(sql).toContain(`char_length(education_other) <= ${LONGUEUR_PRECISION}`);
    expect(sql).not.toMatch(/\bUPDATE public\.|DROP COLUMN|DELETE FROM/);
  });

  test("la modération repasse l'offre en attente si les niveaux ou la précision changent", async () => {
    const sql = lire(MIGRATION);
    expect(sql).toContain("NEW.education_levels, NEW.education_other)");
    expect(sql).toContain("OLD.education_levels, OLD.education_other)");
  });

  test("le serveur de publication refait le contrôle", async () => {
    const route = lire("src/app/api/admin/publish-offer/route.js");
    expect(route).toContain("erreurNiveaux(body.education_levels, body.education_other)");
  });
});
