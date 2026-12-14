import { createElement, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Platform, View, type StyleProp, type ViewStyle } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { versionBoutique } from '@/lib/featureFlagsLogique';

// Carte Leaflet + tuiles OpenStreetMap dans une WebView — le même moteur que
// le site (src/components/CarteBoutiques.jsx, Leaflet 1.9.4, circleMarker
// uniquement : les icônes PNG par défaut de Leaflet sont bloquées par la CSP
// du site, et inutiles ici). Aucun module de carte natif n'est installé ;
// react-native-webview, lui, l'est déjà.
//
// Les marqueurs sont mis à jour par injection (window.majMarqueurs) plutôt
// qu'en rechargeant la page : le suivi de livraison les déplace toutes les
// quelques secondes, un rechargement ferait perdre le zoom et le déplacement
// de l'utilisateur.
//
// Sur le web (aperçu local), la WebView native n'existe pas : une iframe
// srcDoc sert le même document.
export type MarqueurCarte = {
  id: string;
  lat: number;
  lng: number;
  couleur: string;
  /** Rayon en pixels (défaut 9). */
  rayon?: number;
  /** Étiquette permanente à côté du point. */
  libelle?: string;
  /** Anneau pulsé autour du point (position de l'utilisateur, du livreur). */
  halo?: boolean;
  /** Pastille à compteur (ex. nombre d'offres d'une ville) à la place du point. */
  compteur?: number;
  /**
   * Marqueur « boutique » façon site (Locaux) : avatar rond dans un anneau coloré, avec au-dessus la
   * pastille sombre « ● Nom · Quartier ». `moi` = « Vous êtes ici » (anneau bleu, pastille bleue dessous).
   */
  avatar?: {
    /** Image de l'avatar (data URI SVG de l'avatar Bitmoji de la boutique). */
    uri?: string;
    /** Photo de l'article cherché, affichée à la place de l'avatar. */
    photo?: string;
    /** Repli sans avatar : emoji (comme le site). */
    emoji?: string;
    /** Couleur de l'anneau. */
    bordure: string;
    /** Texte gris après le nom (quartier). */
    sous?: string;
    selectionne?: boolean;
    /** Pastille de statut verte (boutique active) ou grise. */
    actif?: boolean;
    moi?: boolean;
    /** Décalage horizontal en pixels (deux marqueurs posés au même endroit, ex. offres et candidatures). */
    dx?: number;
  };
};

/** Bulle d'aperçu posée AU-DESSUS du rond d'une boutique (comme la carte Locaux du site). */
export type PopupBoutique = {
  /** Identifiant du marqueur auquel la bulle est attachée (pour suivre son écartement). */
  cle?: string;
  lat: number;
  lng: number;
  /** Même décalage que le marqueur de la bulle. */
  dx?: number;
  titre: string;
  sous?: string;
  /** Icône de profil de la boutique (en-tête de la bulle regroupée) : image (data URI) ou emoji de repli. */
  avatar?: { uri?: string; emoji?: string; bordure?: string };
  /** Bouton vert sous la liste (ex. « Itinéraire »), renvoyé à l'application par son identifiant. */
  action?: { id: string; libelle: string; icone?: string };
  /** La bulle s'ouvre sous la boutique. */
  versLeBas?: boolean;
  /** Second bouton, plus clair, sous le premier (ex. « Démarrer »). */
  action2?: { id: string; libelle: string; icone?: string };
  /** null = chargement des articles en cours. */
  articles: { id: string; titre: string; prix: string; photo?: string; icone?: string; boutiqueId?: string }[] | null;
};

/** Trajet tracé sur la carte (ex. « M'y rendre ») ; `approximatif` = ligne droite en pointillés. */
export type TrajetCarte = { points: [number, number][]; approximatif?: boolean; /** Marges (px) du cadrage du trajet. */ cadre?: { haut: number; bas: number; cote: number }; /** Nom de la destination, écrit à côté du repère rouge (comme Google Maps). */ destinationNom?: string; /** Emplacement réel de la destination : le repère s'y pose, relié au bout de la route par des pointillés. */ destination?: { lat: number; lng: number }; /** Autres trajets, en clair, avec leur différence de durée ; un appui en fait le trajet principal. */ alternatives?: { points: [number, number][]; libelle: string }[]; /** Guidage en cours : trait épais cyan et la carte n'est pas recadrée sur le trajet. */ navigation?: boolean };

export type CentreCarte = { lat: number; lng: number };

import { REGIONS_CARTE } from '@/lib/regionsCarte';

const LEAFLET_CSS = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.css';
const LEAFLET_JS = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.js';
// Plan clair aux couleurs proches de Google Maps (Esri World Street Map, sans clé). CARTO « Voyager » a été essayé : il exige
// maintenant une clé d'API et affiche un filigrane « API KEY REQUIRED ».
const TUILES = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}';
// Vue satellite façon Google Maps (photo aérienne + noms de lieux par-dessus) : fonds Esri World Imagery et Esri Reference.
const TUILES_SATELLITE = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const TUILES_NOMS = 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}';

function documentHtml(centre: CentreCarte, zoom: number, sombre: boolean, interactive: boolean, regrouper: boolean, regions: boolean, margeHaut: number, margeBas: number, satellite: boolean): string {
  return `<!doctype html>
<html><head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />
<link rel="stylesheet" href="${LEAFLET_CSS}" />
<style>
  html, body { overflow: hidden; }
  html, body, #carte { margin: 0; padding: 0; height: 100%; width: 100%; background: var(--fond, ${sombre ? '#1b2330' : '#e8e4da'}); }
  /* Brume d'horizon (guidage en vue 3D) : le haut de l'écran se fond dans la couleur du fond, là où le cadre incliné de la carte se termine. Hauteur réglée par le script (majBrume). */
  #brume { position: fixed; left: 0; right: 0; top: 0; height: 0; pointer-events: none; z-index: 1000; opacity: 0; transition: opacity .6s ease; background: linear-gradient(to bottom, var(--fond, ${sombre ? '#1b2330' : '#e8e4da'}) 0, var(--fond, ${sombre ? '#1b2330' : '#e8e4da'}) var(--brume-plein, 90px), transparent 100%); }
  .leaflet-control-attribution { font-size: 9px; opacity: .7; }
  /* Le filtre « nuit » se pose IMAGE PAR IMAGE, jamais sur toute la couche : pendant le guidage la carte est un carré de près de 3 000 points de côté, et un filtre posé dessus d'un coup
     demandait à l'iPhone une surface trop grande — l'écran devenait noir au premier geste (signalé le 13/12/2026). Même rendu à l'écran. */
  body.sombre .leaflet-tile { filter: invert(1) hue-rotate(180deg) brightness(.95) contrast(.9); }
  .etiquette { background: rgba(0,0,0,.72); color: #fff; border: 0; border-radius: 10px; padding: 2px 7px; font: 700 11px system-ui, sans-serif; box-shadow: none; }
  .etiquette:before { display: none; }
  .bulle-regroupement { background: none; border: 0; }
  .region-nom { background: none; border: 0; pointer-events: none; }
  .region-nom span { display: block; width: 140px; text-align: center; font: 800 11px system-ui, sans-serif; letter-spacing: .14em; text-transform: uppercase; white-space: nowrap; color: ${sombre ? 'rgba(255,255,255,.68)' : 'rgba(30,41,59,.62)'}; text-shadow: ${sombre ? '0 1px 3px rgba(0,0,0,.9), 0 0 6px rgba(0,0,0,.6)' : '0 1px 2px rgba(255,255,255,.9)'}; }
  .zoom-proche .region-nom span { opacity: .4; }
  .marqueur-avatar { background: none; border: 0; }
  .marqueur-avatar.leaflet-interactive { pointer-events: none; }
  .marqueur-avatar .rond-cliquable { pointer-events: auto; }
  .popup-boutique .leaflet-popup-content-wrapper { background: #fff; border-radius: 22px; padding: 0 0 18px; box-shadow: 0 14px 34px rgba(0,0,0,.5); }
  .popup-boutique .leaflet-popup-content { margin: 0; width: auto !important; }
  .popup-boutique .leaflet-popup-tip { background: #fff; }
  .pb-tete { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; padding: 12px 12px 6px 16px; }
  .pb-nom { font: 900 15px system-ui, sans-serif; color: #111; max-width: 190px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; cursor: pointer; }
  .pb-lieu { font: 700 12px system-ui, sans-serif; color: #2563EB; margin-top: 2px; }
  .pb-x { width: 30px; height: 30px; border-radius: 9999px; background: #EFEDE7; color: #111; display: flex; align-items: center; justify-content: center; font: 700 15px system-ui, sans-serif; cursor: pointer; flex: none; }
  .pb-liste { touch-action: pan-x; display: flex; gap: 10px; overflow-x: auto; padding: 2px 12px 10px; max-width: 250px; -webkit-overflow-scrolling: touch; scrollbar-width: none; }
  .pb-liste::-webkit-scrollbar { display: none; }
  .pb-art { flex: none; width: 96px; cursor: pointer; }
  .pb-photo { position: relative; width: 96px; height: 96px; border-radius: 14px; overflow: hidden; background: #E4DED2; }
  .pb-photo img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .pb-prix { max-width: 100px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; position: absolute; left: 6px; bottom: 6px; background: rgba(17,24,39,.88); color: #fff; border-radius: 9999px; padding: 2px 8px; font: 800 11px system-ui, sans-serif; }
  .pb-titre { margin-top: 6px; font: 800 12px system-ui, sans-serif; color: #111; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .popup-carrousel .leaflet-popup-content-wrapper { border-radius: 18px; padding: 0 0 8px; }
  .popup-carrousel .pb-nom { max-width: 150px; font-size: 13px; }
  .popup-carrousel .pb-compte { font: 700 11px system-ui, sans-serif; color: #059669; margin-top: 2px; white-space: nowrap; }
  .popup-carrousel .pb-conteneur { position: relative; width: 190px; }
  .popup-carrousel .pb-liste { width: 168px; max-width: 168px; margin: 0 auto; padding: 2px 0 6px; gap: 8px; }
  .popup-carrousel .pb-art { width: 80px; }
  .popup-carrousel .pb-photo { width: 80px; height: 96px; }
  .popup-carrousel .pb-titre { font-size: 10.5px; }
  /* Un seul couple de boutons sous les produits (modèle du 14/11/2026) : Itinéraire plein, Démarrer clair bordé, côte à côte. */
  .popup-carrousel .pb-actions { display: flex; gap: 8px; padding: 6px 12px 4px; }
  .popup-carrousel .pb-bt { flex: 1; min-width: 0; height: 40px; border-radius: 999px; display: flex; align-items: center; justify-content: center; gap: 4px; padding: 0 4px; font: 800 11.5px system-ui, sans-serif; cursor: pointer; white-space: nowrap; box-sizing: border-box; }
  .popup-carrousel .pb-bt svg { flex: none; }
  .popup-carrousel .pb-bt-it { background: #10B981; color: #fff; }
  .popup-carrousel .pb-bt-dem { background: #D1FAE5; color: #065F46; border: 1.5px solid #10B981; }
  .popup-carrousel .pb-fenetre-ic { width: 140px; margin: 0 auto 4px; overflow: hidden; height: 30px; position: relative; }
  .popup-carrousel .pb-piste-ic { position: relative; height: 30px; }
  .popup-carrousel .pb-ic { position: absolute; top: 1px; left: 0; width: 26px; height: 26px; border-radius: 9999px; overflow: hidden; background: #fff; border: 2px solid #E2E8F0; box-sizing: border-box; display: flex; align-items: center; justify-content: center; font-size: 14px; line-height: 1; padding: 0; }
  .popup-carrousel .pb-ic img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .popup-bas .leaflet-popup-tip-container { top: auto; bottom: 100%; margin-top: 0; margin-bottom: -1px; transform: rotate(180deg); }
  .pb-fleche { position: absolute; top: 40px; width: 28px; height: 28px; border-radius: 9999px; background: #fff; color: #0f172a; font: 900 20px/26px system-ui, sans-serif; text-align: center; box-shadow: 0 2px 8px rgba(0,0,0,.35); cursor: pointer; z-index: 5; display: none; }
  .pb-action { display: block; margin: 0 14px 0; padding: 10px 0; border-radius: 14px; background: #10B981; color: #fff; text-align: center; font: 800 13px system-ui, sans-serif; cursor: pointer; }
  .pb-action2 { margin-top: 6px; background: #CCFBF1; color: #0F766E; }
  .pb-vide { padding: 8px 16px 16px; font: 600 12px system-ui, sans-serif; color: rgba(0,0,0,.5); }
  @keyframes pulse { 0% { r: 9; opacity: .5 } 100% { r: 26; opacity: 0 } }
</style>
</head><body class="${sombre ? 'sombre' : ''}">
<div id="carte"></div>
<div id="brume"></div>
<script src="${LEAFLET_JS}"></script>
<script>
  var carte = L.map('carte', { zoomControl: false, attributionControl: true, dragging: ${interactive}, touchZoom: ${interactive}, scrollWheelZoom: ${interactive}, doubleClickZoom: ${interactive}, boxZoom: false, keyboard: false })
    .setView([${centre.lat}, ${centre.lng}], ${zoom});
  // Plus de lien « Leaflet » en bas à droite : un balayage qui finissait dessus ouvrait un site web à la place de la carte (on « quittait la page »).
  carte.attributionControl.setPrefix(false);
  ${satellite
    ? "L.tileLayer('" + TUILES_SATELLITE + "', { maxZoom: 19, attribution: 'Imagery &copy; Esri' }).addTo(carte); L.tileLayer('" + TUILES_NOMS + "', { maxZoom: 19 }).addTo(carte);"
    : "L.tileLayer('" + TUILES + "', { maxZoom: 19, attribution: 'Map &copy; Esri, HERE, Garmin, OpenStreetMap contributors' }).addTo(carte);"}
  var SATELLITE = ${satellite};
  var CLAIR = ${!sombre && !satellite};
  var couche = L.layerGroup().addTo(carte);
  // Limites et noms des 14 régions du Sénégal (OCHA / geoBoundaries) : contour coloré, léger voile, nom au centre.
  var REGIONS = ${regions ? JSON.stringify(REGIONS_CARTE) : 'null'};
  if (REGIONS) {
    carte.createPane('regions');
    carte.getPane('regions').style.zIndex = 250;
    carte.attributionControl.addAttribution('Limites : OCHA / geoBoundaries');
    var PALETTE = ['#38BDF8', '#F59E0B', '#34D399', '#F472B6', '#A78BFA', '#FB923C', '#2DD4BF', '#FACC15', '#60A5FA', '#F87171', '#4ADE80', '#C084FC', '#22D3EE', '#FDBA74'];
    REGIONS.forEach(function (r, i) {
      var c = PALETTE[i % PALETTE.length];
      L.polygon(r.poly, { pane: 'regions', color: c, weight: 1.8, opacity: .9, dashArray: '6 5', fillColor: c, fillOpacity: ${sombre ? 0.07 : 0.12}, interactive: false }).addTo(carte);
      L.marker(r.centre, { icon: L.divIcon({ className: 'region-nom', html: '<span>' + esc(r.nom) + '</span>', iconSize: [140, 16], iconAnchor: [70, 8] }), interactive: false, keyboard: false, zIndexOffset: -1000 }).addTo(carte);
    });
    var suivreZoomRegions = function () { carte.getContainer().classList.toggle('zoom-proche', carte.getZoom() >= 12); };
    carte.on('zoomend', suivreZoomRegions);
    suivreZoomRegions();
  }
  function envoyer(id) {
    var msg = String(id);
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(msg);
    else if (window.parent) window.parent.postMessage({ marqueur: msg }, '*');
  }
  // Regroupement : des marqueurs qui se recouvrent à l'écran (moins de SEUIL px)
  // deviennent UNE pastille portant leur nombre, au barycentre ; un appui zoome
  // sur le groupe (il se sépare de lui-même). Au zoom maximal, des boutiques
  // exactement au même endroit ne se séparent jamais : l'appui renvoie alors
  // « groupe:id1,id2 » à l'application.
  var REGROUPER = ${regrouper};
  var SEUIL = 34;
  var dernier = [];
  // Boutique fixée (mode « focus ») : seules elle et « Vous êtes ici » restent affichées ; les autres
  // boutiques et leurs regroupements disparaissent jusqu'à ce que la fixation soit levée.
  var focusId = null;
  var GUIDAGE = ${!versionBoutique()}; // version boutiques : pas de « Démarrer »
  var spread = {};
  var ZOOM_FIN_GRAPPES = 17;   // à ce zoom et au-delà, les boutiques se détachent de leur grappe (voir plus bas)
  var TAILLE = 28, LARGEUR_ETIQ = 112;   // petit rond de taille FIXE (px) ; largeur maximale d'un nom
  var enCluster = {};   // id -> true quand la boutique fait partie d'une grappe (rond sans pointe)
  var piles = {};   // id de la boutique du dessus -> boutiques empilees avec elle (zoom faible)
  var MARGE_H = ${margeHaut}, MARGE_B = ${margeBas};
  // Mode sombre et marges se règlent sans recharger la page : recharger la carte faisait clignoter les bulles (plusieurs reconstructions de suite)
  // et faisait perdre la vue 3D au démarrage du guidage.
  window.reglerSombre = function (actif) {
    document.body.classList.toggle('sombre', !!actif);
    document.documentElement.style.setProperty('--fond', actif ? '#1b2330' : '#e8e4da');
    CLAIR = !actif && !SATELLITE;
    if (typeof dessiner === 'function') dessiner();
  };
  window.reglerMarges = function (haut, bas) { MARGE_H = haut; MARGE_B = bas; };
  var popupCourant = null;
  var popupDonnees = null;
  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  // Taille des ronds de boutiques : FIXE à tous les zooms, et jamais déplacés : leur position est toujours celle de la boutique.
  function echelleZoom() { return 1; }
  var etiquettes = {};   // id -> cote ou le nom est ecrit : 'd' droite, 'g' gauche, 'b' dessous, 'h' dessus (absent = pas de nom)
  function htmlAvatar(m) {
    var a = m.avatar, ring = a.bordure;
    if (a.moi) {
      // Point bleu à bordure blanche et halo, comme Google Maps (le halo de précision est tracé séparément).
      return '<div style="display:flex;justify-content:center"><div style="margin-top:3px;width:22px;height:22px;border-radius:9999px;background:#4285F4;border:3px solid #fff;box-sizing:border-box;box-shadow:0 0 0 7px rgba(66,133,244,.25),0 2px 6px rgba(0,0,0,.45)"></div></div>';
    }
    var src = a.photo || a.uri;
    var contenu = src
      ? '<img src="' + src + '" style="width:100%;height:100%;object-fit:cover;display:block" />'
      : '<span style="font-size:13px;line-height:1;color:#fff;font-weight:800">' + esc(a.emoji || '🏪') + '</span>';
    // Comme les points d'intérêt de Google Maps : un petit rond CENTRÉ sur la position exacte, son nom à côté (côté choisi pour
    // ne gêner aucun autre nom ni rond ; nom masqué s'il n'y a pas de place).
    var rond = '<div class="rond-cliquable" style="position:relative;width:' + TAILLE + 'px;height:' + TAILLE + 'px;border-radius:9999px;padding:2px;box-sizing:border-box;background:' + ring + ';box-shadow:0 2px 8px rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center"><div style="width:100%;height:100%;border-radius:9999px;overflow:hidden;background:#111827;border:1.5px solid #fff;display:flex;align-items:center;justify-content:center;box-sizing:border-box">' + contenu + '</div></div>';
    var queue = '<div style="position:absolute;left:50%;top:' + (TAILLE - 3) + 'px;transform:translateX(-50%);width:0;height:0;border-left:5px solid transparent;border-right:5px solid transparent;border-top:8px solid ' + ring + '"></div>';
    if (enCluster[m.id]) queue = '';
    var pl = piles[m.id];
    var badge = pl && pl.length ? '<div style="position:absolute;top:-8px;right:-10px;min-width:16px;height:16px;padding:0 4px;box-sizing:border-box;border-radius:9999px;background:#EF4444;color:#fff;border:1.5px solid #fff;font:800 9.5px system-ui,sans-serif;display:flex;align-items:center;justify-content:center;pointer-events:none">+' + pl.length + '</div>' : '';
    var cote = etiquettes[m.id];
    var position = cote === 'd' ? 'left:' + (TAILLE + 5) + 'px;top:50%;transform:translateY(-50%);'
      : cote === 'g' ? 'right:' + (TAILLE + 5) + 'px;top:50%;transform:translateY(-50%);'
      : cote === 'b' ? 'top:' + (TAILLE + 3) + 'px;left:50%;transform:translateX(-50%);'
      : cote === 'h' ? 'bottom:' + (TAILLE + 3) + 'px;left:50%;transform:translateX(-50%);' : '';
    var etiq = (cote && !a.selectionne && m.libelle) ? '<div style="position:absolute;' + position + 'max-width:' + LARGEUR_ETIQ + 'px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;pointer-events:none;font:700 11px system-ui,sans-serif;color:' + (CLAIR ? '#0F766E' : '#fff') + ';text-shadow:' + (CLAIR ? '0 0 3px #fff,0 0 3px #fff,0 0 3px #fff,0 0 5px #fff' : '0 0 3px #000,0 0 3px #000,0 0 5px #000') + '">' + esc(m.libelle) + '</div>' : '';
    var pastille = '';   // pas de pastille de nom au-dessus du pin sélectionné : la bulle des produits porte déjà le nom
    var echelle = a.selectionne ? 'transform:scale(1.3);transform-origin:50% ' + (enCluster[m.id] ? TAILLE / 2 : TAILLE + 5) + 'px;z-index:5;' : '';
    return '<div style="position:relative;width:' + TAILLE + 'px;height:' + TAILLE + 'px;margin:0 auto;cursor:pointer;' + echelle + '">' + rond + queue + badge + etiq + pastille + '</div>';
  }
  function dessiner() {
    couche.clearLayers();
    var libres = [], aGrouper = [];
    var affiches = focusId ? dernier.filter(function (m) { return m.id === focusId || m.halo || (m.avatar && m.avatar.moi); }) : dernier;
    var avatars = affiches.some(function (m) { return m.avatar && !m.avatar.moi; });
    SEUIL = avatars ? 58 : 34;
    affiches.forEach(function (m) { (m.halo || (m.avatar && m.avatar.moi) || !REGROUPER || focusId ? libres : aGrouper).push(m); });
    var pts = aGrouper.map(function (m) { return { m: m, p: carte.latLngToContainerPoint([m.lat, m.lng]) }; });
    var pris = [], groupes = [];
    pts.forEach(function (a, i) {
      if (pris[i]) return;
      pris[i] = true;
      var g = [a];
      pts.forEach(function (b, j) {
        if (pris[j]) return;
        if (Math.hypot(a.p.x - b.p.x, a.p.y - b.p.y) < SEUIL) { pris[j] = true; g.push(b); }
      });
      groupes.push(g);
    });
    groupes.forEach(function (g) {
      if (g.length === 1) { libres.push(g[0].m); return; }
      var membres = g.map(function (x) { return x.m; });
      var lat = membres.reduce(function (t, m) { return t + m.lat; }, 0) / membres.length;
      var lng = membres.reduce(function (t, m) { return t + m.lng; }, 0) / membres.length;
      var icone = L.divIcon({
        className: 'bulle-regroupement',
        html: '<div style="width:46px;height:46px;border-radius:9999px;background:#10B981;color:#04130d;border:3px solid #fff;box-shadow:0 0 0 6px rgba(16,185,129,.28),0 6px 16px rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;font:800 17px system-ui,sans-serif;cursor:pointer">' + membres.length + '</div>',
        iconSize: [46, 46], iconAnchor: [23, 23]
      });
      var bulle = L.marker([lat, lng], { icon: icone, zIndexOffset: 500, keyboard: false, title: membres.length + ' boutiques' }).addTo(couche);
      bulle.on('click', function () {
        var bornes = L.latLngBounds(membres.map(function (m) { return [m.lat, m.lng]; }));
        var identiques = bornes.getSouthWest().equals(bornes.getNorthEast());
        if (identiques || carte.getZoom() >= 18) envoyer('groupe:' + membres.map(function (m) { return m.id; }).join(','));
        else carte.fitBounds(bornes, { padding: [60, 60], maxZoom: 18, animate: true });
      });
    });
    // Marqueurs qui se recouvrent à l'écran (boutiques voisines, au marché) : écartés en cercle autour de leur
    // centre, à taille constante, pour que chacun reste visible et touchable. Recalculé à chaque zoom.
    spread = {};
    // « Vous êtes ici » reste à sa vraie place et ne bouge pas : ce sont les boutiques voisines qui s'écartent de lui
    // (rayon plus grand), pour qu'aucune ne soit cachée par le rond ou par l'étiquette.
    var moiMarq = libres.filter(function (m) { return m.avatar && m.avatar.moi; })[0];
    var moiPt = moiMarq ? carte.latLngToContainerPoint([moiMarq.lat, moiMarq.lng]) : null;
    // GRAPPES (choix du 22/10/2026) : des boutiques très proches les unes des autres (moins de 200 m, mesurés sur la carte, donc
    // indépendamment du zoom) forment une grappe : leurs ronds se serrent en couronne, collés, autour du centre du groupe (autour du
    // point bleu « Vous êtes ici » quand il est dans le groupe), avec un halo vert doux. Tous les ronds ont la MÊME taille à tous les
    // zooms et la couronne a toujours la même forme ; seule la grappe entière suit la carte. Une boutique isolée reste une icône
    // à pointe exactement sur sa position. Entre groupes qui se recouvriraient à l'écran, le moins prioritaire est masqué et signalé
    // par « +N » (comme Google Maps) jusqu'à un zoom où la place le permet.
    spread = {};
    piles = {};
    enCluster = {};
    var D = TAILLE + 1;
    // Des boutiques qui se recouvrent À L'ÉCRAN forment une grappe en couronne (comme sur l'image de référence) : jamais de pin caché
    // derrière un autre. En vue très éloignée (zoom < 12) rien ne bouge : un pixel y représente trop de mètres.
    var grappesActives = carte.getZoom() >= 12;
    // DE PRÈS (zoom 17 et plus, demande du 14/11/2026 : « quand je zoome de plus près, ça doit se détacher de leur point ») : les boutiques ne restent plus serrées en couronne ; chacune
    // reprend SA place exacte sur la carte. Seules des boutiques quasi confondues (moins de 10 px l'une de l'autre, même emplacement) restent en couronne pour qu'aucune ne soit cachée.
    var seuilGrappe = carte.getZoom() >= ZOOM_FIN_GRAPPES ? 10 : D + 6;
    var proche = function (u, v) { return grappesActives && Math.hypot(u.x - v.x, u.y - v.y) < seuilGrappe; };
    var aPlacer = libres.filter(function (m) { return m.avatar && !m.compteur && !m.avatar.moi; })
      .map(function (m) { return { m: m, p: carte.latLngToContainerPoint([m.lat, m.lng]) }; })
      .sort(function (u, v) { return String(u.m.id) < String(v.m.id) ? -1 : 1; });
    var centres = {}, afficher = {}, grappes = [];
    var moiAff = moiPt;
    var pris = {}, moiPris = false, entites = [];
    aPlacer.forEach(function (a) {
      if (pris[a.m.id]) return;
      pris[a.m.id] = true;
      var membres = [a];
      aPlacer.forEach(function (b) { if (!pris[b.m.id] && proche(a.p, b.p)) { pris[b.m.id] = true; membres.push(b); } });
      var avecMoi = false;
      // 01/11/2026 : « Vous êtes ici » ne fait plus partie d'une grappe : le point bleu reste seul à sa vraie place et les boutiques voisines ne se serrent plus autour de lui.
      // (avecMoi reste faux ; moiPris n'est plus utilisé.)
      entites.push({ membres: membres, avecMoi: avecMoi, selection: membres.some(function (x) { return x.m.avatar.selectionne; }) });
    });
    function couronnes(k, centreOccupe) {
      var pos = [], reste = k, i = 0;
      var cap0 = centreOccupe ? Math.min(k, 8) : Math.min(k, 7);
      var r0 = Math.max(centreOccupe ? D : 0, D / (2 * Math.sin(Math.PI / Math.max(cap0, 2))));
      var r = r0;
      while (reste > 0) {
        r = r0 + i * D;
        var n = i === 0 ? cap0 : Math.min(reste, Math.max(1, Math.floor(2 * Math.PI * r / D)));
        for (var t = 0; t < n; t++) {
          var ang = -Math.PI / 2 + 2 * Math.PI * t / n + (i % 2 ? Math.PI / n : 0);
          pos.push({ x: Math.cos(ang) * r, y: Math.sin(ang) * r });
        }
        reste -= n; i++;
      }
      return { pos: pos, rayon: r + D / 2 };
    }
    entites.forEach(function (e) {
      var k = e.membres.length;
      var sx = 0, sy = 0;
      e.membres.forEach(function (x) { sx += x.p.x; sy += x.p.y; });
      e.cx = sx / k; e.cy = sy / k;
      e.grappe = k > 1 || e.avecMoi;
      if (e.grappe) {
        var c = couronnes(k, e.avecMoi);
        e.pos = c.pos; e.R = c.rayon;
      } else {
        e.cx = e.membres[0].p.x; e.cy = e.membres[0].p.y - (TAILLE / 2 + 5); e.R = TAILLE / 2;
      }
    });
    entites.sort(function (u, v) { return ((v.selection || v.avecMoi) ? 1 : 0) - ((u.selection || u.avecMoi) ? 1 : 0) || v.membres.length - u.membres.length || (String(u.membres[0].m.id) < String(v.membres[0].m.id) ? -1 : 1); });
    var montres = [];
    entites.forEach(function (e) {
      var bloque = null;
      if (bloque && !e.selection && !e.avecMoi) {
        // masquée : signalée par « +N » sur le premier rond de l'entité qui la couvre
        var cible = bloque.membres[0].m.id;
        piles[cible] = (piles[cible] || []).concat(e.membres.map(function (x) { return x.m; }));
        return;
      }
      montres.push(e);
      e.membres.forEach(function (x, t) {
        afficher[x.m.id] = true;
        if (e.grappe) {
          var cible2 = { x: e.cx + e.pos[t].x, y: e.cy + e.pos[t].y };
          centres[x.m.id] = cible2;
          enCluster[x.m.id] = true;
          spread[x.m.id] = { dx: cible2.x - x.p.x, dy: cible2.y - x.p.y };
        } else {
          centres[x.m.id] = { x: e.cx, y: e.cy };
        }
      });
      if (e.avecMoi && moiPt) {
        spread[moiMarq.id] = { dx: e.cx - moiPt.x, dy: e.cy - moiPt.y };
        moiAff = { x: e.cx, y: e.cy };
      }
      if (e.grappe) grappes.push(e);
    });
    // FLEUR derrière chaque grappe (même motif que la carte du site) : un cœur sombre piqueté d'orange au centre et un pétale jaune vers chaque rond, de taille fixe.
    grappes.forEach(function (e) {
      var S = Math.round(2 * (e.R + 8));
      var c0 = S / 2;
      var centreHalo = carte.containerPointToLatLng(L.point(e.cx, e.cy));
      var petales = e.pos.map(function (p) {
        var ang = Math.atan2(p.y, p.x) * 180 / Math.PI, lg = Math.max(8, Math.hypot(p.x, p.y) - 2);
        return '<div style="position:absolute;left:' + c0 + 'px;top:' + c0 + 'px;width:' + lg + 'px;height:11px;margin-top:-5.5px;transform-origin:0 50%;transform:rotate(' + ang + 'deg);background:linear-gradient(90deg,#FDE047,#FACC15);border-radius:60%/50%;border:1px solid rgba(161,98,7,.45);box-shadow:0 2px 4px rgba(0,0,0,.25)"></div>';
      }).join('');
      var coeur = '<div style="position:absolute;left:' + (c0 - 8) + 'px;top:' + (c0 - 8) + 'px;width:16px;height:16px;border-radius:9999px;box-sizing:border-box;background:radial-gradient(circle,#450a0a 55%,#7f1d1d);border:2px dotted #F59E0B;box-shadow:0 1px 4px rgba(0,0,0,.5)"></div>';
      var icHalo = L.divIcon({ className: 'bulle-regroupement', html: '<div style="position:relative;width:' + S + 'px;height:' + S + 'px;pointer-events:none">' + petales + coeur + '</div>', iconSize: [S, S], iconAnchor: [S / 2, S / 2] });
      L.marker(centreHalo, { icon: icHalo, interactive: false, keyboard: false, zIndexOffset: 100 }).addTo(couche);
    });
    // Noms (comme Google Maps) : à partir du zoom 14, chacun prend le premier côté libre (droite, gauche, dessous, dessus) ;
    // s'il n'y en a aucun, le nom est masqué, jamais le rond.
    etiquettes = {};
    var rects = [];
    var croise = function (u, v) { return u.x1 < v.x2 && u.x2 > v.x1 && u.y1 < v.y2 && u.y2 > v.y1; };
    aPlacer.forEach(function (it) { if (!afficher[it.m.id]) return; var c = centres[it.m.id]; rects.push({ x1: c.x - TAILLE / 2, y1: c.y - TAILLE / 2, x2: c.x + TAILLE / 2, y2: c.y + TAILLE / 2 }); });
    if (moiAff) rects.push({ x1: moiAff.x - 14, y1: moiAff.y - 14, x2: moiAff.x + 14, y2: moiAff.y + 14 });
    if (carte.getZoom() >= 14) {
      aPlacer.forEach(function (it) {
        var m = it.m, c = centres[m.id];
        if (!afficher[m.id] || !m.libelle || m.avatar.selectionne) return;
        var w = Math.min(LARGEUR_ETIQ, 6.3 * String(m.libelle).length + 4), h = 14, g = TAILLE / 2 + 4;
        var essais = [
          ['d', { x1: c.x + g, y1: c.y - h / 2, x2: c.x + g + w, y2: c.y + h / 2 }],
          ['g', { x1: c.x - g - w, y1: c.y - h / 2, x2: c.x - g, y2: c.y + h / 2 }],
          ['b', { x1: c.x - w / 2, y1: c.y + g - 2, x2: c.x + w / 2, y2: c.y + g - 2 + h }],
          ['h', { x1: c.x - w / 2, y1: c.y - g + 2 - h, x2: c.x + w / 2, y2: c.y - g + 2 }]
        ];
        for (var e = 0; e < essais.length; e++) {
          var libreCote = true;
          for (var q = 0; q < rects.length; q++) {
            // le rond du marqueur lui-même ne compte pas : seuls les autres ronds et noms déjà posés gênent
            if (croise(essais[e][1], rects[q])) { libreCote = false; break; }
          }
          if (libreCote) { etiquettes[m.id] = essais[e][0]; rects.push(essais[e][1]); break; }
        }
      });
    }
    libres.forEach(function (m) {
      if (m.compteur) {
        var taille = m.compteur >= 50 ? 58 : m.compteur >= 10 ? 50 : 42;
        var ic = L.divIcon({
          className: 'bulle-regroupement',
          html: '<div style="width:' + taille + 'px;height:' + taille + 'px;border-radius:9999px;background:' + m.couleur + ';color:#fff;border:3px solid #fff;box-shadow:0 0 0 6px ' + m.couleur + '33,0 6px 16px rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;font:800 ' + (taille > 45 ? 18 : 16) + 'px system-ui,sans-serif;cursor:pointer">' + m.compteur + '</div>',
          iconSize: [taille, taille], iconAnchor: [taille / 2, taille / 2]
        });
        var mk = L.marker([m.lat, m.lng], { icon: ic, zIndexOffset: 400, keyboard: false, title: m.libelle || '' }).addTo(couche);
        if (m.libelle) mk.bindTooltip(m.libelle, { permanent: true, direction: 'bottom', offset: [0, taille / 2 - 4], className: 'etiquette' });
        mk.on('click', function () { envoyer(m.id); });
        return;
      }
      if (m.avatar) {
        if (!m.avatar.moi && !afficher[m.id]) return;
        if (m.avatar.moi) {
          L.circle([m.lat, m.lng], { radius: 180, color: '#38BDF8', weight: 0, fillColor: '#38BDF8', fillOpacity: .16, interactive: false }).addTo(couche);
        }
        var ia = L.divIcon({ className: 'marqueur-avatar', html: htmlAvatar(m), iconSize: [140, 44], iconAnchor: [70 - (m.avatar.dx || 0) - (spread[m.id] ? spread[m.id].dx : 0), (m.avatar.moi ? 14 : (enCluster[m.id] ? TAILLE / 2 : TAILLE + 5)) - (spread[m.id] ? spread[m.id].dy : 0)] });
        var ma = L.marker([m.lat, m.lng], { icon: ia, zIndexOffset: m.avatar.moi ? 250 : (m.avatar.selectionne ? 560 : 300), keyboard: false, title: m.libelle || '' }).addTo(couche);
        ma.on('click', function () {
          amenerBoutique(m.id);
          var pl2 = piles[m.id];
          if (pl2 && pl2.length && !m.avatar.selectionne) {
            // Rond qui en cache d'autres : on zoome sur eux pour qu'ils se séparent (Google Maps fait de même).
            var bornes = L.latLngBounds([[m.lat, m.lng]].concat(pl2.map(function (x) { return [x.lat, x.lng]; })));
            if (bornes.getSouthWest().equals(bornes.getNorthEast()) || carte.getZoom() >= 18) envoyer(m.id);
            else carte.fitBounds(bornes, { padding: [80, 80], maxZoom: 18, animate: true });
          } else envoyer(m.id);
        });
        return;
      }
      if (m.halo) {
        L.circleMarker([m.lat, m.lng], { radius: (m.rayon || 9) + 9, color: m.couleur, weight: 0, fillColor: m.couleur, fillOpacity: .22, interactive: false }).addTo(couche);
      }
      var c = L.circleMarker([m.lat, m.lng], { radius: m.rayon || 9, color: '#ffffff', weight: 3, fillColor: m.couleur, fillOpacity: 1 }).addTo(couche);
      if (m.libelle) c.bindTooltip(m.libelle, { permanent: true, direction: 'right', offset: [10, 0], className: 'etiquette' });
      c.on('click', function () { envoyer(m.id); });
    });
  }
  function decalagePopup() {
    var sp = popupDonnees && popupDonnees.cle ? spread[popupDonnees.cle] : null;
    return [((popupDonnees && popupDonnees.dx) || 0) + (sp ? sp.dx : 0), -74 + (sp ? sp.dy : 0)];
  }
  function suivrePopup() {
    if (!popupCourant || !popupDonnees) return;
    popupCourant.options.offset = L.point(decalagePopup());
    popupCourant._updatePosition();
  }
  // Boutiques HORS DE LA VUE : un petit rond sur le bord de l'ecran, du cote ou elles se trouvent ; un appui les ouvre.
  var bord = document.createElement('div');
  bord.style.cssText = 'position:absolute;left:0;top:0;right:0;bottom:0;pointer-events:none;z-index:800;overflow:hidden';
  carte.getContainer().appendChild(bord);
  function majBords() {
    bord.innerHTML = '';
    // 22/10/2026 : plus de ronds collés au bord de l'écran pour les boutiques hors vue — ils glissaient le long du bord quand la carte
    // bougeait, alors que tout marqueur doit rester fixe sur sa position. Le carrousel du bas liste toutes les boutiques.
    if (true) return;
    if (focusId) return;
    var t = carte.getSize();
    var haut = MARGE_H + 18, bas = t.y - MARGE_B - 18;
    if (bas <= haut) return;
    dernier.forEach(function (m) {
      if (!m.avatar || m.avatar.moi || m.compteur) return;
      var p = carte.latLngToContainerPoint([m.lat, m.lng]);
      if (p.x >= 14 && p.x <= t.x - 14 && p.y >= MARGE_H && p.y <= t.y - MARGE_B) return;
      var x = Math.min(Math.max(p.x, 22), t.x - 22), y = Math.min(Math.max(p.y, haut), bas);
      var a = m.avatar, src = a.photo || a.uri;
      var el = document.createElement('div');
      el.style.cssText = 'position:absolute;left:' + (x - 15) + 'px;top:' + (y - 15) + 'px;width:30px;height:30px;border-radius:9999px;box-sizing:border-box;border:2.5px solid ' + a.bordure + ';background:#111827;overflow:hidden;display:flex;align-items:center;justify-content:center;box-shadow:0 3px 10px rgba(0,0,0,.5);opacity:.92;pointer-events:auto;cursor:pointer';
      el.innerHTML = src ? '<img src="' + src + '" style="width:100%;height:100%;object-fit:cover" />' : '<span style="font-size:13px;line-height:1;color:#fff;font-weight:800">' + esc(a.emoji || '') + '</span>';
      el.title = m.libelle || '';
      el.addEventListener('click', function (e) { e.stopPropagation(); envoyer(m.id); });
      bord.appendChild(el);
    });
  }
  carte.on('move', majBords);
  carte.on('zoomend', function () { dessiner(); suivrePopup(); majBords(); });
  window.majMarqueurs = function (liste, ajuster, focus) {
    dernier = liste;
    focusId = focus || null;
    dessiner();
    // Cadrage : PLUSIEURS boutiques (par exemple celles qui vendent le produit cherché) = vue d'ensemble de toutes, sans zoomer
    // sur l'une d'elles (zoom plafonné à 13) ; une SEULE boutique = on peut zoomer dessus. Toujours dans la bande visible entre
    // les bandeaux du haut et du bas.
    var boutiquesAff = liste.filter(function (m) { return m.avatar && !m.avatar.moi && !m.compteur; });
    var points = (focusId ? liste.filter(function (m) { return m.id === focusId; }) : (boutiquesAff.length > 1 ? boutiquesAff : liste)).map(function (m) { return [m.lat, m.lng]; });
    var plafond = !focusId && boutiquesAff.length > 1 ? 13 : 16;
    if (ajuster && points.length > 1) carte.fitBounds(points, { paddingTopLeft: [36, MARGE_H + 24], paddingBottomRight: [36, MARGE_B + 24], maxZoom: plafond });
    else if (ajuster && points.length === 1) carte.setView(points[0], Math.max(carte.getZoom(), 14));
    majBords();
  };
  // decalage : fraction de la hauteur dont le point est remonté à l'écran (laisse la place d'un aperçu en bas).
  window.centrer = function (lat, lng, z, decalage, sansDezoom) {
    // sansDezoom : le zoom demandé est un MINIMUM. Un appui sur une boutique zoome de loin vers près, mais ne ramène JAMAIS la carte en arrière (demande du 14/11/2026 : « quand je zoome, ça
    // revient » ; un dézoom réorganisait toutes les bulles).
    var cible = z ? (sansDezoom ? Math.max(z, carte.getZoom()) : z) : carte.getZoom();
    carte.setView([lat, lng], cible, { animate: false });
    if (decalage) carte.panBy([0, Math.round(carte.getSize().y * decalage)], { animate: false });
  };
  // Vue d'avant le zoom sur une boutique : la croix « ✕ » y ramène la carte (dézoom), comme sur Google Maps.
  var vueAvant = null;
  window.memoriserVue = function () {
    if (!vueAvant) vueAvant = { c: carte.getCenter(), z: carte.getZoom() };
  };
  window.restaurerVue = function () {
    if (!vueAvant) return;
    carte.setView(vueAvant.c, vueAvant.z, { animate: true });
    vueAvant = null;
  };
  window.majPopup = function (d) {
    if (popupCourant) { carte.closePopup(popupCourant); popupCourant = null; }
    popupDonnees = d || null;
    if (!d) return;
    var corps = d.articles === null ? '<div class="pb-vide">Chargement…</div>'
      : d.articles.length === 0 ? '<div class="pb-vide">Cette boutique n’a pas encore d’article.</div>'
      : '<div class="pb-liste">' + d.articles.map(function (a) {
          return '<div class="pb-art" data-act="article:' + esc(a.id) + '"><div class="pb-photo">'
            + (a.photo ? '<img src="' + esc(a.photo) + '" />' : '<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;font-size:38px">' + esc(a.icone || '') + '</div>')
            + '<span class="pb-prix">' + esc(a.prix) + '</span></div><div class="pb-titre">' + esc(a.titre) + '</div></div>';
        }).join('') + '</div>';
    var el = document.createElement('div');
    el.innerHTML = '<div class="pb-tete"><div><div class="pb-nom" data-act="boutique">' + esc(d.titre) + '</div>'
      + (d.sous ? '<div class="pb-lieu">📍 ' + esc(d.sous) + '</div>' : '') + '</div><div class="pb-x" data-act="fermer">✕</div></div>' + corps
      + (d.action ? '<div class="pb-action" data-act="' + esc(d.action.id) + '">' + (d.action.icone ? esc(d.action.icone) : '📨') + ' ' + esc(d.action.libelle) + '</div>' : '')
      + (d.action2 ? '<div class="pb-action pb-action2" data-act="' + esc(d.action2.id) + '">' + (d.action2.icone ? esc(d.action2.icone) + ' ' : '') + esc(d.action2.libelle) + '</div>' : '');
    el.addEventListener('click', function (e) {
      var t = e.target.closest ? e.target.closest('[data-act]') : null;
      if (t) envoyer(t.getAttribute('data-act'));
    });
    popupCourant = L.popup({ closeButton: false, autoPan: false, closeOnClick: false, className: 'popup-boutique', offset: decalagePopup(), minWidth: 220, maxWidth: 260 })
      .setLatLng([d.lat, d.lng]).setContent(el).openOn(carte);
  };
  // Touche « Carrousel » : la bulle de TOUTES les boutiques reste ouverte, UNE bulle par boutique (association seulement entre boutiques à 100 m ou moins, en dernier recours). Deux bulles qui se recouvrent d'au moins 10 % ne
  // sont plus associées : celle dont la boutique est la plus BASSE sur l'écran s'ouvre vers le BAS, l'autre reste vers le haut. Seules les bulles que cela ne sépare pas
  // (une troisième au même endroit) sont encore associées en une seule. Chaque article a son bouton « Itinéraire ».
  var popupsOuverts = [];
  var donneesPopups = null;
  var pairesFusion = [];
  var zoomFusion = null;
  var dessous = {};   // cle de boutique -> true : sa bulle s'ouvre vers le BAS (sa voisine, trop proche, reste vers le haut)
  // Deux bulles ne sont ASSOCIÉES en une seule que si leurs boutiques sont à 100 m ou moins l'une de l'autre (demande du 14/11/2026). Plus loin, elles peuvent se recouvrir : un appui sur
  // une bulle (ou sur l'épingle de sa boutique) la met au premier plan.
  var DISTANCE_ASSOCIATION_M = 100;
  // Bulles fermées PAR LA CROIX, une à une (demande du 14/11/2026 : « la croix ne concerne que sa bulle »). Une bulle fermée reste fermée quand la carte se réorganise (zoom) ; elle revient
  // quand on touche l'épingle de sa boutique, ou quand le Carrousel est éteint puis rallumé.
  var bullesFermees = {};
  // L'application est prévenue du NOMBRE de boutiques dont la bulle est fermée (touche « Rouvrir » : blanche s'il y en a, sombre sinon ; un appui les rouvre toutes).
  var nbFermeesEnvoye = 0;   // rien n'est envoyé tant que le nombre reste à 0 (les autres écrans qui utilisent cette carte ne reçoivent jamais ce message)
  function signalerFermees(forcer) {
    var n = (donneesPopups || []).filter(function (d) { return bullesFermees[d.cle]; }).length;
    if (forcer || n !== nbFermeesEnvoye) { nbFermeesEnvoye = n; envoyer('fermees:' + n); }
  }
  // Association de DERNIER RECOURS seulement entre boutiques encore EN GRAPPE sur la carte (demande du 14/11/2026 : « à un moment où elles se sont détachées du point, leur carrousel
  // devrait être visible ») : de loin (zoom < ZOOM_FIN_GRAPPES), la règle des 100 m ; de près, une fois les boutiques détachées, seulement si leurs épingles sont quasi confondues (moins de
  // 10 px, même emplacement). Sinon chaque boutique garde SON carrousel, même s'il en recouvre un autre : un appui l'amène au premier plan.
  function pinsEnGrappe(a, b) {
    if (carte.getZoom() < ZOOM_FIN_GRAPPES) return true;
    var pa = carte.latLngToContainerPoint([a.lat, a.lng]), pb = carte.latLngToContainerPoint([b.lat, b.lng]);
    return Math.hypot(pa.x - pb.x, pa.y - pb.y) < 10;
  }
  function fermerBulle(contenu) {
    var p = popupsOuverts.filter(function (x) { return x.getContent() === contenu; })[0];
    if (!p) return;
    p.__cles.forEach(function (k) { bullesFermees[k] = true; });
    carte.removeLayer(p);
    popupsOuverts = popupsOuverts.filter(function (x) { return x !== p; });
    signalerFermees();
  }
  function metres(a, b) {
    var R = 6371000, rad = Math.PI / 180;
    var dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  // Premier plan : la bulle touchée passe devant les autres (z-index croissant).
  var zBulle = 1000;
  function amenerAuDessus(p) { var el = p && p.getElement(); if (el) el.style.zIndex = String(++zBulle); }
  // Rouvre SEULEMENT la bulle d'une boutique fermée par sa croix (demande du 14/11/2026 : « si je clique sur son icône, ça montre son carrousel, sans fermer les autres ») : les autres bulles ne
  // sont ni recréées, ni regroupées, ni déplacées. La bulle rouverte passe au premier plan ; si elle en recouvre une autre d'au moins 10 % et que sa boutique est plus basse, elle s'ouvre vers le bas.
  function rouvrirBulle(cle) {
    var d = (donneesPopups || []).filter(function (x) { return x.cle === cle; })[0];
    if (!d || !bullesFermees[cle]) return;
    delete bullesFermees[cle];
    delete dessous[cle];
    var p = poserBulle([d]);
    amenerAuDessus(p);
    signalerFermees();
    setTimeout(function () {
      var w = p.getElement() && p.getElement().querySelector('.leaflet-popup-content-wrapper');
      if (!w || !carte.hasLayer(p)) return;
      var r = w.getBoundingClientRect(), yMa = carte.latLngToContainerPoint([d.lat, d.lng]).y, gene = false;
      popupsOuverts.forEach(function (q) {
        if (q === p) return;
        var wq = q.getElement() && q.getElement().querySelector('.leaflet-popup-content-wrapper');
        if (!wq) return;
        var s = wq.getBoundingClientRect();
        var lw = Math.min(r.right, s.right) - Math.max(r.left, s.left), lh = Math.min(r.bottom, s.bottom) - Math.max(r.top, s.top);
        if (lw <= 0 || lh <= 0 || (lw * lh) / Math.min(r.width * r.height, s.width * s.height) < 0.1) return;
        var dq = (donneesPopups || []).filter(function (x) { return x.cle === q.__cles[0]; })[0];
        if (dq && yMa >= carte.latLngToContainerPoint([dq.lat, dq.lng]).y) gene = true;
      });
      if (!gene) return;
      dessous[cle] = true;
      carte.removeLayer(p);
      popupsOuverts = popupsOuverts.filter(function (x) { return x !== p; });
      amenerAuDessus(poserBulle([d]));
    }, 300);
  }
  function amenerBoutique(cle) {
    // Bulle fermée par sa croix : toucher l'épingle de sa boutique la rouvre, elle seule (les autres bulles ne bougent pas).
    if (bullesFermees[cle]) { rouvrirBulle(cle); return; }
    popupsOuverts.forEach(function (p) { if (p.__cles.indexOf(cle) >= 0) amenerAuDessus(p); });
  }
  function fermerPopups() {
    popupsOuverts.forEach(function (p) { carte.removeLayer(p); });
    popupsOuverts = [];
  }
  function groupesPopups() {
    var liste = (donneesPopups || []).filter(function (d) { return !bullesFermees[d.cle]; });
    var parent = liste.map(function (_, i) { return i; });
    function racine(i) { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; }
    pairesFusion.forEach(function (pr) {
      var i2 = liste.findIndex(function (x) { return x.cle === pr[0]; }), j2 = liste.findIndex(function (x) { return x.cle === pr[1]; });
      if (i2 >= 0 && j2 >= 0) parent[racine(i2)] = racine(j2);
    });
    var map = {};
    liste.forEach(function (d, i) { var r = racine(i); (map[r] = map[r] || []).push(d); });
    return Object.keys(map).map(function (k) { return map[k]; });
  }
  function contenuCarrousel(membres) {
    var vus = {}, arts = [];
    membres.forEach(function (m) { (m.articles || []).forEach(function (a) { if (!vus[a.id]) { vus[a.id] = 1; arts.push({ a: a, b: m.cle }); } }); });
    var multi = membres.length > 1;
    var el = document.createElement('div');
    var cartes = arts.map(function (x) {
      var a = x.a;
      return '<div class="pb-art" data-bde="' + esc(x.b) + '"><div data-act="article:' + esc(a.id) + '"><div class="pb-photo">'
        + (a.photo ? '<img src="' + esc(a.photo) + '" />' : '<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;font-size:34px">' + esc(a.icone || '') + '</div>')
        + '<span class="pb-prix">' + esc(a.prix) + '</span></div><div class="pb-titre">' + esc(a.titre) + '</div></div></div>';
    }).join('');
    // Boutique visée par les deux boutons : celle de l'article le plus à gauche (une seule boutique : toujours la même).
    var icItineraire = '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><path d="M3 11.5L21 3l-8.5 18-2-7.5z"/></svg>';
    var icDemarrer = '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l13-7.5z"/></svg>';
    var boutonsHtml = '<div class="pb-actions"><div class="pb-bt pb-bt-it" data-act="itineraire:' + esc(membres[0].cle) + '">' + icItineraire + 'Itinéraire</div>'
      + (GUIDAGE ? '<div class="pb-bt pb-bt-dem" data-act="demarrer:' + esc(membres[0].cle) + '">' + icDemarrer + 'Démarrer</div>' : '') + '</div>';
    var icones = multi ? '<div class="pb-fenetre-ic"><div class="pb-piste-ic">' + membres.map(function (m) {
      var a = m.avatar || {};
      return '<div class="pb-ic" data-ic="' + esc(m.cle) + '" data-act="boutique:' + esc(m.cle) + '" title="' + esc(m.titre) + '">' + (a.uri ? '<img src="' + esc(a.uri) + '" />' : esc(a.emoji || '🏪')) + '</div>';
    }).join('') + '</div></div>' : '';
    el.innerHTML = '<div class="pb-tete"><div>' + (multi ? icones : '<div class="pb-nom" data-act="boutique:' + esc(membres[0].cle) + '">' + esc(membres[0].titre) + '</div>')
      + (multi ? '<div class="pb-compte">' + membres.length + ' boutiques · ' + arts.length + ' article' + (arts.length > 1 ? 's' : '') + '</div>' : (membres[0].sous ? '<div class="pb-lieu">📍 ' + esc(membres[0].sous) + '</div>' : ''))
      + '</div><div class="pb-x" data-act="fermer-carrousel">✕</div></div>'
      + '<div class="pb-conteneur">' + (arts.length ? '<div class="pb-liste">' + cartes + '</div>' : '<div class="pb-vide">Aucun article.</div>')
      + '<div class="pb-fleche" data-fl="g" style="left:-4px">‹</div><div class="pb-fleche" data-fl="d" style="right:-4px">›</div></div>'
      + boutonsHtml;
    el.addEventListener('click', function (e) {
      var f = e.target.closest ? e.target.closest('[data-fl]') : null;
      var bandeClic = el.querySelector('.pb-liste');
      if (f && bandeClic) { bandeClic.scrollBy({ left: f.getAttribute('data-fl') === 'g' ? -176 : 176, behavior: 'smooth' }); return; }
      var t = e.target.closest ? e.target.closest('[data-act]') : null;
      if (t && t.getAttribute('data-act') === 'fermer-carrousel') { fermerBulle(el); return; }
      if (t && t.getAttribute('data-act') !== 'rien') envoyer(t.getAttribute('data-act'));
    });
    var bande = el.querySelector('.pb-liste');
    if (bande) {
      var fg = el.querySelector('[data-fl="g"]'), fd = el.querySelector('[data-fl="d"]');
      var boutonIt = el.querySelector('.pb-bt-it'), boutonDem = el.querySelector('.pb-bt-dem');
      var viser = function () {
        if (!multi || !boutonIt) return;
        var z = bande.getBoundingClientRect(), cible = null;
        bande.querySelectorAll('.pb-art').forEach(function (c) { if (cible === null && c.getBoundingClientRect().right > z.left + 8) cible = c.getAttribute('data-bde'); });
        if (cible) { boutonIt.setAttribute('data-act', 'itineraire:' + cible); if (boutonDem) boutonDem.setAttribute('data-act', 'demarrer:' + cible); }
      };
      var maj = function () {
        fg.style.display = bande.scrollLeft > 2 ? 'block' : 'none';
        fd.style.display = bande.scrollLeft + bande.clientWidth < bande.scrollWidth - 2 ? 'block' : 'none';
        viser();
      };
      bande.addEventListener('scroll', maj);
      setTimeout(maj, 60); setTimeout(maj, 400);
      // Icônes de profil sur UNE ligne : chacune reste collée au bord gauche tant que les articles de SA boutique défilent, puis part avec le dernier.
      var fenetreIc = el.querySelector('.pb-fenetre-ic');
      if (fenetreIc) {
        var piste = fenetreIc.querySelector('.pb-piste-ic');
        var bornes = {};
        var placer = function () {
          var z = bande.getBoundingClientRect();
          piste.style.width = Math.max(bande.scrollWidth, z.width) + 'px';
          fenetreIc.querySelectorAll('.pb-ic').forEach(function (ic) {
            var id = ic.getAttribute('data-ic');
            var cartes = bande.querySelectorAll('[data-bde="' + id + '"]');
            if (!cartes.length) { ic.style.display = 'none'; return; }
            bornes[id] = { debut: cartes[0].getBoundingClientRect().left - z.left + bande.scrollLeft, fin: cartes[cartes.length - 1].getBoundingClientRect().right - z.left + bande.scrollLeft };
          });
          suivre();
        };
        var suivre = function () {
          fenetreIc.scrollLeft = bande.scrollLeft;
          var premier = null;
          fenetreIc.querySelectorAll('.pb-ic').forEach(function (ic) {
            var b = bornes[ic.getAttribute('data-ic')];
            if (!b) return;
            ic.style.left = Math.round(Math.min(Math.max(bande.scrollLeft + 1, b.debut), b.fin - 26)) + 'px';
            if (premier === null && b.fin > bande.scrollLeft + 8) premier = ic.getAttribute('data-ic');
          });
          fenetreIc.querySelectorAll('.pb-ic').forEach(function (ic) { ic.style.borderColor = ic.getAttribute('data-ic') === premier ? '#10b981' : '#E2E8F0'; });
        };
        bande.addEventListener('scroll', suivre);
        el.__placerIcones = placer;
      }
    }
    return el;
  }
  // Pose la bulle d'UN groupe de boutiques (une seule boutique, le plus souvent) et la renvoie.
  function poserBulle(membres) {
    var chef = membres[0];
    var sp = chef.cle ? spread[chef.cle] : null;
    // La pointe de la bulle se pose juste au-dessus du rond le plus haut du groupe (6 px d'air) : un rond isolé a son centre à TAILLE/2 + 5 px au-dessus de sa position ; un rond de
    // couronne, à son décalage (spread). Avant, un décalage fixe de 74 px laissait un grand vide entre la bulle et la boutique.
    var hautRond = 0;
    membres.forEach(function (m) {
      var sm = m.cle ? spread[m.cle] : null;
      hautRond = Math.min(hautRond, sm ? sm.dy : -(TAILLE / 2 + 5));
    });
    // Bulle vers le BAS : seulement si TOUTES les boutiques du groupe sont marquées « dessous » (un groupe mélangé, après une association, redevient une bulle vers le haut).
    var bas = membres.every(function (m) { return dessous[m.cle] || m.versLeBas; });
    if (!bas) membres.forEach(function (m) { delete dessous[m.cle]; });
    var dxBulle = (chef.dx || 0) + (sp ? sp.dx : 0);
    var basRond = 0;
    membres.forEach(function (m) { var sm = m.cle ? spread[m.cle] : null; if (sm && sm.dy > basRond) basRond = sm.dy; });
    var p = L.popup({ closeButton: false, autoPan: false, closeOnClick: false, autoClose: false, className: 'popup-boutique popup-carrousel' + (bas ? ' popup-bas' : ''), offset: bas ? L.point(dxBulle, basRond + 45 + 240) : L.point(dxBulle, hautRond - TAILLE / 2 - 6), minWidth: 190, maxWidth: 190 })
      .setLatLng([chef.lat, chef.lng]).setContent(contenuCarrousel(membres));
    p.__cles = membres.map(function (m) { return m.cle; });
    p.addTo(carte);
    popupsOuverts.push(p);
    var contenant = p.getElement();
    if (contenant) ['pointerdown', 'touchstart', 'mousedown'].forEach(function (ev) { contenant.addEventListener(ev, function () { amenerAuDessus(p); }, true); });
    if (bas) {
      // La pointe (en haut, tournée vers la boutique) se pose 6 px sous la pointe de l'épingle : décalage = 6 + 19 (pointe) + hauteur de la bulle + 20 (marge de la pointe).
      var poserBas = function () {
        var el = p.getElement(), w = el && el.querySelector('.leaflet-popup-content-wrapper');
        if (!w || !carte.hasLayer(p)) return;
        p.options.offset = L.point(dxBulle, basRond + 45 + w.offsetHeight);
        if (p._updatePosition) p._updatePosition();
      };
      setTimeout(poserBas, 30); setTimeout(poserBas, 120); setTimeout(poserBas, 450);
    }
    var contenu = p.getContent();
    if (contenu && contenu.__placerIcones) { setTimeout(contenu.__placerIcones, 80); setTimeout(contenu.__placerIcones, 450); }
    return p;
  }
  function afficherGroupes() {
    fermerPopups();
    groupesPopups().forEach(poserBulle);
  }
  function fusionnerPopups() {
    if (!donneesPopups) return;
    var z = carte.getZoom();
    if (zoomFusion === z) return;
    pairesFusion = [];
    dessous = {};
    var tour = 0;
    function mesurer() {
      afficherGroupes();
      setTimeout(function () {
        if (!donneesPopups) return;
        var m = popupsOuverts.map(function (p) { var w = p.getElement() && p.getElement().querySelector('.leaflet-popup-content-wrapper'); return w ? { p: p, r: w.getBoundingClientRect() } : null; }).filter(Boolean);
        var nouvelles = [], separees = false;
        function versLeBas(pp) { return pp.__cles.every(function (k) { return dessous[k]; }); }
        function yBoutique(pp) { var d = (donneesPopups || []).filter(function (x) { return x.cle === pp.__cles[0]; })[0]; return d ? carte.latLngToContainerPoint([d.lat, d.lng]).y : 0; }
        for (var i = 0; i < m.length; i++) for (var j = i + 1; j < m.length; j++) {
          var a = m[i].r, c = m[j].r;
          var lw = Math.min(a.right, c.right) - Math.max(a.left, c.left), lh = Math.min(a.bottom, c.bottom) - Math.max(a.top, c.top);
          if (lw <= 0 || lh <= 0) continue;
          var petite = Math.min(a.width * a.height, c.width * c.height);
          if ((lw * lh) / petite >= 0.1) {
            var pa = m[i].p, pb = m[j].p;
            if (!versLeBas(pa) && !versLeBas(pb)) {
              // Deux bulles vers le haut qui se recouvrent : celle dont la boutique est la plus BASSE sur l'écran s'ouvre vers le bas, l'autre reste vers le haut.
              var basse = yBoutique(pb) >= yBoutique(pa) ? pb : pa;
              basse.__cles.forEach(function (k) { dessous[k] = true; });
              separees = true;
            } else {
              // Déjà séparées haut / bas (ou deux bulles basses) et encore en contact : dernier recours, on les associe SEULEMENT si leurs boutiques sont à 100 m ou moins.
              // Plus loin, elles restent chacune la leur (un appui amène la bulle touchée au premier plan).
              var da = (donneesPopups || []).filter(function (x) { return x.cle === pa.__cles[0]; })[0], db = (donneesPopups || []).filter(function (x) { return x.cle === pb.__cles[0]; })[0];
              if (da && db && metres(da, db) <= DISTANCE_ASSOCIATION_M && pinsEnGrappe(da, db)) nouvelles.push([pa.__cles[0], pb.__cles[0]]);
            }
          }
        }
        tour++;
        if ((nouvelles.length || separees) && tour < 10) { pairesFusion = pairesFusion.concat(nouvelles); mesurer(); }
        else zoomFusion = z;
      }, 250);
    }
    mesurer();
  }
  window.majPopups = function (liste) {
    fermerPopups();
    if (!liste || !liste.length) bullesFermees = {};
    donneesPopups = liste && liste.length ? liste : null;
    zoomFusion = null;
    pairesFusion = [];
    dessous = {};
    signalerFermees(!!donneesPopups);   // nouvelle liste de bulles (ou page rechargée) : l'application est remise à jour, même à 0
    if (donneesPopups) fusionnerPopups();
  };
  // Pour l'application : montrer la bulle d'une boutique (rouverte si elle était fermée, sinon amenée au premier plan) ; « Rouvrir » remet d'un coup toutes les bulles fermées.
  window.montrerBulle = function (cle) { amenerBoutique(cle); };
  window.rouvrirBulles = function () {
    if (!donneesPopups || !Object.keys(bullesFermees).length) return;
    bullesFermees = {};
    zoomFusion = null;
    fusionnerPopups();
    signalerFermees();
  };
  carte.on('zoomend', function () { if (donneesPopups) fusionnerPopups(); });
  var trace = null;
  var alternativesCouche = null;
  var epingleDestination = null;
  window.majTrajet = function (t) {
    if (trace) { carte.removeLayer(trace); trace = null; }
    if (alternativesCouche) { carte.removeLayer(alternativesCouche); alternativesCouche = null; }
    if (epingleDestination) { carte.removeLayer(epingleDestination); epingleDestination = null; }
    if (!t || !t.points || t.points.length < 2) return;
    if (t.alternatives && t.alternatives.length) {
      var couches = [];
      t.alternatives.forEach(function (alt, i) {
        var trait = L.polyline(alt.points, { color: '#93C5FD', weight: t.navigation ? 4 : 6, opacity: .9, lineCap: 'round', lineJoin: 'round' });
        var milieu = alt.points[Math.floor(alt.points.length / 2)];
        var bulle = L.marker(milieu, { icon: L.divIcon({ className: '', html: '<div style="display:inline-block;transform:translate(-50%,-100%) rotate(var(--rot,0deg)) scaleY(var(--ey,1));transform-origin:50% 100%;background:#2563EB;color:#fff;border:2px solid #fff;border-radius:12px;padding:4px 9px;font:700 ' + 13 + 'px system-ui,sans-serif;white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,.4)">' + esc(alt.libelle) + '</div>', iconSize: [0, 0] }), zIndexOffset: 900 });
        trait.on('click', function () { envoyer('alternative:' + i); });
        bulle.on('click', function () { envoyer('alternative:' + i); });
        couches.push(trait, bulle);
      });
      alternativesCouche = L.layerGroup(couches).addTo(carte);
    }
    if (t.navigation) {
      // Repère rouge de la destination (comme Google Maps) : au bout du trajet ; il reste droit quand la carte tourne.
      var fin = t.points[t.points.length - 1];
      var dest = t.destination ? [t.destination.lat, t.destination.lng] : fin;
      var pin = '<div style="position:relative;transform:translate(-50%,-100%) rotate(var(--rot,0deg)) scaleY(var(--ey,1));transform-origin:50% 100%;filter:drop-shadow(0 2px 3px rgba(0,0,0,.5))">'
        + (t.destinationNom ? '<div style="position:absolute;left:30px;top:6px;max-width:150px;color:#fff;font:700 13px system-ui,sans-serif;line-height:1.15;text-shadow:0 0 3px #000,0 0 3px #000,0 0 6px #000;white-space:normal">' + esc(t.destinationNom) + '</div>' : '')
        + '<svg style="display:block" width="34" height="46" viewBox="0 0 24 32"><path d="M12 1C6 1 1.5 5.4 1.5 11c0 7.5 10.5 20 10.5 20s10.5-12.5 10.5-20C22.5 5.4 18 1 12 1z" fill="#EA4335" stroke="#B31412" stroke-width="1"/><circle cx="12" cy="11" r="4.2" fill="#7F1D1D"/></svg></div>';
      var couchesDest = [L.marker(dest, { icon: L.divIcon({ className: '', html: pin, iconSize: [0, 0] }), interactive: false, zIndexOffset: 1500 })];
      // Dernier bout à pied : pointillés blancs du bout de la route jusqu'à la destination, avec un point blanc au bout de la route (comme Google Maps).
      if (carte.distance(fin, dest) > 8) {
        couchesDest.push(L.polyline([fin, dest], { color: '#FFFFFF', weight: 3, opacity: .95, dashArray: '1 8', lineCap: 'round', interactive: false }));
        couchesDest.push(L.circleMarker(fin, { radius: 7, color: '#9CA3AF', weight: 2, fillColor: '#FFFFFF', fillOpacity: 1, interactive: false }));
      }
      epingleDestination = L.layerGroup(couchesDest).addTo(carte);
      // Guidage : trait cyan bordé de blanc, comme Google Maps ; la carte suit la personne, elle n'est pas recadrée sur tout le trajet.
      var bord = L.polyline(t.points, { color: '#FFFFFF', weight: 8.5, opacity: .85, lineCap: 'round', lineJoin: 'round', interactive: false });
      var trait = L.polyline(t.points, { color: '#22D3EE', weight: 5.5, opacity: 1, dashArray: t.approximatif ? '1 9' : null, lineCap: 'round', lineJoin: 'round', interactive: false });
      trace = L.layerGroup([bord, trait]).addTo(carte);
      return;
    }
    trace = L.polyline(t.points, { color: '#38BDF8', weight: 5, opacity: .95, dashArray: t.approximatif ? '9 9' : null, lineCap: 'round', interactive: false }).addTo(carte);
    var cadre = t.cadre || { haut: MARGE_H + 30, bas: MARGE_B + 30, cote: 40 };
    carte.fitBounds(trace.getBounds(), { paddingTopLeft: [cadre.cote, cadre.haut], paddingBottomRight: [cadre.cote, cadre.bas], maxZoom: 17, animate: false });
  };
  // Véhicule du guidage : flèche orientée dans le sens de la marche (cap en degrés, 0 = nord), comme la voiture de Google Maps.
  // Guidage : la carte pivote pour que la direction de la marche soit toujours vers le haut de l'écran (comme Google Maps).
  // Le cadre est 3 fois plus grand que l'écran et décalé vers le bas : la personne est dans le tiers bas de l'écran, on voit la route devant elle. pour que les coins du cadre rotatif restent couverts. cap = null : retour à la carte droite.
  var rotation = 0;
  // Cadre de la carte pendant le guidage : un CARRÉ centré, plus grand que l'écran (3,6 fois sa plus grande dimension, 3200 px au plus pour ne pas charger trop de tuiles). Une fois tourné à
  // n'importe quel cap puis incliné en vue 3D, il couvre l'écran presque jusqu'en haut ; ce qui reste au-dessus de son bord lointain est caché par la brume d'horizon (majBrume).
  // Avant (3 fois la largeur sur 4 fois la hauteur), le bord lointain tombait au milieu de l'écran quand on roulait vers l'est ou l'ouest : une bande vide à bord net, route coupée
  // (demande du 14/11/2026 : « il y a une partie de la carte qui est anormale »).
  function cadreGuidage(actif) {
    var el = document.getElementById('carte');
    var c = carte.getCenter(), z = carte.getZoom();
    var ecranL = window.innerWidth || 400, ecranH = window.innerHeight || 700;
    var cote = Math.min(Math.round(3.6 * Math.max(ecranL, ecranH)), 3200);
    el.style.position = actif ? 'absolute' : '';
    el.style.width = actif ? cote + 'px' : '';
    el.style.height = actif ? cote + 'px' : '';
    el.style.left = actif ? Math.round((ecranL - cote) / 2) + 'px' : '';
    el.style.top = actif ? Math.round((ecranH - cote) / 2) + 'px' : '';
    carte.invalidateSize({ animate: false });
    carte.setView(c, z, { animate: false });
  }
  var inclinaison = 0; // degrés d'inclinaison (0 = vue à plat, 55 = vue 3D façon Google Maps)
  var brume = document.getElementById('brume');
  // Hauteur (px) du VIDE en haut de l'écran, pour la transformation demandée : on suit, pour chaque pixel d'une colonne de l'écran, le point du plan de la carte qu'il montre (homographie
  // inverse de la transformation) et on cherche le premier pixel qui tombe dans le cadre. Trois colonnes (gauche, milieu, droite) : le bord lointain est penché quand la carte tourne.
  function videEnHaut(el, transformation) {
    var H = window.innerHeight, L2 = window.innerWidth;
    try {
      var M = new DOMMatrix(transformation);
      var ow = el.offsetWidth, oh = el.offsetHeight, cx = ow / 2 + el.offsetLeft, cy = oh / 2 + el.offsetTop;
      var a = M.m11, b = M.m21, c = M.m41, d = M.m12, e = M.m22, f = M.m42, g = M.m14, h = M.m24, i = M.m44;
      var det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
      if (!det) return Math.round(H * 0.22);
      var inv = [(e * i - f * h) / det, (c * h - b * i) / det, (b * f - c * e) / det, (f * g - d * i) / det, (a * i - c * g) / det, (c * d - a * f) / det, (d * h - e * g) / det, (b * g - a * h) / det, (a * e - b * d) / det];
      var pire = 0;
      [0.02, 0.5, 0.98].forEach(function (fx) {
        var u = L2 * fx - cx, premier = H;
        for (var y = 0; y <= H; y += 3) {
          var v = y - cy, p = inv[0] * u + inv[1] * v + inv[2], q = inv[3] * u + inv[4] * v + inv[5], r = inv[6] * u + inv[7] * v + inv[8];
          if (r <= 0) continue;
          var px = p / r + ow / 2, py = q / r + oh / 2;
          if (px >= 0 && px <= ow && py >= 0 && py <= oh) { premier = y; break; }
        }
        if (premier > pire) pire = premier;
      });
      return pire;
    } catch (err) { return Math.round(H * 0.22); }
  }
  // Brume d'horizon : un dégradé du fond vers rien, plein sur toute la hauteur du vide (plus 6 px), qui s'estompe ensuite sur 70 px au moins (ou 10 % de l'écran) : le haut de la carte se fond dans
  // le fond au lieu de s'arrêter net. Hors vue 3D (carte à plat), elle disparaît.
  function majBrume(el) {
    if (!brume) return;
    if (!inclinaison) { brume.style.opacity = '0'; return; }
    var H = window.innerHeight, vide = Math.min(videEnHaut(el, el.style.transform), Math.round(H * 0.6));
    brume.style.height = Math.round(vide + Math.max(70, H * 0.1)) + 'px';
    brume.style.setProperty('--brume-plein', Math.round(vide + 6) + 'px');
    brume.style.opacity = '1';
  }
  function appliquerTransform(el) {
    el.style.transform = 'translateY(' + Math.round(window.innerHeight * 0.2) + 'px)'
      + (inclinaison ? ' perspective(1400px) rotateX(' + inclinaison + 'deg)' : '')
      + ' rotate(' + (-rotation) + 'deg)';
    // Repère et étiquettes se redressent (comme des panneaux debout) : l'écrasement de l'inclinaison est compensé verticalement.
    el.style.setProperty('--ey', inclinaison ? String(1 / Math.cos(inclinaison * Math.PI / 180)) : '1');
    majBrume(el);
  }
  window.incliner = function (deg) {
    inclinaison = deg || 0;
    var el = document.getElementById('carte');
    if (guidageActif) { el.style.transition = 'transform .6s ease'; appliquerTransform(el); }
  };
  var guidageActif = false; // les réglages du guidage (zoom minimal, zoom continu) ne se posent qu'une fois, pas à chaque relevé GPS
  var decalageDoigts = 0; // rotation ajoutée à deux doigts ; remise à zéro par « Recentrer » et à l'arrêt du guidage
  window.pivoter = function (capDeg, remiseAZero) {
    var el = document.getElementById('carte');
    if (capDeg === null || capDeg === undefined) { el.style.transition = ''; el.style.transform = ''; if (brume) brume.style.opacity = '0'; rotation = 0; decalageDoigts = 0; inclinaison = 0; if (guidageActif) cadreGuidage(false); guidageActif = false; carte.options.touchZoom = true; carte.dragging.enable(); carte.setMinZoom(0); carte.options.zoomSnap = 1; carte.options.zoomDelta = 1; return; }
    if (!guidageActif) {
    guidageActif = true;
    cadreGuidage(true);
    carte.dragging.disable();
    carte.options.touchZoom = 'center'; // le pincement zoome autour du centre (la personne), sans dériver
    // Guidage : on peut dézoomer à volonté (jusqu'à la vue du pays), comme sur Google Maps ; la carte ne re-zoome pas toute seule.
    carte.setMinZoom(5);
    // Zoom continu, qui suit les doigts comme Google Maps (sans paliers entiers) ; rétabli à l'arrêt du guidage.
    carte.options.zoomSnap = 0;
    carte.options.zoomDelta = 0.5;
    if (carte.getZoom() < 17) carte.setZoom(17, { animate: false });
    }
    if (remiseAZero) decalageDoigts = 0;
    var delta = ((capDeg + decalageDoigts - rotation + 540) % 360) - 180; // plus court chemin : 350° -> 10° ne fait pas un tour complet
    rotation += delta;
    el.style.setProperty('--rot', rotation + 'deg'); // les étiquettes (bulles « Même durée ») se contre-tournent pour rester droites
    el.style.transformOrigin = '50% 50%';
    el.style.transition = 'transform .7s linear';
    appliquerTransform(el);
  };
  // Rotation à deux doigts (comme Google Maps) : tourner deux doigts fait tourner la carte ; le cap du guidage la remet dans le sens de la marche au prochain « Recentrer ».
  (function () {
    var angle0 = null;
    function angleDoigts(t) { return Math.atan2(t[1].clientY - t[0].clientY, t[1].clientX - t[0].clientX) * 180 / Math.PI; }
    var cadre = document.getElementById('carte');
    var doigt0 = null, signale = false;
    cadre.addEventListener('touchstart', function (e) {
      angle0 = e.touches.length === 2 ? angleDoigts(e.touches) : null;
      doigt0 = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
      signale = false;
    }, { passive: true });
    // Un doigt : la carte suit le doigt. L'écart est ramené dans le repère (tourné) du conteneur, puis la carte cesse de suivre la personne
    // (l'application est prévenue) jusqu'à « Recentrer ».
    cadre.addEventListener('touchmove', function (e) {
      if (e.touches.length !== 1 || !doigt0 || !cadre.style.transform) return;
      var dx = e.touches[0].clientX - doigt0.x, dy = e.touches[0].clientY - doigt0.y;
      doigt0 = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      var th = (-rotation) * Math.PI / 180;
      var lx = dx * Math.cos(th) + dy * Math.sin(th), ly = -dx * Math.sin(th) + dy * Math.cos(th);
      carte.panBy([-lx, -ly], { animate: false });
      if (!signale) { signale = true; envoyer('carte-deplacee'); }
    }, { passive: true });
    cadre.addEventListener('touchmove', function (e) {
      if (e.touches.length !== 2 || angle0 === null || rotation === 0 && !document.getElementById('carte').style.transform) return;
      var a1 = angleDoigts(e.touches);
      var d = ((a1 - angle0 + 540) % 360) - 180;
      angle0 = a1;
      decalageDoigts -= d;
      rotation -= d;
      document.getElementById('carte').style.setProperty('--rot', rotation + 'deg');
      var el = document.getElementById('carte');
      el.style.transition = '';
      appliquerTransform(el);
    }, { passive: true });
    cadre.addEventListener('touchend', function () { angle0 = null; }, { passive: true });
  })();
  var vehicule = null;
  window.majVehicule = function (lat, lng, capDeg) {
    if (vehicule) { carte.removeLayer(vehicule); vehicule = null; }
    if (lat === null || lat === undefined) return;
    var html = '<div style="width:52px;height:52px;border-radius:50%;background:#fff;box-shadow:0 2px 8px rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;transform:rotate(' + (capDeg || 0) + 'deg)">'
      + '<svg width="32" height="32" viewBox="0 0 24 24"><path d="M12 2 L20 21 L12 17 L4 21 Z" fill="#2563EB" stroke="#1E3A8A" stroke-width="1.2" stroke-linejoin="round"/></svg></div>';
    vehicule = L.marker([lat, lng], { icon: L.divIcon({ className: '', html: html, iconSize: [52, 52], iconAnchor: [26, 26] }), interactive: false, zIndexOffset: 2000 }).addTo(carte);
  };
  window.zoom = function (delta) { carte.setZoom(carte.getZoom() + delta); };
  window.parent && window.parent !== window && window.parent.postMessage({ pret: true }, '*');
</script>
</body></html>`;
}

export type CommandesCarte = {
  /** sansDezoom : le zoom demandé est un minimum (la carte ne recule jamais). */
  centrer: (lat: number, lng: number, zoom?: number, decalage?: number, sansDezoom?: boolean) => void;
  /** Montre la bulle d'une boutique (rouverte si elle était fermée, sinon au premier plan), sans toucher aux autres. */
  montrerBulle: (id: string) => void;
  /** Rouvre toutes les bulles fermées par leur croix. */
  rouvrirBulles: () => void;
  zoomer: (delta: number) => void;
  /** Retient la vue actuelle avant un zoom sur une boutique (sans effet si une vue est déjà retenue). */
  memoriserVue: () => void;
  /** Ramène la carte à la vue retenue (dézoom à la fermeture) ; sans effet s'il n'y en a pas. */
  restaurerVue: () => void;
  /** Place (ou retire, avec null) la flèche du véhicule pendant le guidage ; cap en degrés (0 = nord). */
  vehicule: (lat: number | null, lng?: number, cap?: number) => void;
  /** Fait pivoter la carte pour que le cap (degrés, 0 = nord) pointe vers le haut ; null : carte droite. */
  pivoter: (cap: number | null, remiseAZero?: boolean) => void;
  /** Inclinaison de la carte en degrés (0 = à plat, 55 = vue 3D) pendant le guidage. */
  incliner: (degres: number) => void;
};

export default function CarteLeaflet({
  centre,
  zoom = 13,
  marqueurs,
  ajuster = true,
  sombre = false,
  interactive = true,
  regrouper = false,
  regions = false,
  margeHaut = 0,
  margeBas = 0,
  satellite = false,
  onMarqueur,
  commandes,
  focus = null,
  popup = null,
  popups = null,
  trajet = null,
  style,
}: {
  centre: CentreCarte;
  zoom?: number;
  marqueurs: MarqueurCarte[];
  /** Cadre la carte sur l'ensemble des marqueurs à chaque mise à jour. */
  ajuster?: boolean;
  sombre?: boolean;
  /** Hauteur (px) des bandeaux posés EN HAUT / EN BAS de la carte : les repères de boutiques hors vue restent entre les deux. */
  margeHaut?: number;
  margeBas?: number;
  /** Vue satellite (photo aérienne + noms de lieux), comme Google Maps. */
  satellite?: boolean;
  interactive?: boolean;
  /** Regroupe en pastilles à compteur les marqueurs qui se recouvrent. */
  regrouper?: boolean;
  /** Trace les limites et les noms des régions du Sénégal. */
  regions?: boolean;
  onMarqueur?: (id: string) => void;
  /** Reçoit des commandes impératives (recentrer, zoom ±) pour des contrôles flottants. */
  commandes?: (c: CommandesCarte) => void;
  /** Identifiant de la boutique fixée : les autres marqueurs disparaissent tant qu'il est défini. */
  focus?: string | null;
  /** Bulle d'aperçu au-dessus du rond de la boutique fixée. */
  popup?: PopupBoutique | null;
  /** Touche « Carrousel » : une bulle par boutique ; deux bulles qui se recouvrent partent l'une vers le haut, l'autre vers le bas (fusion seulement en dernier recours). */
  popups?: PopupBoutique[] | null;
  /** Trajet à tracer (ligne bleue). */
  trajet?: TrajetCarte | null;
  style?: StyleProp<ViewStyle>;
}) {
  const refWebView = useRef<WebView>(null);
  // Si le téléphone coupe la page de la carte (mémoire), elle resterait noire : on la recrée. onLoadEnd lui redonne les repères, le trajet et les réglages.
  const [vie, setVie] = useState(0);
  const relancer = () => {
    console.warn('Carte coupée par le téléphone : rechargée.');
    setVie((n) => n + 1);
  };
  // Aperçu web : l'iframe est retrouvée par son id (unique par instance) au
  // moment d'agir, plutôt que par une ref posée pendant le rendu.
  const idIframe = `carte-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  // Le document ne dépend que de la configuration initiale : changer de
  // marqueurs ne le régénère pas (voir plus haut).
  const html = useMemo(
    () => documentHtml(centre, zoom, sombre, interactive, regrouper, regions, margeHaut, margeBas, satellite),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [interactive, regrouper, regions, satellite]
  );

  const executer = useCallback((script: string) => {
    if (Platform.OS === 'web') {
      const cadre = document.getElementById(idIframe) as HTMLIFrameElement | null;
      const f = cadre?.contentWindow as (Window & { eval?: (s: string) => void }) | null | undefined;
      try {
        f?.eval?.(script);
      } catch {
        /* document pas encore prêt : la prochaine mise à jour s'en chargera */
      }
    } else {
      refWebView.current?.injectJavaScript(`${script}; true;`);
    }
  }, [idIframe]);

  const miseAJour = useCallback(() => {
    executer(`window.majMarqueurs && window.majMarqueurs(${JSON.stringify(marqueurs)}, ${ajuster}, ${JSON.stringify(focus)})`);
  }, [executer, marqueurs, ajuster, focus]);

  const majPopup = useCallback(() => {
    executer(`window.majPopup && window.majPopup(${JSON.stringify(popup)})`);
  }, [executer, popup]);

  const majPopups = useCallback(() => {
    executer(`window.majPopups && window.majPopups(${JSON.stringify(popups)})`);
  }, [executer, popups]);

  const majTrajet = useCallback(() => {
    executer(`window.majTrajet && window.majTrajet(${JSON.stringify(trajet)})`);
  }, [executer, trajet]);

  useEffect(() => {
    miseAJour();
    majPopup();
    majPopups();
  }, [miseAJour, majPopup, majPopups]);

  useEffect(() => {
    majTrajet();
  }, [majTrajet]);

  // Mode sombre et marges : poussés dans la page déjà ouverte (sans la recharger).
  const reglages = useCallback(() => {
    executer(`window.reglerSombre && window.reglerSombre(${sombre ? 'true' : 'false'}); window.reglerMarges && window.reglerMarges(${margeHaut}, ${margeBas})`);
  }, [executer, sombre, margeHaut, margeBas]);
  useEffect(() => {
    reglages();
  }, [reglages]);

  useEffect(() => {
    commandes?.({
      centrer: (lat, lng, z, decalage, sansDezoom) => executer(`window.centrer && window.centrer(${lat}, ${lng}, ${z ?? 'null'}, ${decalage ?? 'null'}, ${sansDezoom ? 'true' : 'false'})`),
      montrerBulle: (id) => executer(`window.montrerBulle && window.montrerBulle(${JSON.stringify(id)})`),
      rouvrirBulles: () => executer('window.rouvrirBulles && window.rouvrirBulles()'),
      zoomer: (delta) => executer(`window.zoom && window.zoom(${delta})`),
      memoriserVue: () => executer('window.memoriserVue && window.memoriserVue()'),
      restaurerVue: () => executer('window.restaurerVue && window.restaurerVue()'),
      incliner: (deg) => executer(`window.incliner && window.incliner(${deg})`),
      pivoter: (cap, remiseAZero) => executer(cap === null ? 'window.pivoter && window.pivoter(null)' : `window.pivoter && window.pivoter(${cap}, ${remiseAZero ? 'true' : 'false'})`),
      vehicule: (lat, lng, cap) => executer(lat === null ? 'window.majVehicule && window.majVehicule(null)' : `window.majVehicule && window.majVehicule(${lat}, ${lng}, ${cap ?? 0})`),
    });
  }, [commandes, executer]);

  // Aperçu web : le message « pret » de l'iframe déclenche la 1re mise à jour ;
  // les clics sur les marqueurs reviennent par postMessage.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const surMessage = (e: MessageEvent) => {
      if (e.data?.pret) {
        reglages();
        miseAJour();
        majPopup();
        majPopups();
        majTrajet();
      }
      if (e.data?.marqueur && onMarqueur) onMarqueur(String(e.data.marqueur));
    };
    window.addEventListener('message', surMessage);
    return () => window.removeEventListener('message', surMessage);
  }, [miseAJour, majPopup, majPopups, majTrajet, onMarqueur, reglages]);

  const surMessageNatif = (e: WebViewMessageEvent) => {
    if (onMarqueur) onMarqueur(e.nativeEvent.data);
  };

  return (
    <View style={style}>
      {Platform.OS === 'web' ? (
        createElement('iframe', {
          id: idIframe,
          srcDoc: html,
          title: 'Carte',
          style: { width: '100%', height: '100%', border: 0 },
        })
      ) : (
        <WebView
          key={vie}
          ref={refWebView}
          onContentProcessDidTerminate={relancer}
          onRenderProcessGone={relancer}
          originWhitelist={['*']}
          source={{ html }}
          javaScriptEnabled
          domStorageEnabled
          onMessage={surMessageNatif}
          onLoadEnd={() => {
            reglages();
            miseAJour();
            majPopup();
            majPopups();
            majTrajet();
          }}
          scrollEnabled={false}
          nestedScrollEnabled
          // La carte ne navigue jamais vers un site : tout lien http(s) est refusé, elle reste affichée.
          onShouldStartLoadWithRequest={(demande: { url: string }) => !/^https?:/i.test(demande.url)}
          style={{ flex: 1, backgroundColor: 'transparent' }}
        />
      )}
    </View>
  );
}
