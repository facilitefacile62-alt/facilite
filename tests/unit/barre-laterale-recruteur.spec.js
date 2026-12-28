const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/**
 * Espace Recruteur — 06/12/2026, demande de l'utilisateur : « la barre latérale comme celle de l'admin, avec les éléments dedans ».
 * Ces tests relisent les sources ; l'affichage a été mesuré dans un navigateur (ordinateur 1280 px, téléphone 390 px).
 */
const racine = path.join(__dirname, "../..");
const lire = (p) => fs.readFileSync(path.join(racine, p), "utf8").replace(/\r\n/g, "\n");

test("Espace Recruteur : les six onglets sont dans la barre latérale (plus de bandeau d'onglets ni d'en-tête fixe en haut)", () => {
  const s = lire("src/components/RecruteurSidebar.jsx");
  for (const id of ["vue-ensemble", "offres", "candidatures", "cvtheque", "rag-matching", "profil"]) expect(s).toContain(`id: "${id}"`);
  expect(s).toContain("hidden md:flex w-72 flex-shrink-0 bg-white border-r border-gray-200 flex-col h-screen sticky top-0"); // même colonne que AdminSidebar
  expect(s).toContain("md:hidden fixed top-4 left-4 z-40"); // tiroir sur téléphone
  expect(s).toContain("onClick={handleGlobalSignOut}");
  expect(s).toContain('href="/messagerie"');
  expect(s).toContain("Publier une offre");
  // un recruteur non vérifié n'a aucun onglet ni bouton « Publier »
  expect(s).toContain("{verifie && (");

  const p = lire("src/app/recruteur/page.js");
  expect(p).toContain('import RecruteurSidebar from "@/components/RecruteurSidebar";');
  expect(p).toContain("<RecruteurSidebar");
  expect(p).toContain("ongletActif={activeTab}");
  expect(p).toContain("onChoisirOnglet={setActiveTab}");
  expect(p).toContain("verifie={!!recruiterVerified}");
  expect(p).not.toContain("{/* Header Nav */}");
  expect(p).not.toContain("{/* Onglets */}");
  expect(p).not.toContain('className="flex bg-white p-1.5 rounded-2xl border border-gray-200 shadow-xs mb-8 max-w-2xl overflow-x-auto"');
  // les contenus des six onglets sont toujours là, commandés par le même état
  for (const id of ["vue-ensemble", "offres", "candidatures", "cvtheque", "rag-matching", "profil"]) expect(p).toContain(`{activeTab === "${id}" && (`);
});

test("la banque d'information de l'administration (CV importés sans compte) n'est PAS ouverte aux recruteurs : aucun lien, aucune route", () => {
  const s = lire("src/components/RecruteurSidebar.jsx");
  expect(s).not.toContain("banque-donnees");
  expect(s).not.toContain("banque-cv");
  expect(lire("src/app/recruteur/page.js")).not.toContain("/api/admin/banque-cv");
});
