// R8 (compression et réécriture du code Android) coupé pour la première version en Expo 58 (décision du 13/12/2026) : activé
// par défaut depuis Expo 58, il peut créer des plantages visibles seulement dans le vrai fichier, jamais dans Expo Go.
// À retirer de app.json après une version testée avec lui.
const { withGradleProperties } = require("expo/config-plugins");

const CLE = "android.enableMinifyInReleaseBuilds";

const reglage = (lignes) => [...lignes.filter((l) => !(l.type === "property" && l.key === CLE)), { type: "property", key: CLE, value: "false" }];

module.exports = (config) =>
  withGradleProperties(config, (c) => {
    c.modResults = reglage(c.modResults);
    return c;
  });
module.exports.reglage = reglage;
