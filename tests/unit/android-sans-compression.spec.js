const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/** Première version en Expo 58 : la compression du code Android (R8, activée par défaut) est coupée. */
const APP = path.join(__dirname, "../../mobile");
const app = JSON.parse(fs.readFileSync(path.join(APP, "app.json"), "utf8")).expo;

test("le réglage est branché dans app.json", () => {
  expect(app.plugins).toContain("./plugins/android-sans-compression");
});

test("il remplace la valeur du modèle Android par « false », sans toucher aux autres lignes", () => {
  // expo/config-plugins n'est pas installé à la racine du dépôt : on lit la fonction pure dans le fichier.
  const source = fs.readFileSync(path.join(APP, "plugins/android-sans-compression.js"), "utf8");
  const faux = { exports: {} };
  new Function("require", "module", source)(() => ({ withGradleProperties: (c) => c }), faux);
  const avant = [
    { type: "comment", value: "Enable R8" },
    { type: "property", key: "android.enableMinifyInReleaseBuilds", value: "true" },
    { type: "property", key: "hermesEnabled", value: "true" },
  ];
  expect(faux.exports.reglage(avant)).toEqual([
    { type: "comment", value: "Enable R8" },
    { type: "property", key: "hermesEnabled", value: "true" },
    { type: "property", key: "android.enableMinifyInReleaseBuilds", value: "false" },
  ]);
});
