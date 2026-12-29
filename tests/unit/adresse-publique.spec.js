const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

const lire = (p) => fs.readFileSync(path.join(__dirname, "../..", p), "utf8");
const module_ = () => import("../../src/lib/adressePublique.js");
const BASE = "https://ocfhzwwjvljintabxxlg.supabase.co/storage/v1/object";

test("chaque bucket public est réécrit vers ffacilite.com, dans un message entier aussi", async () => {
  const { adressePublique, BUCKETS_PUBLICS } = await module_();
  for (const b of BUCKETS_PUBLICS) expect(adressePublique(`Voici l'affiche : ${BASE}/public/${b}/a/b.webp`)).toBe(`Voici l'affiche : https://ffacilite.com/media/${b}/a/b.webp`);
  expect(adressePublique(null)).toBeNull();
});

test("jamais un bucket privé, une adresse signée ni un autre projet", async () => {
  const { adressePublique, BUCKETS_PUBLICS } = await module_();
  for (const b of ["resumes", "avatars", "covers", "banque-cv", "chat-attachments", "badge-documents", "invoices", "completed_cvs"]) expect(BUCKETS_PUBLICS).not.toContain(b);
  for (const a of [`${BASE}/public/resumes/x.pdf`, `${BASE}/sign/modeles-documents/a.webp?token=x`, "https://autre.supabase.co/storage/v1/object/public/job-offers/a.jpg"]) expect(adressePublique(a)).toBe(a);
});

test("le site redirige seulement la liste blanche, sans passer par la connexion, avec un cache long", () => {
  const c = lire("next.config.mjs");
  expect(c).toContain("/media/:bucket(${BUCKETS_PUBLICS.join(\"|\")})/");
  expect(c).toContain("/storage/v1/object/public/:bucket/:chemin");
  expect(c).toContain('key: "CDN-Cache-Control"');
  expect(lire("src/proxy.js")).toContain("|media/|");
});

test("le message des modèles de documents ne contient jamais « supabase.co »", () => {
  const route = lire("src/app/api/admin/modeles-documents/route.js");
  const corps = /function messagePourModele\(nom, phrase, adresseStockee\) \{[\s\S]*?\n\}/.exec(route.replace(/\r\n/g, "\n"))[0];
  return module_().then(({ adressePublique }) => {
    const message = new Function("adressePublique", `${corps}; return messagePourModele;`)(adressePublique);
    const affiche = `${BASE}/public/modeles-documents/modele-1.webp`;
    for (const phrase of ["", "Je veux {nom}", `Voir ${affiche}`]) expect(message("CV", phrase, affiche)).not.toContain("supabase.co");
  });
});
