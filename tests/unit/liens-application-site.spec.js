const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

const lire = (p) => fs.readFileSync(path.join(__dirname, "../..", p), "utf8");

test("iPhone : le fichier d'association déclare l'application et les seules pages partagées, servi en JSON", () => {
  const { applinks } = JSON.parse(lire("public/.well-known/apple-app-site-association"));
  expect(applinks.details[0].appIDs).toEqual(["94TGD9N656.com.ffacilite.mobile"]);
  expect(applinks.details[0].components.map((c) => c["/"])).toEqual(["/offres", "/offres/*", "/marketplace", "/marketplace/produit/*"]);
  const config = lire("next.config.mjs");
  expect(config).toContain('source: "/.well-known/apple-app-site-association"');
  expect(config).toContain('value: "application/json"');
});

test("Android : assetlinks.json garde le paquet et les empreintes d'origine et de Google", () => {
  const [a] = JSON.parse(lire("public/.well-known/assetlinks.json"));
  expect(a.target.package_name).toBe("com.ffacilite.app");
  expect(a.target.sha256_cert_fingerprints[0].startsWith("AB:49:5C:DB")).toBe(true);
  expect(a.relation).toEqual(["delegate_permission/common.handle_all_urls"]);
  expect(a.target.sha256_cert_fingerprints.map((e) => e.slice(0, 5))).toEqual(["AB:49", "90:6E", "2E:ED", "8D:C9"]);
  for (const e of a.target.sha256_cert_fingerprints) expect(e).toMatch(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
});
