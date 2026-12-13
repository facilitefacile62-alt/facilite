const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Identifiants de l'application : Android = com.ffacilite.app (l'application DÉJÀ publiée sur Google Play, que la nouvelle version met à jour),
 * iPhone = com.ffacilite.mobile (inchangé). Le fichier assetlinks.json du site déclare le même identifiant Android.
 */
const racine = path.join(__dirname, "../..");
const json = (p) => JSON.parse(fs.readFileSync(path.join(racine, p), "utf8"));

test("le package Android est celui de l'application publiée, l'identifiant iPhone ne change pas", () => {
  const { expo } = json("mobile/app.json");
  expect(expo.android.package).toBe("com.ffacilite.app");
  expect(expo.ios.bundleIdentifier).toBe("com.ffacilite.mobile");
});

test("assetlinks.json déclare le même identifiant Android", () => {
  const liens = json("public/.well-known/assetlinks.json");
  expect(liens[0].target.package_name).toBe(json("mobile/app.json").expo.android.package);
});

test("le schéma de redirection de connexion ne dépend pas de l'identifiant Android", () => {
  const { expo } = json("mobile/app.json");
  expect(expo.scheme).toBe("facilite");
  expect(JSON.stringify(expo.android)).not.toContain("com.ffacilite.mobile");
});

test("versions : Android 2.0.5, code 15 (la 2.0.3, code 13, est publiée ; le 14 a servi à la 2.0.4) ; iPhone 1.0 ; EAS lit la version en local", () => {
  const { expo } = json("mobile/app.json");
  expect(expo.version).toBe("2.0.5");
  expect(expo.android.versionCode).toBe(15);
  expect(expo.ios.version).toBe("1.0");
  const eas = json("mobile/eas.json");
  expect(eas.cli.appVersionSource).toBe("local");
  expect(eas.build.production.autoIncrement).toBeUndefined();
});

test("le profil de production fabrique un .aab (pas d'APK), en distribution store, avec l'environnement production d'EAS", () => {
  const prod = json("mobile/eas.json").build.production;
  expect(prod.distribution).toBe("store");
  expect(prod.environment).toBe("production");
  expect(prod.android?.buildType).toBeUndefined(); // par défaut : app-bundle (.aab)
  expect(json("mobile/eas.json").build.preview.android.buildType).toBe("apk");
});
