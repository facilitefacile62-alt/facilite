const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");
const { articleDuMessage, construireReferenceArticle, dernierArticleCite, creerEnvoiUnique } = require("../../src/lib/discussionArticle.js");

/**
 * Locaux : le vendeur doit savoir de quel article on lui parle. La carte (photo, nom, prix) part avant tout premier envoi, même
 * un vocal ou une photo, et la notification dit « À propos de : … ».
 */
const lire = (p) => fs.readFileSync(path.join(__dirname, "../..", p), "utf8").replace(/\r\n/g, "\n");
const ART = "11111111-2222-4333-8444-555555555555";
const AUTRE = "99999999-2222-4333-8444-555555555555";
const carte = (id) => construireReferenceArticle({ titre: "Kit Soin", articleId: id, prix: 6500, origine: "https://ffacilite.com" });

test("la carte : 2 lignes (nom, prix, lien), sans question toute faite que la carte cacherait", () => {
  expect(carte(ART)).toBe(`Bonjour, je suis intéressé(e) par votre article « Kit Soin » (6 500 FCFA).\nLien : https://ffacilite.com/marketplace?article=${ART}`);
  expect(articleDuMessage(carte(ART))).toBe(ART);
});

test("sans identifiant d'article valable : pas de carte", () => {
  for (const articleId of [null, "", "abcdef12", "x\"><script>"]) expect(carte(articleId)).toBe("");
  expect(construireReferenceArticle({ titre: "", articleId: ART, origine: "https://ffacilite.com" })).toBe("");
});

test("une nouvelle carte seulement quand l'article change : on compare avec le DERNIER article cité", () => {
  expect(dernierArticleCite([])).toBeNull();
  expect(dernierArticleCite([{ text: "Salut" }])).toBeNull();
  expect(dernierArticleCite([{ text: carte(ART) }, { text: "Encore là ?" }])).toBe(ART);
  expect(dernierArticleCite([{ text: carte(ART) }, { text: carte(AUTRE) }, { text: "ok" }])).toBe(AUTRE);
});

test("l'envoi de la carte ne part qu'une fois, même demandé deux fois en même temps", async () => {
  let appels = 0;
  let finir;
  const envoyer = creerEnvoiUnique(() => {
    appels += 1;
    return new Promise((r) => (finir = r));
  });
  const premiere = envoyer();
  const seconde = envoyer();
  await new Promise((r) => setTimeout(r, 0));
  finir(true);
  expect(await premiere).toBe(true);
  expect(await seconde).toBe(true);
  expect(await envoyer()).toBe(true);
  expect(appels).toBe(1);
});

test("après un échec (réseau, refus), la demande suivante retente", async () => {
  let essais = 0;
  const envoyer = creerEnvoiUnique(async () => {
    essais += 1;
    if (essais === 1) throw new Error("réseau");
    return essais > 2;
  });
  expect(await envoyer()).toBe(false);
  expect(await envoyer()).toBe(false);
  expect(await envoyer()).toBe(true);
  expect(essais).toBe(3);
});

test("la messagerie : la carte passe avant le texte, le vocal et le fichier ; plus de photo seule envoyée à l'arrivée", () => {
  const c = lire("src/app/messagerie/MessagerieClient.js");
  const texte = c.slice(c.indexOf("const handleSendMessage = "), c.indexOf("const handleContactSupport = "));
  expect(texte.indexOf("await envoyerLaCarteDAbord(")).toBeGreaterThan(-1);
  expect(texte.indexOf("await envoyerLaCarteDAbord(")).toBeLessThan(texte.indexOf("await sendMessage("));
  // Vocaux, photos et documents passent tous par sendAttachmentMessage.
  const piece = c.slice(c.indexOf("const sendAttachmentMessage = "));
  expect(piece.indexOf("await envoyerLaCarteDAbord(")).toBeLessThan(piece.indexOf('supabase.from("messages").insert('));
  expect(piece.slice(0, piece.indexOf("prevenirDestinataire("))).not.toContain("created_at:");
  expect(c).toContain("await carteArticleRef.current.envoyer();");
  expect(c).not.toContain("Photo de l'article");
  expect(c).not.toContain('searchParams.get("photo")');
});

// --- La notification ---
const CONV = "c0000000-0000-4000-8000-00000000000c";
// Base simulée : les filtres sont réellement appliqués, dont « ilike » et le tri.
function base(tables) {
  return {
    from(table) {
      let lignes = [...(tables[table] || [])], compter = false;
      const c = {
        select: (_c, o) => ((compter = !!o?.head), c),
        eq: (k, v) => ((lignes = lignes.filter((l) => l[k] === v)), c),
        ilike: (k, motif) => {
          const re = new RegExp("^" + motif.split("%").map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[\\s\\S]*") + "$", "i");
          lignes = lignes.filter((l) => re.test(l[k] || ""));
          return c;
        },
        order: (k, o) => ((lignes = [...lignes].sort((a, b) => (a[k] < b[k] ? -1 : 1) * (o?.ascending === false ? -1 : 1))), c),
        lt: (k, v) => ((lignes = lignes.filter((l) => l[k] < v)), c),
        or: () => c,
        limit: (n) => ((lignes = lignes.slice(0, n)), c),
        maybeSingle: async () => ({ data: lignes[0] || null, error: null }),
        then: (r) => r(compter ? { count: lignes.length } : { data: lignes, error: null }),
      };
      return c;
    },
  };
}
let numero = 0;
const message = (extra) => ({
  id: `b0000000-0000-4000-8000-${String(++numero).padStart(12, "0")}`,
  sender_id: "acheteur",
  receiver_id: "vendeur",
  conversation_id: CONV,
  type_discussion: "MARKETPLACE",
  created_at: new Date(Date.now() - 60_000 + numero * 100).toISOString(),
  is_read: false,
  content: "Salut",
  attachment_type: null,
  ...extra,
});

async function notifier(messages, articles) {
  const { notifierMessage } = await import("../../src/lib/push/message.js");
  const recu = [];
  await notifierMessage(base({ messages, marketplace_items: articles }), "acheteur", messages.at(-1).id, { envoyer: async (_a, _u, _t, o) => recu.push(o) });
  return recu[0];
}
const KIT = [{ id: ART, titre: "Kit Soin Dentaire", prix_xof: 6500 }];

test("la première carte : « À propos de : [article] », sans le long texte", async () => {
  expect((await notifier([message({ content: carte(ART) })], KIT)).corps).toBe("À propos de : Kit Soin Dentaire");
});

test("une seule fois par discussion et par article : carte renvoyée, texte ou vocal ensuite ne le redisent pas", async () => {
  const deja = () => message({ content: carte(ART), is_read: true });
  expect((await notifier([deja(), message({ content: carte(ART) })], KIT)).corps || "").not.toContain("À propos de");
  expect((await notifier([deja(), message({ content: "Dispo ?" })], KIT)).corps).toBe("Dispo ?");
  expect((await notifier([deja(), message({ content: "🎙️ Note vocale", attachment_type: "audio" })], KIT)).corps).toBe("🎤 Message vocal");
  // Revenir sur un article déjà annoncé, après un autre, ne le redit pas non plus.
  expect((await notifier([deja(), message({ content: carte(AUTRE), is_read: true }), message({ content: carte(ART) })], KIT)).corps || "").not.toContain("À propos de");
});

test("un autre article est annoncé ; un titre posé par défaut donne le prix", async () => {
  const articles = [...KIT, { id: AUTRE, titre: "Article Boutique", prix_xof: 4500 }];
  expect((await notifier([message({ content: carte(ART), is_read: true }), message({ content: carte(AUTRE) })], articles)).corps).toBe("À propos de : un article à 4 500 FCFA");
});

test("sans article cité, article retiré, ou hors de Locaux : le texte comme avant", async () => {
  expect((await notifier([message({})], KIT)).corps).toBe("Salut");
  expect((await notifier([message({ content: carte(ART), is_read: true }), message({})], [])).corps).toBe("Salut");
  expect((await notifier([message({ content: carte(ART), is_read: true }), message({ type_discussion: "OFFRE" })], KIT)).corps).toBe("Salut");
});
