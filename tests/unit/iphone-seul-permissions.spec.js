const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Première version iPhone : téléphone seulement, et aucune permission annoncée qui ne serve pas (Apple refuse les textes par défaut en anglais
 * et les modes d'arrière-plan inutilisés).
 */
const racine = path.join(__dirname, "../..");
const expo = JSON.parse(fs.readFileSync(path.join(racine, "mobile/app.json"), "utf8")).expo;
const reglage = (nom) => (expo.plugins.find((p) => Array.isArray(p) && p[0] === nom) || [])[1] || {};

test("iPhone seulement", () => {
  expect(expo.ios.supportsTablet).toBe(false);
});

test("le texte de position dit les vrais usages, et les autres textes de position sont supprimés", () => {
  const position = reglage("expo-location");
  for (const mot of ["offres", "boutiques", "itinéraire", "votre boutique sur la carte"]) expect(position.locationWhenInUsePermission).toContain(mot);
  for (const cle of ["locationAlwaysAndWhenInUsePermission", "locationAlwaysPermission", "motionUsagePermission", "locationFullAccuracyPermission"]) {
    expect(position[cle], cle).toBe(false);
  }
});

test("pas de son en arrière-plan : l'application n'en joue pas", () => {
  expect(reglage("expo-audio").enableBackgroundPlayback).toBe(false);
  const sources = [];
  const lire = (dossier) => {
    for (const e of fs.readdirSync(dossier, { withFileTypes: true })) {
      const p = path.join(dossier, e.name);
      if (e.isDirectory()) lire(p);
      else if (/\.tsx?$/.test(e.name)) sources.push(fs.readFileSync(p, "utf8"));
    }
  };
  lire(path.join(racine, "mobile/src"));
  expect(sources.join("\n")).not.toMatch(/shouldPlayInBackground|setActiveForLockScreen|allowsBackgroundRecording/);
});
