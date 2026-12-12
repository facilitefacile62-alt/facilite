const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/** « Bloquer » dans la discussion de l'application (Facilité et Locaux), et « Signaler » sur un message reçu. */
const lire = (p) => fs.readFileSync(path.join(__dirname, "../..", p), "utf8").replace(/\r\n/g, "\n");

test.describe("Bloquer et signaler dans l'application", () => {
  test("blocage par les fonctions de la base, jamais contre l'équipe Facilité ; rien de proposé si la lecture échoue", () => {
    const b = lire("mobile/src/lib/blocage.ts");
    expect(b).toContain("bloquer ? 'bloquer_utilisateur' : 'debloquer_utilisateur'");
    expect(b).toContain("if (!annule && !error) setEtat(");
    const c = lire("mobile/src/app/chat/[id].tsx");
    expect(c).toContain("useBlocage(autreParticipant && !autreParticipant.estAdmin ? autreParticipant.id : undefined)");
  });

  test("bouton dans les deux univers, zone de saisie remplacée, refus annoncé ; « Signaler » toujours là", () => {
    const c = lire("mobile/src/app/chat/[id].tsx");
    expect(c).toContain("{marketplace && blocage.bloque !== null ? (");
    expect(c).toContain("Vous avez bloqué cette personne.");
    expect(c).toContain("'Débloquer cette personne' : 'Bloquer cette personne'");
    expect(c).toContain("rpc('signaler_message'");
    expect(lire("mobile/src/lib/messages.ts").match(/signalerRefus\(error\);/g)).toHaveLength(2);
    expect(lire("mobile/src/components/ActionsMessage.tsx")).toContain("libelle: 'Signaler'");
  });
});
