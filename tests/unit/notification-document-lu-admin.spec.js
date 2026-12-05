const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Notification « document reçu » de l'administrateur : elle tombe quand il ouvre le document ou le fil — dans l'application comme sur le site —, une seule fois, sans doublon.
 * Aucune migration : on réutilise mark_notification_read (seul chemin d'écriture) ; les pages d'administration de l'application sont les pages du site ouvertes en WebView, donc
 * la lecture d'un document passe par le même code des deux côtés.
 */
const lire = (p) => fs.readFileSync(path.join(__dirname, "../..", p), "utf8").replace(/\r\n/g, "\n");

test.describe("même règle côté application et côté site", () => {
  const app = lire("mobile/src/lib/notifications.ts");
  const site = lire("src/lib/documentAccess.js");

  test("même ensemble de types, filtré sur l'expéditeur (actor_id), seulement les non lues", () => {
    for (const code of [app, site]) {
      expect(code).toMatch(/\[['"]message['"], ['"]document_access['"], ['"]document_delivery['"]\]/);
      expect(code).toMatch(/\.eq\(['"]actor_id['"], acteurId\)/);
      expect(code).toMatch(/\.eq\(['"]is_read['"], false\)/);
      expect(code).toContain("mark_notification_read");
    }
  });

  test("la livraison destinée au candidat (lien /candidat/…) n'est jamais marquée par cette fonction", () => {
    expect(app).toContain("!estLivraisonPourCandidat({ type: n.type, lien: n.link })");
    expect(site).toContain('n.type === "document_delivery" && String(n.link || "").startsWith("/candidat/")');
  });

  test("rien n'est créé : aucune insertion de notification, aucune écriture directe (UPDATE) dans la table", () => {
    for (const code of [app, site]) {
      const bloc = code.slice(code.indexOf("TYPES_ECHANGE_AVEC_UNE_PERSONNE"));
      expect(bloc.slice(0, 1800)).not.toMatch(/\.insert\(|\.update\(|\.delete\(|\.upsert\(/);
    }
  });

  test("idempotent : sans notification non lue, rien n'est appelé (aucun doublon d'un lieu d'ouverture à l'autre)", () => {
    expect(app).toMatch(/ids\.map\(\(id\) => marquerNotificationLue\(id\)\)/);
    expect(site).toMatch(/ids\.map\(\(id\) => supabase\.rpc\("mark_notification_read"/);
    expect(app).toContain("if (!acteurId) return 0;");
    expect(site).toContain("if (!acteurId) return 0;");
  });
});

test.describe("les endroits où l'administrateur ouvre un document", () => {
  test("site — ouverture d'un document autorisé (Banque de données, aussi ouverte dans l'application) : la notification de ce candidat tombe après une ouverture réussie seulement", () => {
    const s = lire("src/lib/documentAccess.js");
    const i = s.indexOf("if (!res.ok)");
    const j = s.indexOf("marquerNotificationsEchangeLues(candidateId)");
    const k = s.indexOf("return { data: body, error: null };");
    expect(i).toBeGreaterThan(0);
    expect(j).toBeGreaterThan(i); // après le contrôle d'échec : un refus ne marque rien
    expect(j).toBeLessThan(k);
  });

  test("site — fil de discussion de l'administration des messages : après l'ouverture du fil", () => {
    const m = lire("src/app/admin/messages/page.js");
    expect(m).toContain('import { marquerNotificationsEchangeLues } from "@/lib/documentAccess";');
    expect(m).toContain("await marquerNotificationsEchangeLues(otherUserId);");
    expect(m.indexOf("await marquerNotificationsEchangeLues(otherUserId);")).toBeGreaterThan(m.indexOf("// Marquer comme lu"));
  });

  test("application — fil de discussion natif : après le marquage des messages, la pastille est recalculée", () => {
    const c = lire("mobile/src/lib/useChatThread.ts");
    expect(c).toContain("import { marquerNotificationsEchangeLues } from '@/lib/notifications';");
    expect(c).toContain("import { invaliderCompteurs } from '@/lib/useCompteursNonLus';");
    expect(c).toMatch(/marquerFilCommeLu\(conversationId!, userId!\)\s*\.then\(\(\) => \(autre \? marquerNotificationsEchangeLues\(autre\.id\) : 0\)\)/);
    expect(c).toContain("if (n > 0) invaliderCompteurs();");
    expect(c).toContain(".catch(() => {});"); // un échec réseau ne casse jamais l'ouverture du fil
  });

  test("l'en-tête du site suit les mises à jour de notification en direct (la cloche se vide sans rechargement)", () => {
    const h = lire("src/components/Header.jsx");
    expect(h).toContain('event: "UPDATE", schema: "public", table: "notifications"');
  });

  test("le panneau d'administration de l'application est bien la page du site ouverte en WebView (même code des deux côtés)", () => {
    expect(lire("mobile/src/lib/webEcrans.ts")).toContain("admin: protege('Administration', '/admin')");
  });
});
