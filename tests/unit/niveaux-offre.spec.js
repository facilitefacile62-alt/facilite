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
