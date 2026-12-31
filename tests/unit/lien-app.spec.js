const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/** Lien unique ffacilite.com/app : qui est redirigé, vers où, et qui voit la page. Aucun réseau, aucune base. */
const racine = path.join(__dirname, "../..");
const lire = (p) => fs.readFileSync(path.join(racine, p), "utf8").replace(/\r\n/g, "\n");
const lien = () => import("../../src/lib/lienApp.js");

const APPLE = "https://apps.apple.com/app/id6825826846";
const PLAY = "https://play.google.com/store/apps/details?id=com.ffacilite.app";

const WEBKIT = "AppleWebKit/605.1.15 (KHTML, like Gecko)";
const BLINK = "AppleWebKit/537.36 (KHTML, like Gecko)";
const VERS_APPLE = {
  "iPhone Safari": `Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) ${WEBKIT} Version/18.2 Mobile/15E148 Safari/604.1`,
  "iPhone Chrome": `Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) ${WEBKIT} CriOS/131.0 Mobile/15E148 Safari/604.1`,
  "iPad qui s'annonce comme iPad": `Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) ${WEBKIT} Version/17.0 Mobile/15E148 Safari/604.1`,
};
const VERS_PLAY = {
  "Android Chrome": `Mozilla/5.0 (Linux; Android 10; K) ${BLINK} Chrome/140.0.0.0 Mobile Safari/537.36`,
  "Android Samsung": `Mozilla/5.0 (Linux; Android 13; SM-A145F) ${BLINK} SamsungBrowser/23.0 Chrome/115.0 Mobile Safari/537.36`,
  "Android Firefox": "Mozilla/5.0 (Android 14; Mobile; rv:128.0) Gecko/128.0 Firefox/128.0",
  "tablette Android": `Mozilla/5.0 (Linux; Android 10; K) ${BLINK} Chrome/140.0.0.0 Safari/537.36`,
};
const VOIENT_LA_PAGE = {
  "ordinateur Windows": `Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${BLINK} Chrome/140.0 Safari/537.36`,
  "Mac, ou iPad qui se présente comme un Mac": `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${WEBKIT} Version/18.0 Safari/605.1.15`,
  "Instagram sur iPhone": `Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) ${WEBKIT} Mobile/15E148 Instagram 300.0.0.0`,
  "TikTok sur iPhone": `Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) ${WEBKIT} Mobile/15E148 musical_ly_32.0.0`,
  "Facebook sur Android": `Mozilla/5.0 (Linux; Android 13; SM-A145F; wv) ${BLINK} Version/4.0 Chrome/120.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/440.0]`,
  "WebView Android inconnue": `Mozilla/5.0 (Linux; Android 13; SM-A145F; wv) ${BLINK} Version/4.0 Chrome/120.0 Mobile Safari/537.36`,
  "WebView iOS inconnue": `Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) ${WEBKIT} Mobile/15E148`,
  "aperçu WhatsApp": "WhatsApp/2.24.1.1 A",
  "aperçu Facebook": "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
  "aperçu iMessage": `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_11_1) ${WEBKIT} Version/9.0.1 Safari/601.2.4 facebookexternalhit/1.1 Facebot Twitterbot/1.0`,
  "aperçu Telegram": "TelegramBot (like TwitterBot)",
  "Googlebot sur téléphone": `Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X) ${BLINK} Chrome/140.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)`,
  "identification vide": "",
};

test.describe("destination selon l'appareil", () => {
  test("iPhone et iPad vers l'App Store, Android vers Google Play", async () => {
    const { destinationApp } = await lien();
    for (const [nom, ua] of Object.entries(VERS_APPLE)) expect(destinationApp(ua), nom).toBe(APPLE);
    for (const [nom, ua] of Object.entries(VERS_PLAY)) expect(destinationApp(ua), nom).toBe(PLAY);
  });

  test("ordinateur, navigateurs intégrés, robots d'aperçu et cas douteux : la page, sans redirection", async () => {
    const { destinationApp } = await lien();
    for (const [nom, ua] of Object.entries(VOIENT_LA_PAGE)) expect(destinationApp(ua), nom).toBeNull();
    expect(destinationApp(undefined)).toBeNull();
    expect(destinationApp(null)).toBeNull();
  });

  test("sans numéro Apple valable : ni redirection ni bouton App Store, Android inchangé", async () => {
    const { destinationApp, lienAppStore } = await lien();
    for (const numero of ["", "123", "abc6825826846", "6825826846?x=1"]) {
      expect(lienAppStore(numero), numero).toBeNull();
      expect(destinationApp(VERS_APPLE["iPhone Safari"], numero), numero).toBeNull();
      expect(destinationApp(VERS_PLAY["Android Chrome"], numero), numero).toBe(PLAY);
    }
  });
});

test.describe("proxy /app", () => {
  let proxy, NextRequest;
  test.beforeAll(() => {
    // Valeurs factices : /app répond avant tout appel à la base.
    process.env.NEXT_PUBLIC_SUPABASE_URL ||= "http://127.0.0.1:9";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= "cle-factice";
    ({ NextRequest } = require("next/server"));
    proxy = require("../../src/proxy.js").default;
  });
  const appeler = (ua) => proxy(new NextRequest("https://ffacilite.com/app", { headers: { "user-agent": ua } }));

  test("redirection temporaire et jamais gardée en cache", async () => {
    for (const [ua, cible] of [[VERS_APPLE["iPhone Safari"], APPLE], [VERS_PLAY["Android Chrome"], PLAY]]) {
      const r = await appeler(ua);
      expect(r.status).toBe(307);
      expect(r.headers.get("location")).toBe(cible);
      expect(r.headers.get("cache-control")).toBe("no-store");
      expect(r.headers.get("vary")).toBe("User-Agent");
    }
  });

  test("les autres reçoivent la page (ni redirection ni connexion demandée), marquée « page seule »", async () => {
    for (const [nom, ua] of Object.entries(VOIENT_LA_PAGE)) {
      const r = await appeler(ua);
      expect(r.status, nom).toBe(200);
      expect(r.headers.get("location"), nom).toBeNull();
      expect(r.headers.get("x-middleware-request-x-page-seule"), nom).toBe("1");
    }
  });
});

test.describe("page et mise en page", () => {
  test("aperçu du lien : titre, description courte, image présente et légère", () => {
    const page = lire("src/app/app/page.js");
    expect(page).toContain("openGraph");
    expect(page).toContain('url: "/lien-app/partage.jpg"');
    for (const [f, max] of [["public/lien-app/partage.jpg", 300], ["public/lien-app/mascottes.webp", 100]]) {
      expect(fs.statSync(path.join(racine, f)).size / 1024, f).toBeLessThan(max);
    }
  });

  test("les trois choix, aucune promesse « bientôt », aucun traceur ni formulaire", () => {
    const page = lire("src/app/app/page.js");
    expect(page).toContain("href={lienApple}");
    expect(page).toContain("href={LIEN_GOOGLE_PLAY}");
    expect(page).toContain("Continuer sur le site");
    expect(page).not.toMatch(/bient[oô]t|clarity|plausible|<form|<input|document\.cookie/i);
  });

  test("« page seule » : pas d'habillage, pas de fenêtres flottantes, pas de mesure d'audience", () => {
    const layout = lire("src/app/layout.js");
    expect(layout).toContain('pageSeule = enTetes.get("x-page-seule") === "1"');
    expect(layout).toContain("avecMesure = !pageSeule && mesureAudienceAutorisee(");
    expect(layout).toContain("{!sansHabillage && <Header />}");
    expect(layout).toContain("{!pageSeule && <GlobalModals />}");
  });
});
