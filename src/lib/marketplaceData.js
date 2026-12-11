"use client";

// Couche de données de la Marketplace.
//
// Elle remplace le localStorage du prototype. Trois responsabilités, isolées
// ici pour que l'interface n'ait plus à les connaître :
//   * compresser une photo AVANT l'envoi ;
//   * la déposer dans le bucket marketplace-photos ;
//   * lire et écrire boutiques et articles.
//
// Le fichier est volontairement séparé du composant : l'interface change
// souvent, ces règles non — et deux sessions peuvent y travailler sans se
// marcher dessus.

import { supabase } from "@/lib/supabase";
import { sansAccent } from "@/lib/texte";

export const BUCKET = "marketplace-photos";

/**
 * Échappe le texte fourni par un vendeur (nom de boutique, quartier) avant
 * de l'insérer dans un fragment HTML brut.
 *
 * Les cartes Leaflet (CarteBoutiques, GlobeExplorateurBoutiques)
 * construisent leurs tooltips/marqueurs via des
 * template strings passées directement à `bindTooltip`/`L.divIcon({ html })`
 * — ces API injectent le texte en HTML brut (innerHTML), pas en texte. Un
 * nom de boutique saisi comme `<img src=x onerror=...>` s'exécuterait donc
 * dans le navigateur de tout acheteur ouvrant la carte : faille XSS stockée,
 * atteignable en libre-service via la création de boutique. Confirmé le
 * 2026-09-08 lors d'un audit du Marketplace.
 */
export function echapperHtml(texte) {
  return String(texte ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[c]);
}

/**
 * Une coordonnée absente doit ressortir `null`, jamais 0.
 *
 * `Number(null)` vaut 0, et 0 passe `Number.isFinite` sans broncher. Écrite
 * telle quelle, une boutique sans relevé GPS serait enregistrée à la latitude
 * 0, longitude 0 — dans le golfe de Guinée, donc absente de toute recherche
 * de proximité, sans qu'aucune erreur ne soit levée. Le même piège avait déjà
 * étiré la carte d'itinéraire sur toute l'Afrique de l'Ouest.
 */
export function coordonnee(valeur) {
  if (valeur === null || valeur === undefined || valeur === "") return null;
  const n = Number(valeur);
  return Number.isFinite(n) ? n : null;
}

// Le plafond du bucket est de 2 Mo, imposé par Storage. On vise dix fois moins :
// à Dakar, une bonne partie du trafic passe par une 3G facturée au mégaoctet,
// et une annonce de six photos non compressées coûterait à chaque personne qui
// fait défiler la liste.
const LARGEUR_MAX = 1280;
const QUALITE = 0.72;
const POIDS_VISE = 220 * 1024;

/**
 * Réduit une image côté navigateur et renvoie un Blob JPEG.
 *
 * Passe par un canvas plutôt que par une bibliothèque : la compression est un
 * redimensionnement plus un ré-encodage, le navigateur sait faire les deux, et
 * une dépendance de plus serait chargée par tout le monde pour servir les seuls
 * vendeurs.
 *
 * @param {File} fichier image choisie par le vendeur
 * @returns {Promise<Blob>} image compressée
 */
export async function compresserImage(fichier) {
  if (!(fichier instanceof Blob)) {
    throw new Error("Fichier invalide.");
  }
  const isImageType =
    (fichier.type && fichier.type.toLowerCase().startsWith("image/")) ||
    /\.(jpe?g|png|webp|heic|heif|bmp|gif|tiff?)$/i.test(fichier.name || "");
  if (!isImageType && fichier.type) {
    throw new Error("Ce fichier n'est pas une image.");
  }

  try {
    let bitmap = null;
    let width = 0;
    let height = 0;
    let sourceElement = null;

    if (typeof createImageBitmap === "function") {
      try {
        bitmap = await createImageBitmap(fichier);
        width = bitmap.width;
        height = bitmap.height;
        sourceElement = bitmap;
      } catch (bmpErr) {
        console.warn("[compresserImage] createImageBitmap fallback sur Image:", bmpErr);
      }
    }

    if (!sourceElement && typeof window !== "undefined") {
      const img = await new Promise((resolve, reject) => {
        const i = new Image();
        const url = URL.createObjectURL(fichier);
        i.onload = () => {
          URL.revokeObjectURL(url);
          resolve(i);
        };
        i.onerror = () => {
          URL.revokeObjectURL(url);
          reject(new Error("Impossible de décoder l'image."));
        };
        i.src = url;
      });
      width = img.naturalWidth || img.width;
      height = img.naturalHeight || img.height;
      sourceElement = img;
    }

    if (!sourceElement || !width || !height) {
      return fichier;
    }

    const ratio = Math.min(1, LARGEUR_MAX / Math.max(width, height));
    const largeur = Math.round(width * ratio);
    const hauteur = Math.round(height * ratio);

    const canvas = document.createElement("canvas");
    canvas.width = largeur;
    canvas.height = hauteur;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(sourceElement, 0, 0, largeur, hauteur);
    if (bitmap?.close) bitmap.close();

    let qualite = QUALITE;
    let blob = await new Promise((r) => canvas.toBlob(r, "image/jpeg", qualite));

    let essais = 0;
    while (blob && blob.size > POIDS_VISE && qualite > 0.4 && essais < 3) {
      qualite -= 0.12;
      essais += 1;
      blob = await new Promise((r) => canvas.toBlob(r, "image/jpeg", qualite));
    }

    return blob || fichier;
  } catch (err) {
    console.warn("[compresserImage] Repli direct sur fichier brut:", err);
    return fichier;
  }
}

/**
 * Dépose une photo compressée et renvoie son chemin dans le bucket.
 *
 * Le chemin commence TOUJOURS par l'identifiant du vendeur : la policy Storage
 * l'exige (voir migration 20260901190000). Sans ce préfixe, l'envoi est rejeté
 * — c'est ce qui empêche d'écraser la photo d'un concurrent.
 */
export async function envoyerPhoto(fichier, userId) {
  if (!userId) throw new Error("Connexion requise pour publier une photo.");

  const blob = await compresserImage(fichier);
  const nom = `${userId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;

  const { error } = await supabase.storage.from(BUCKET).upload(nom, blob, {
    contentType: "image/jpeg",
    upsert: false,
  });
  if (error) throw new Error(`Envoi de la photo impossible : ${error.message}`);

  return nom;
}

/**
 * URL publique d'une photo. Le bucket est public en lecture : pas d'URL signée,
 * donc pas d'aller-retour supplémentaire pour afficher une vignette.
 */
export function urlPhoto(chemin) {
  if (!chemin) return null;
  if (typeof chemin === "string" && (chemin.startsWith("http://") || chemin.startsWith("https://") || chemin.startsWith("data:"))) {
    return chemin;
  }
  return supabase.storage.from(BUCKET).getPublicUrl(chemin).data.publicUrl;
}

/** Supprime une photo devenue inutile. L'échec n'est pas bloquant : un fichier
 *  orphelin coûte quelques kilo-octets, une annonce perdue coûte une vente. */
export async function supprimerPhoto(chemin) {
  if (!chemin) return;
  await supabase.storage.from(BUCKET).remove([chemin]).catch(() => {});
}

// ---------------------------------------------------------------------------
// Département déduit d'un relevé
// ---------------------------------------------------------------------------
//
// Ces coordonnées ont servi un temps de REPLI : une boutique sans relevé GPS
// recevait le centre de sa ville. C'était une fausse bonne idée — toutes ces
// boutiques se retrouvaient au même point et l'acheteur marchait vers un
// endroit où il n'y a rien.
//
// Utilisées à l'envers, en revanche, elles rendent un vrai service : à partir
// d'un relevé réel, on déduit le département le plus proche et on remplit le
// menu à la place du commerçant. Il peut toujours corriger — un centre de
// département n'est qu'un point, et les frontières administratives ne sont
// pas des cercles.

const CENTRES_DEPARTEMENTS = {
  Dakar: { lat: 14.6928, lng: -17.4467 },
  Guédiawaye: { lat: 14.7708, lng: -17.3872 },
  Pikine: { lat: 14.7547, lng: -17.3997 },
  Rufisque: { lat: 14.7167, lng: -17.2667 },
  "Keur Massar": { lat: 14.7833, lng: -17.3167 },
  Thiès: { lat: 14.791, lng: -16.925 },
  Mbour: { lat: 14.422, lng: -16.963 },
  Tivaouane: { lat: 14.954, lng: -16.812 },
  Diourbel: { lat: 14.653, lng: -16.234 },
  Bambey: { lat: 14.7, lng: -16.45 },
  Mbacké: { lat: 14.79, lng: -15.9 },
  Touba: { lat: 14.864, lng: -15.875 },
  Fatick: { lat: 14.333, lng: -16.4 },
  Foundiougne: { lat: 14.133, lng: -16.467 },
  Gossas: { lat: 14.5, lng: -16.067 },
  Kaolack: { lat: 14.15, lng: -16.083 },
  Guinguinéo: { lat: 14.267, lng: -15.95 },
  "Nioro du Rip": { lat: 13.75, lng: -15.767 },
  Kaffrine: { lat: 14.105, lng: -15.542 },
  Birkelane: { lat: 14.133, lng: -15.75 },
  Koungheul: { lat: 13.983, lng: -14.8 },
  "Malem-Hodar": { lat: 14.1, lng: -15.3 },
  "Saint-Louis": { lat: 16.032, lng: -16.489 },
  Dagana: { lat: 16.517, lng: -15.5 },
  Podor: { lat: 16.65, lng: -14.967 },
  Louga: { lat: 15.618, lng: -16.224 },
  Kébémer: { lat: 15.367, lng: -16.45 },
  Linguère: { lat: 15.395, lng: -15.119 },
  Matam: { lat: 15.655, lng: -13.255 },
  Kanel: { lat: 15.483, lng: -13.167 },
  "Ranérou-Ferlo": { lat: 15.3, lng: -13.967 },
  Tambacounda: { lat: 13.768, lng: -13.667 },
  Bakel: { lat: 14.9, lng: -12.467 },
  Goudiry: { lat: 14.183, lng: -12.717 },
  Koumpentoum: { lat: 13.983, lng: -14.567 },
  Kédougou: { lat: 12.556, lng: -12.174 },
  Salémata: { lat: 12.633, lng: -12.817 },
  Saraya: { lat: 12.833, lng: -11.75 },
  Kolda: { lat: 12.883, lng: -14.95 },
  "Médina Yoro Foulah": { lat: 13.3, lng: -15.0 },
  Vélingara: { lat: 13.15, lng: -14.117 },
  Sédhiou: { lat: 12.708, lng: -15.556 },
  Bounkiling: { lat: 13.033, lng: -15.7 },
  Goudomp: { lat: 12.583, lng: -15.867 },
  Ziguinchor: { lat: 12.583, lng: -16.271 },
  Bignona: { lat: 12.81, lng: -16.23 },
  Oussouye: { lat: 12.483, lng: -16.55 },
};

/**
 * Département dont le centre est le plus proche d'un relevé.
 * @returns {{nom: string, ecartKm: number} | null}
 */
export function departementLePlusProche(latitude, longitude) {
  const lat = coordonnee(latitude);
  const lng = coordonnee(longitude);
  if (lat === null || lng === null) return null;

  let meilleur = null;
  for (const [nom, c] of Object.entries(CENTRES_DEPARTEMENTS)) {
    // Haversine, la même formule que côté base — un écart de méthode ferait
    // diverger l'affichage et le tri.
    const R = 6371;
    const dLat = ((c.lat - lat) * Math.PI) / 180;
    const dLng = ((c.lng - lng) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos((lat * Math.PI) / 180) * Math.cos((c.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
    const ecartKm = 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
    if (!meilleur || ecartKm < meilleur.ecartKm) meilleur = { nom, ecartKm: Math.round(ecartKm) };
  }
  return meilleur;
}

// ---------------------------------------------------------------------------
// Boutique du vendeur
// ---------------------------------------------------------------------------

export async function chargerMesBoutiques(userId) {
  if (!userId) return [];
  const { data, error } = await supabase
    .from("marketplace_stores")
    .select("*")
    .eq("owner_id", userId)
    .order("created_at", { ascending: true });
  if (error) throw new Error(error.message);
  return data || [];
}

/**
 * Une boutique par son id, quel que soit son propriétaire — policy "boutiques
 * actives visibles de tous" (RLS), pas besoin d'être connecté. Sert à
 * restaurer la fiche boutique ouverte après un rechargement de page (voir
 * MarketplaceClient.jsx) quand la boutique ne fait pas partie des listes déjà
 * en mémoire (résultats de recherche, mes propres boutiques...).
 */
export async function obtenirBoutiqueParId(id) {
  if (!id) return null;
  const { data, error } = await supabase
    .from("marketplace_stores")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) return null;
  return data || null;
}

/** Nombre de boutiques offertes avant l'option payante. */
export const BOUTIQUES_OFFERTES = 1;

/**
 * Crée ou met à jour la boutique. La position vient de la géolocalisation du
 * navigateur, saisie une seule fois : c'est elle qui permet ensuite de trier
 * tout le stock par proximité, sans jamais géolocaliser un article.
 */
export async function creerBoutique(userId, champs) {
  if (!userId) throw new Error("Connexion requise.");

  const nom = String(champs?.nom || "").trim();
  if (!nom) throw new Error("Le nom de la boutique est obligatoire.");

  // Écriture par fonction SECURITY DEFINER, jamais en direct : aucune table de
  // ce dépôt n'accorde UPDATE ou DELETE à `authenticated` (invariant 1).
  const { data, error } = await supabase.rpc("creer_ma_boutique", {
    p_nom: nom,
    p_quartier: champs?.quartier?.trim() || null,
    p_ville: champs?.ville?.trim() || null,
    p_whatsapp: normaliserWhatsapp(champs?.telephone_whatsapp),
    p_lat: coordonnee(champs?.latitude),
    p_lng: coordonnee(champs?.longitude),
    // Précision annoncée par l'appareil. Conservée pour pouvoir expliquer plus
    // tard une boutique mal placée : un relevé à 800 m n'a pas la même valeur
    // qu'un relevé à 12 m.
    p_precision_m: coordonnee(champs?.precisionM),
    // Type figé à la création — jamais modifiable ensuite (voir
    // modifierBoutique) : changer le type d'une boutique déjà référencée
    // créerait un état incohérent (stock sur une boutique 'service', etc.)
    p_type_boutique: champs?.type_boutique || "produit",
    p_metier: champs?.metier?.trim() || null,
    p_description_prestation: champs?.description_prestation?.trim() || null,
    p_categorie_etablissement: champs?.categorie_etablissement || null,
  });
  if (error) throw new Error(error.message);
  return data;
}

/**
 * Corrige l'étiquette d'une boutique : nom, quartier, ville, WhatsApp, et
 * selon le type de la boutique, métier/description ou catégorie
 * d'établissement. La position n'en fait pas partie — relevée une seule
 * fois, à la création.
 *
 * champs.type_boutique (optionnel) permet de changer le type d'une
 * boutique déjà créée (Produit/Service/Établissement) — voir la migration
 * 20260917030000. Omis (undefined/null), le type actuel est conservé.
 */
export async function modifierBoutique(storeId, champs) {
  const nom = String(champs?.nom || "").trim();
  if (!nom) throw new Error("Le nom de la boutique est obligatoire.");

  const { data, error } = await supabase.rpc("modifier_ma_boutique", {
    p_id: storeId,
    p_nom: nom,
    p_quartier: champs?.quartier?.trim() || null,
    p_ville: champs?.ville?.trim() || null,
    p_whatsapp: normaliserWhatsapp(champs?.telephone_whatsapp),
    p_metier: champs?.metier?.trim() || null,
    p_description_prestation: champs?.description_prestation?.trim() || null,
    p_categorie_etablissement: champs?.categorie_etablissement || null,
    p_type_boutique: champs?.type_boutique || null,
  });
  if (error) throw new Error(error.message);
  return data;
}

/**
 * Boutique visible ou masquée sur le Marketplace (achats/annonces) — section
 * Confidentialité des Réglages vendeur, indépendante de la confidentialité
 * du profil candidat sur /profil. actif filtre déjà réellement l'affichage
 * (chargerTousLesArticles, rechercher_boutiques_proches) ; jusqu'ici rien ne
 * permettait au vendeur de le faire varier lui-même après la création.
 */
export async function definirVisibiliteBoutique(storeId, actif) {
  if (!storeId) throw new Error("Boutique introuvable.");
  const { data, error } = await supabase.rpc("definir_visibilite_boutique", {
    p_id: storeId,
    p_actif: Boolean(actif),
  });
  if (error) throw new Error(error.message);
  return data;
}

/**
 * Enregistre l'avatar façon Bitmoji de la boutique (config DiceBear, pas une
 * image rendue). Fonction séparée de modifierBoutique/modifier_ma_boutique :
 * un nom de RPC neuf ne peut pas créer de collision de surcharge — voir le
 * commentaire de la migration 20260910090000.
 */
export async function modifierAvatarBoutique(storeId, avatarConfig) {
  if (!storeId) throw new Error("Boutique introuvable.");
  try {
    const { data, error } = await supabase.rpc("modifier_mon_avatar_boutique", {
      p_store_id: storeId,
      p_avatar_config: avatarConfig,
    });
    if (!error) return data;
  } catch {}

  // Fallback si la RPC n'est pas disponible
  const { dataUriAvatarBoutique } = await import("@/lib/avatarBoutique");
  const svgUri = dataUriAvatarBoutique(avatarConfig);
  const { data, error } = await supabase
    .from("marketplace_stores")
    .update({
      avatar_config: avatarConfig,
      avatar_url: svgUri,
      updated_at: new Date().toISOString(),
    })
    .eq("id", storeId);
  if (error) throw new Error(error.message);
  return data;
}

/**
 * Un numéro sénégalais se saisit couramment « 77 123 45 67 ». Le lien wa.me
 * exige le format international sans séparateur : on normalise ici plutôt que
 * de compter sur la saisie, sinon le bouton WhatsApp ouvre une conversation
 * vide et personne ne comprend pourquoi.
 */
export function normaliserWhatsapp(saisie) {
  const brut = String(saisie || "").replace(/[^0-9+]/g, "");
  if (!brut) return null;
  if (brut.startsWith("+")) return brut;
  if (brut.startsWith("221")) return `+${brut}`;
  if (brut.length === 9) return `+221${brut}`;
  return `+${brut}`;
}

// ---------------------------------------------------------------------------
// Signalement
// ---------------------------------------------------------------------------

/**
 * Motifs proposés à l'acheteur. Volontairement courts et concrets : une liste
 * abstraite (« contenu inapproprié ») produit des signalements qu'un
 * administrateur ne sait pas trancher.
 */
export const MOTIFS_SIGNALEMENT = [
  { id: "inexistant", label: "L'article n'existe pas / plus" },
  { id: "prix_trompeur", label: "Le prix affiché est faux" },
  { id: "contrefacon", label: "Contrefaçon" },
  { id: "interdit", label: "Produit interdit ou dangereux" },
  { id: "autre", label: "Autre" },
];

/**
 * Signale une annonce. La fonction refuse le signalement de sa propre annonce
 * et n'accepte qu'un signalement par personne : réenvoyer le même remplace le
 * précédent au lieu d'en créer un second.
 */
export async function signalerAnnonce(itemId, motif, details) {
  const { data, error } = await supabase.rpc("signaler_annonce", {
    p_item_id: itemId,
    p_motif: motif,
    p_details: details?.trim() || null,
  });
  if (error) throw new Error(error.message);
  return data;
}

/** Lien de conversation pré-rempli, avec le titre de l'article. */
export function lienWhatsapp(numero, titreArticle, articleId) {
  const n = normaliserWhatsapp(numero);
  if (!n) return null;
  // Avec l'identifiant de l'article, le message contient le LIEN de l'article : WhatsApp en affiche alors une carte (photo, nom, prix)
  // grâce aux balises Open Graph de /marketplace?article=<id> (voir src/app/marketplace/page.js).
  const lien = articleId ? `\nLien : https://ffacilite.com/marketplace?article=${articleId}` : "";
  const texte = encodeURIComponent(
    `Bonjour, je suis intéressé(e) par votre article « ${titreArticle || "votre article"} ».${lien}\nEst-il toujours disponible ?`
  );
  return `https://wa.me/${n.replace("+", "")}?text=${texte}`;
}

// ---------------------------------------------------------------------------
// Articles
// ---------------------------------------------------------------------------

/**
 * État d'accréditation livreur de l'utilisateur courant : sa ligne
 * `livreurs` si elle existe, et sa plus récente demande (pending ou
 * rejected — utile pour afficher le motif de refus et permettre de
 * redéposer). Les deux requêtes sont RLS-filtrées à soi-même.
 */
export async function chargerMonStatutLivreur(userId) {
  if (!userId) return { livreur: null, demande: null };
  const [{ data: livreur }, { data: demande }] = await Promise.all([
    supabase.from("livreurs").select("*").eq("user_id", userId).maybeSingle(),
    supabase
      .from("livreurs_demandes")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  return { livreur: livreur || null, demande: demande || null };
}

/** Commandes en attente de livreur, triées par distance (sans adresse ni
 * téléphone acheteur — révélés seulement après reclamerLivraison). */
export async function listerLivraisonsDisponibles({ lat, lng, rayonKm = 15, limite = 40 }) {
  const { data, error } = await supabase.rpc("lister_livraisons_disponibles", {
    p_lat: lat,
    p_lng: lng,
    p_rayon_km: rayonKm,
    p_limite: limite,
  });
  if (error) throw new Error(error.message);
  return data || [];
}

export async function reclamerLivraison(commandeId) {
  const { data, error } = await supabase.rpc("reclamer_livraison", { p_commande_id: commandeId });
  if (error) throw new Error(error.message);
  return data;
}

/** Commandes assignées au livreur courant, pas encore closes. */
export async function chargerMesLivraisonsEnCours(userId) {
  if (!userId) return [];
  const { data, error } = await supabase
    .from("marketplace_commandes")
    .select("*, item:marketplace_items(titre), store:marketplace_stores(nom, quartier, ville, latitude, longitude)")
    .eq("livreur_id", userId)
    .in("statut", ["assignee", "recuperee", "en_livraison", "livree_declaree"])
    .order("assignee_le", { ascending: false });
  if (error) throw new Error(error.message);
  return data || [];
}

export async function libererLivraison(commandeId) {
  const { data, error } = await supabase.rpc("liberer_livraison", { p_commande_id: commandeId });
  if (error) throw new Error(error.message);
  return data;
}

export async function marquerLivraisonRecuperee(commandeId) {
  const { data, error } = await supabase.rpc("marquer_livraison_recuperee", { p_commande_id: commandeId });
  if (error) throw new Error(error.message);
  return data;
}

export async function demarrerLivraison(commandeId) {
  const { data, error } = await supabase.rpc("demarrer_livraison", { p_commande_id: commandeId });
  if (error) throw new Error(error.message);
  return data;
}

export async function marquerLivraisonLivree(commandeId) {
  const { data, error } = await supabase.rpc("marquer_livraison_livree", { p_commande_id: commandeId });
  if (error) throw new Error(error.message);
  return data;
}

export async function confirmerReceptionCommande(commandeId) {
  const { data, error } = await supabase.rpc("confirmer_reception_commande", { p_commande_id: commandeId });
  if (error) throw new Error(error.message);
  return data;
}

export async function demanderDevenirLivreur(champs) {
  const { data, error } = await supabase.rpc("demander_devenir_livreur", {
    p_nom_complet: champs.nomComplet,
    p_telephone: champs.telephone,
    p_ville_zone: champs.villeZone,
    p_type_vehicule: champs.typeVehicule,
    p_document_urls: champs.documentUrls || [],
  });
  if (error) throw new Error(error.message);
  return data;
}

/** Commandes passées par l'acheteur courant, les plus récentes d'abord. */
export async function chargerMesCommandesAcheteur(userId) {
  if (!userId) return [];
  const { data, error } = await supabase
    .from("marketplace_commandes")
    .select("*, item:marketplace_items(titre)")
    .eq("acheteur_id", userId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return data || [];
}

/** Commandes reçues sur une boutique, les plus récentes d'abord. */
export async function chargerCommandesBoutique(storeId) {
  if (!storeId) return [];
  const { data, error } = await supabase
    .from("marketplace_commandes")
    .select("*, item:marketplace_items(titre)")
    .eq("store_id", storeId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return data || [];
}

export async function chargerMesArticles(storeId) {
  if (!storeId) return [];
  const { data, error } = await supabase
    .from("marketplace_items")
    .select("*")
    .eq("store_id", storeId)
    .order("updated_at", { ascending: false });
  if (error) throw new Error(error.message);
  return data || [];
}

export async function publierArticle(storeId, champs) {
  if (!storeId) throw new Error("Créez d'abord votre boutique.");

  const titre = String(champs?.titre || "").trim();
  if (!titre) throw new Error("Le titre est obligatoire.");

  // La boutique est transmise, mais son appartenance est vérifiée par la
  // fonction : avec deux points de vente, la déduire du propriétaire rangeait
  // tous les articles dans le premier créé, en silence.
  const { data, error } = await supabase.rpc("publier_mon_article", {
    p_store_id: storeId,
    p_titre: titre,
    p_categorie: champs?.categorie || "autre",
    p_prix: Math.max(0, Math.round(Number(champs?.prix_xof) || 0)),
    p_quantite: Math.max(0, Math.round(Number(champs?.quantite) || 0)),
    p_description: champs?.description?.trim() || null,
    // Uniquement des chemins de bucket. Le CHECK de la table refuse toute
    // autre forme, base64 compris.
    p_photos: Array.isArray(champs?.photos) ? champs.photos.slice(0, 6) : [],
  });
  if (error) throw new Error(error.message);
  return data;
}

/**
 * Réactualisation express du stock : le geste le plus fréquent du vendeur, et
 * celui dont dépend la confiance de l'acheteur. `updated_at` est posé par un
 * trigger, jamais par le client — c'est la seule date qui justifie un
 * déplacement, elle ne doit pas dépendre de l'horloge d'un téléphone.
 */
export async function majStock(itemId, quantite) {
  const { data, error } = await supabase.rpc("maj_stock_article", {
    p_id: itemId,
    p_quantite: Math.max(0, Math.round(Number(quantite) || 0)),
  });
  if (error) throw new Error(error.message);
  return data;
}

/**
 * Persiste une commande Marketplace (en plus du message WhatsApp existant,
 * qui reste le filet de sécurité connu des vendeurs). Prérequis au circuit
 * livreur : un livreur ne peut réclamer que ce qui existe en base.
 */
export async function creerCommandeMarketplace(champs) {
  const { data, error } = await supabase.rpc("creer_commande_marketplace", {
    p_item_id: champs.itemId,
    p_quantite: champs.quantite,
    p_livraison_nom: champs.livraisonNom,
    p_livraison_telephone: champs.livraisonTelephone,
    p_livraison_adresse: champs.livraisonAdresse,
    p_moyen_paiement: champs.moyenPaiement,
    p_frais_livraison_xof: champs.fraisLivraisonXof || 0,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function retirerArticle(itemId) {
  const { error } = await supabase.rpc("retirer_mon_article", { p_id: itemId });
  if (error) throw new Error(error.message);
}

export async function modifierArticle(itemId, champs) {
  if (!itemId) throw new Error("ID d'article manquant.");
  const titre = String(champs?.titre || "").trim();
  if (!titre) throw new Error("Le titre est obligatoire.");

  // RPC SECURITY DEFINER (modifier_mon_article) : aucune table n'accorde
  // jamais d'UPDATE direct à authenticated (invariant 1) — un .update()
  // direct ici échouait systématiquement en "permission denied".
  const { data, error } = await supabase.rpc("modifier_mon_article", {
    p_id: itemId,
    p_titre: titre,
    p_categorie: champs?.categorie || "autre",
    p_prix: Math.max(0, Math.round(Number(champs?.prix_xof) || 0)),
    p_quantite: Math.max(0, Math.round(Number(champs?.quantite) || 0)),
    p_description: champs?.description?.trim() || null,
    p_photos: Array.isArray(champs?.photos) ? champs.photos.slice(0, 6) : [],
  });

  if (error) throw new Error(error.message);
  return data;
}

export async function supprimerArticle(itemId) {
  if (!itemId) throw new Error("ID d'article manquant.");
  try {
    const { error: rpcError } = await supabase.rpc("retirer_mon_article", { p_id: itemId });
    if (!rpcError) return true;
  } catch {}

  const { error } = await supabase
    .from("marketplace_items")
    .delete()
    .eq("id", itemId);

  if (error) throw new Error(error.message);
  return true;
}

// ---------------------------------------------------------------------------
// Recherche acheteur
// ---------------------------------------------------------------------------

/**
 * Charge l'ensemble des articles actifs récents de la plateforme (flux global).
 * Utilisé par défaut dès l'arrivée sur la Marketplace pour que tous les produits
 * soient immédiatement visibles sans obliger l'activation préalable du GPS.
 */
export async function chargerTousLesArticles({
  categorie = null,
  texte = null,
  seulementEnStock = false,
  limite = 60,
  // Seulement les articles des boutiques dont le NOM contient ce texte.
  boutiqueNom = null,
} = {}) {
  // Recherche sans accents ni majuscules : on compare à des colonnes calculées par la base
  // (recherche_norm, nom_norm — voir 20261016280000_recherche_sans_accent.sql). Les caractères
  // qui ont un sens dans un filtre (virgule, parenthèses, %, *, _, \) sont retirés.
  const motNettoye = (t) => sansAccent(t).replace(/[,()%*_\\]/g, " ").trim();

  const lancer = async (appliquerFiltre) => {
    let query = supabase
      .from("marketplace_items")
      .select(`
        id,
        titre,
        description,
        categorie,
        prix_xof,
        quantite,
        statut,
        photos,
        updated_at,
        store:marketplace_stores!inner (
          id,
          nom,
          quartier,
          ville,
          telephone_whatsapp,
          latitude,
          longitude,
          avatar_config,
          owner_id,
          verifie
        )
      `)
      .eq("actif", true)
      .eq("store.actif", true)
      .order("updated_at", { ascending: false })
      .limit(limite);
    if (categorie) query = query.eq("categorie", categorie);
    if (seulementEnStock) query = query.gt("quantite", 0);
    query = appliquerFiltre(query);
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return data || [];
  };

  const mot = motNettoye(texte);
  const motBoutique = motNettoye(boutiqueNom);
  let lignes;
  // Plusieurs mots : chacun doit être présent, dans n'importe quel ordre (« visage creme »).
  const surChaqueMot = (colonne, texteNettoye) => (q) =>
    texteNettoye.split(" ").reduce((acc, m) => acc.ilike(colonne, `%${m}%`), q);
  if (motBoutique) {
    lignes = await lancer(surChaqueMot("store.nom_norm", motBoutique));
  } else if (mot) {
    // Le texte peut être dans le produit (titre, description, catégorie) OU dans le nom de la boutique.
    const [parProduit, parBoutique] = await Promise.all([
      lancer(surChaqueMot("recherche_norm", mot)),
      lancer(surChaqueMot("store.nom_norm", mot)),
    ]);
    const vus = new Set(parProduit.map((r) => r.id));
    lignes = [...parProduit, ...parBoutique.filter((r) => !vus.has(r.id))]
      .sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at))
      .slice(0, limite);
  } else {
    lignes = await lancer((q) => q);
  }

  return lignes.map((r) => ({
    id: r.id,
    titre: r.titre,
    description: r.description,
    categorie: r.categorie,
    prix_xof: r.prix_xof,
    quantite: r.quantite,
    statut: r.statut,
    photos: Array.isArray(r.photos) ? r.photos.map(urlPhoto) : [],
    maj_le: r.updated_at,
    boutique_id: r.store?.id,
    boutique_nom: r.store?.nom,
    boutique_quartier: r.store?.quartier,
    boutique_ville: r.store?.ville,
    boutique_lat: r.store?.latitude,
    boutique_lng: r.store?.longitude,
    boutique_avatar_config: r.store?.avatar_config || null,
    boutique_owner_id: r.store?.owner_id || null,
    boutique_verifie: r.store?.verifie || false,
    whatsapp: r.store?.telephone_whatsapp,
    whatsappUrl: lienWhatsapp(r.store?.telephone_whatsapp, r.titre, r.id),
    distance_km: null,
    distanceLisible: r.store?.ville
      ? r.store?.quartier
        ? `${r.store.quartier}, ${r.store.ville}`
        : r.store.ville
      : "Sénégal",
  }));
}

/**
 * Charge un article spécifique par son ID avec les informations de sa boutique.
 */
export async function obtenirArticleParId(itemId) {
  if (!itemId) return null;
  try {
    const { data, error } = await supabase
      .from("marketplace_items")
      .select(`
        id,
        titre,
        description,
        categorie,
        prix_xof,
        quantite,
        statut,
        photos,
        updated_at,
        store:marketplace_stores (
          id,
          nom,
          quartier,
          ville,
          telephone_whatsapp,
          latitude,
          longitude,
          avatar_config,
          owner_id,
          verifie
        )
      `)
      .eq("id", itemId)
      .maybeSingle();

    if (error || !data) return null;

    const photosBrutes = Array.isArray(data.photos)
      ? data.photos
      : typeof data.photos === "string"
      ? (() => {
          try {
            return JSON.parse(data.photos || "[]");
          } catch {
            return [data.photos];
          }
        })()
      : [];

    return {
      id: data.id,
      titre: data.titre,
      description: data.description,
      categorie: data.categorie,
      prix_xof: data.prix_xof,
      quantite: data.quantite,
      statut: data.statut,
      photos: photosBrutes.map(urlPhoto).filter(Boolean),
      maj_le: data.updated_at,
      boutique_id: data.store?.id,
      boutique_nom: data.store?.nom,
      boutique_quartier: data.store?.quartier,
      boutique_ville: data.store?.ville,
      boutique_lat: data.store?.latitude,
      boutique_lng: data.store?.longitude,
      boutique_avatar_config: data.store?.avatar_config || null,
      boutique_owner_id: data.store?.owner_id || null,
      boutique_verifie: data.store?.verifie || false,
      telephone_whatsapp: data.store?.telephone_whatsapp,
      whatsapp: data.store?.telephone_whatsapp,
      whatsappUrl: lienWhatsapp(data.store?.telephone_whatsapp, data.titre, data.id),
      distance_km: null,
      distanceLisible: data.store?.ville
        ? data.store?.quartier
          ? `${data.store.quartier}, ${data.store.ville}`
          : data.store.ville
        : "Sénégal",
    };
  } catch {
    return null;
  }
}

/**
 * Articles triés du plus proche au plus éloigné.
 *
 * Le tri est fait par la base (fonction rechercher_articles_proches), pas par
 * le navigateur : trier côté client supposerait de télécharger tout le
 * catalogue pour n'en afficher que le début.
 */
export async function chercherAutourDeMoi({
  latitude,
  longitude,
  rayonKm = 10,
  categorie = null,
  texte = null,
  seulementEnStock = false,
  limite = 40,
}) {
  if (!Number.isFinite(Number(latitude)) || !Number.isFinite(Number(longitude))) {
    throw new Error("Position indisponible. Autorisez la localisation pour trier par proximité.");
  }

  const { data, error } = await supabase.rpc("rechercher_articles_proches", {
    p_lat: Number(latitude),
    p_lng: Number(longitude),
    p_rayon_km: rayonKm,
    p_categorie: categorie,
    p_texte: texte,
    p_en_stock: seulementEnStock,
    p_limite: limite,
  });
  if (error) throw new Error(error.message);

  return (data || []).map((r) => ({
    ...r,
    photos: Array.isArray(r.photos) ? r.photos.map(urlPhoto) : [],
    whatsappUrl: lienWhatsapp(r.whatsapp, r.titre, r.id),
    distanceLisible: r.distance_km < 1 ? `${Math.round(r.distance_km * 1000)} m` : `${r.distance_km} km`,
  }));
}

/**
 * Boutiques de type 'service' ou 'etablissement' autour d'une position —
 * pendant de chercherAutourDeMoi pour les boutiques SANS aucun article.
 *
 * rechercher_articles_proches part de marketplace_items : une boutique
 * service/établissement (pas de catalogue produits) y est structurellement
 * invisible, quel que soit son statut. D'où cette fonction séparée, qui
 * interroge rechercher_boutiques_proches (SQL) directement sur
 * marketplace_stores.
 *
 * Forme de retour compatible avec un "regroupement par boutique" comme
 * celui déjà fait par les composants carte pour les articles (id, nom,
 * quartier, position, distance_km, articles: []) : ces boutiques peuvent
 * être fusionnées avec la liste de boutiques dérivée des articles sans
 * traitement spécial côté carte, seul le type_boutique varie l'icône/la
 * fiche affichée.
 */
export async function chercherServicesEtEtablissements({
  latitude,
  longitude,
  rayonKm = 10,
  texte = null,
  type = null, // 'service' | 'etablissement' | null (les deux)
  limite = 40,
} = {}) {
  if (!Number.isFinite(Number(latitude)) || !Number.isFinite(Number(longitude))) {
    return [];
  }

  const { data, error } = await supabase.rpc("rechercher_boutiques_proches", {
    p_lat: Number(latitude),
    p_lng: Number(longitude),
    p_rayon_km: rayonKm,
    p_texte: texte,
    p_type: type,
    p_limite: limite,
  });
  if (error) throw new Error(error.message);

  return (data || []).map((r) => ({
    id: r.id,
    nom: r.nom,
    quartier: r.quartier,
    ville: r.ville,
    type_boutique: r.type_boutique,
    metier: r.metier,
    description_prestation: r.description_prestation,
    categorie_etablissement: r.categorie_etablissement,
    mode_horaires: r.mode_horaires || "indiques",
    telephone_whatsapp: r.telephone_whatsapp,
    whatsappUrl: lienWhatsapp(r.telephone_whatsapp, r.nom),
    avatar_config: r.avatar_config || null,
    owner_id: r.owner_id || null,
    distance_km: r.distance_km,
    distanceLisible: r.distance_km == null ? "" : r.distance_km < 1 ? `${Math.round(r.distance_km * 1000)} m` : `${r.distance_km} km`,
    lat: r.latitude,
    lng: r.longitude,
    articles: [],
  }));
}

// ---------------------------------------------------------------------------
// Métiers (boutiques type_boutique = 'service')
// ---------------------------------------------------------------------------

/**
 * Liste prédéfinie proposée à la création/modification d'une boutique
 * service (voir FormulaireBoutique) — remplace l'ancien champ texte libre.
 * "Autre (précisez)" n'est pas une valeur stockée : sélectionnée, elle fait
 * apparaître un champ texte dont la saisie devient directement `metier`.
 */
export const METIERS_SERVICE = [
  "Chauffeur",
  "Mécanicien",
  "Livreur",
  "Plombier",
  "Électricien",
  "Maçon",
  "Peintre bâtiment",
  "Menuisier",
  "Femme de ménage",
  "Jardinier",
  "Coiffeur/Coiffeuse",
  "Couturier/Couturière",
  "Pharmacien",
  "Infirmier/Infirmière",
  "Sage-femme",
  "Professeur particulier",
  "Photographe",
];

/**
 * Métiers réglementés : mêmes chaînes EXACTES que côté serveur (policies RLS
 * marketplace_stores/marketplace_horaires + rechercher_boutiques_proches,
 * migration 20260912...) — une fiche portant un de ces métiers reste
 * masquée du public tant que verifie=false, même mécanisme que
 * categorie_etablissement IN ('point_wave','pharmacie','clinique'). Toute nouvelle profession
 * de santé ajoutée ici doit l'être aussi côté SQL, jamais l'un sans l'autre.
 */
export const METIERS_REGLEMENTES = ["Pharmacien", "Infirmier/Infirmière", "Sage-femme"];

// ---------------------------------------------------------------------------
// Horaires (établissements)
// ---------------------------------------------------------------------------

/** jour_semaine suit la convention JS `Date.getDay()` : 0 = dimanche. */
export const JOURS_SEMAINE = ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"];

/** Horaires d'ouverture d'un établissement, un par jour (0-6), triés. */
export async function obtenirHorairesBoutique(storeId) {
  if (!storeId) return [];
  const { data, error } = await supabase
    .from("marketplace_horaires")
    .select("jour_semaine, heure_ouverture, heure_fermeture, ferme_ce_jour")
    .eq("store_id", storeId)
    .order("jour_semaine", { ascending: true });
  if (error) throw new Error(error.message);
  return data || [];
}

/**
 * Remplace les horaires d'un établissement (les 7 jours d'un coup — voir
 * enregistrer_mes_horaires, qui met à jour mode_horaires sur marketplace_stores
 * puis supprime et réinsère la grille). `horaires` : [{ jour_semaine,
 * heure_ouverture, heure_fermeture, ferme_ce_jour }, ...].
 */
export async function enregistrerHoraires(storeId, horaires, modeHoraires = "indiques") {
  if (!storeId || storeId === "facilite_shop") return;
  try {
    const { error } = await supabase.rpc("enregistrer_mes_horaires", {
      p_store_id: storeId,
      p_horaires: horaires || [],
      p_mode_horaires: modeHoraires || "indiques",
    });
    if (error) {
      // Fallback si signature à 2 arguments
      const { error: errorFallback } = await supabase.rpc("enregistrer_mes_horaires", {
        p_store_id: storeId,
        p_horaires: horaires || [],
      });
      if (errorFallback) throw new Error(error.message || errorFallback.message);
    }
  } catch (err) {
    throw err;
  }
}

/**
 * Bascule "Disponible maintenant" / "Indisponible" — instantané, ne touche
 * jamais à la grille horaire déjà programmée (voir
 * definir_disponibilite_boutique, migration 20260917010000). Distinct de
 * enregistrerHoraires : sert le bouton rapide, pas le formulaire "Programmer".
 */
export async function definirDisponibiliteBoutique(storeId, disponible) {
  if (!storeId || storeId === "facilite_shop") return;
  const { error } = await supabase.rpc("definir_disponibilite_boutique", {
    p_store_id: storeId,
    p_disponible: Boolean(disponible),
  });
  if (error) throw new Error(error.message);
}

/**
 * Calcule le jour de la semaine (0 = Dimanche ... 6 = Samedi) et l'heure
 * actuelle sur le fuseau horaire officiel du Sénégal (Africa/Dakar, UTC+0).
 */
export function obtenirDateHeureDakar(date = new Date()) {
  try {
    const formateurJour = new Intl.DateTimeFormat("en-US", {
      timeZone: "Africa/Dakar",
      weekday: "short",
    });
    const formateurHeure = new Intl.DateTimeFormat("en-US", {
      timeZone: "Africa/Dakar",
      hour: "numeric",
      minute: "numeric",
      hour12: false,
    });
    const mapJours = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    const jourSemaine = mapJours[formateurJour.format(date)] ?? date.getUTCDay();

    const parties = formateurHeure.formatToParts(date);
    const heure = parseInt(parties.find((p) => p.type === "hour")?.value || "0", 10);
    const minute = parseInt(parties.find((p) => p.type === "minute")?.value || "0", 10);
    const minutesActuelles = heure * 60 + minute;

    return { jourSemaine, heure, minute, minutesActuelles };
  } catch {
    const jourSemaine = date.getUTCDay();
    const heure = date.getUTCHours();
    const minute = date.getUTCMinutes();
    return { jourSemaine, heure, minute, minutesActuelles: heure * 60 + minute };
  }
}

/**
 * Détermine le statut d'ouverture en direct pour un établissement.
 * Concerne uniquement type_boutique = 'etablissement'.
 *
 * Retourne un objet :
 * {
 *   ouvert: boolean | null,
 *   mode: 'indiques' | 'toujours_ouvert' | 'sur_rendez_vous',
 *   couleur: 'emerald' | 'rose' | 'sky' | 'zinc',
 *   texteBadge: string | null,
 *   texteDetail: string,
 *   renseigne: boolean
 * }
 */
export const HORAIRES_DEFAUT = [
  { jour_semaine: 1, heure_ouverture: "08:00:00", heure_fermeture: "18:00:00", ferme_ce_jour: false },
  { jour_semaine: 2, heure_ouverture: "08:00:00", heure_fermeture: "18:00:00", ferme_ce_jour: false },
  { jour_semaine: 3, heure_ouverture: "08:00:00", heure_fermeture: "18:00:00", ferme_ce_jour: false },
  { jour_semaine: 4, heure_ouverture: "08:00:00", heure_fermeture: "18:00:00", ferme_ce_jour: false },
  { jour_semaine: 5, heure_ouverture: "08:00:00", heure_fermeture: "18:00:00", ferme_ce_jour: false },
  { jour_semaine: 6, heure_ouverture: "09:00:00", heure_fermeture: "17:00:00", ferme_ce_jour: false },
  { jour_semaine: 0, heure_ouverture: "10:00:00", heure_fermeture: "15:00:00", ferme_ce_jour: true },
];

/**
 * Détermine en direct si une boutique/établissement est ouvert(e), fermé(e),
 * ouvert(e) 24h/24 ou sur rendez-vous à une heure donnée (fuseau Africa/Dakar).
 */
export function calculerStatutOuverture(boutique, horaires = [], dateReference = new Date()) {
  const mode = boutique?.mode_horaires || "indiques";

  // Bascule manuelle instantanée ("Disponible maintenant" / "Indisponible")
  // — un prestataire (livreur, électricien...) qui n'a pas de grille horaire
  // fixe. Voir definir_disponibilite_boutique (migration 20260917010000).
  if (mode === "manuel") {
    const disponible = boutique?.disponible_manuel !== false;
    return disponible
      ? {
          ouvert: true,
          mode: "manuel",
          couleur: "emerald",
          texteBadge: "Disponible",
          texteDetail: "Disponible maintenant",
          renseigne: true,
        }
      : {
          ouvert: false,
          mode: "manuel",
          couleur: "rose",
          texteBadge: "Indisponible",
          texteDetail: "Indisponible pour le moment",
          renseigne: true,
        };
  }

  if (mode === "toujours_ouvert") {
    return {
      ouvert: true,
      mode: "toujours_ouvert",
      couleur: "emerald",
      texteBadge: "Ouvert 24h/24",
      texteDetail: "Ouvert 24h/24, 7j/7",
      renseigne: true,
    };
  }

  if (mode === "sur_rendez_vous") {
    return {
      ouvert: null,
      mode: "sur_rendez_vous",
      couleur: "sky",
      texteBadge: "Sur rendez-vous",
      texteDetail: "Accueil uniquement sur rendez-vous",
      renseigne: true,
    };
  }

  // Mode "indiques" sans aucune ligne configurée : aucun badge plutôt qu'un
  // "Fermé" calculé sur une grille fictive — HORAIRES_DEFAUT ne sert que
  // d'aperçu visuel dans GrilleHorairesEtablissement (pour donner un exemple
  // de mise en forme au vendeur qui n'a encore rien renseigné), jamais de
  // base pour un vrai statut affiché à l'acheteur : ce serait trompeur
  // (établissement jamais configuré présenté comme "Fermé", donnée fausse).
  if (!Array.isArray(horaires) || horaires.length === 0) {
    return {
      ouvert: null,
      mode: "indiques",
      couleur: "zinc",
      texteBadge: null,
      texteDetail: "Horaires non renseignés",
      renseigne: false,
    };
  }

  const { jourSemaine, minutesActuelles } = obtenirDateHeureDakar(dateReference);
  const hJour = horaires.find((h) => Number(h.jour_semaine) === jourSemaine);

  if (!hJour || hJour.ferme_ce_jour || !hJour.heure_ouverture || !hJour.heure_fermeture) {
    return {
      ouvert: false,
      mode: "indiques",
      couleur: "rose",
      texteBadge: "Fermé",
      texteDetail: "Fermé aujourd'hui",
      renseigne: true,
    };
  }

  const parseMinutes = (str) => {
    if (!str) return null;
    const [h, m] = str.slice(0, 5).split(":").map(Number);
    if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
    return h * 60 + m;
  };

  const ouvMin = parseMinutes(hJour.heure_ouverture);
  const fermMin = parseMinutes(hJour.heure_fermeture);

  if (ouvMin === null || fermMin === null) {
    return {
      ouvert: false,
      mode: "indiques",
      couleur: "rose",
      texteBadge: "Fermé",
      texteDetail: "Fermé",
      renseigne: true,
    };
  }

  const formatHeure = (str) => str?.slice(0, 5) || "";

  let estOuvert = false;
  if (ouvMin < fermMin) {
    // Journée standard (ex. 08:00 - 18:00)
    estOuvert = minutesActuelles >= ouvMin && minutesActuelles < fermMin;
  } else if (ouvMin > fermMin) {
    // Nocturne passant minuit (ex. 20:00 - 04:00)
    estOuvert = minutesActuelles >= ouvMin || minutesActuelles < fermMin;
  } else {
    // 00:00 - 00:00 (ouvert toute la journée)
    estOuvert = true;
  }

  if (estOuvert) {
    return {
      ouvert: true,
      mode: "indiques",
      couleur: "emerald",
      texteBadge: "Ouvert",
      texteDetail: `Ferme à ${formatHeure(hJour.heure_fermeture)}`,
      renseigne: true,
    };
  } else {
    const detail = minutesActuelles < ouvMin
      ? `Ouvre à ${formatHeure(hJour.heure_ouverture)}`
      : "Fermé pour la journée";
    return {
      ouvert: false,
      mode: "indiques",
      couleur: "rose",
      texteBadge: "Fermé",
      texteDetail: detail,
      renseigne: true,
    };
  }
}

/**
 * Position du navigateur, en promesse. `enableHighAccuracy: false` — cette
 * position ne sert qu'à filtrer des articles par rayon en kilomètres (pas à
 * du guidage précis) : la précision GPS coûtait plusieurs secondes (voire le
 * timeout complet, appareils sans puce GPS) pour rien, alors que la
 * localisation réseau/Wi-Fi répond en général en moins d'une seconde pour un
 * usage largement suffisant ici. Signalé par l'utilisateur (bouton "Autour
 * de moi" long à s'ouvrir).
 */
export function positionActuelle() {
  return new Promise((resolve, reject) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      reject(new Error("Localisation non disponible sur cet appareil."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ latitude: p.coords.latitude, longitude: p.coords.longitude }),
      (err) => reject(new Error(err.message || "Localisation refusée.")),
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 }
    );
  });
}

// ---------------------------------------------------------------------------
// Jetons Marketplace (voir supabase/migrations/20260912020000_jetons_marketplace.sql)
// ---------------------------------------------------------------------------

/**
 * Taux de change courant — coût d'un jeton en FCFA et nombre de jetons
 * requis pour activer 1 an de Premium Marketplace. Lu depuis jetons_config
 * (table à une seule ligne, jamais codé en dur) : ces deux chiffres restent
 * à décider par le métier, ajustables par simple UPDATE SQL sans
 * redéploiement.
 */
export async function obtenirTauxJetons() {
  const { data, error } = await supabase
    .from("jetons_config")
    .select("cout_jeton_fcfa, jetons_requis_premium_an")
    .eq("id", 1)
    .single();
  if (error) throw new Error(error.message);
  return data;
}

/** Solde de jetons d'une boutique — 0 si elle n'a encore jamais rien acheté. */
export async function obtenirSoldeJetons(storeId) {
  if (!storeId) return 0;
  const { data, error } = await supabase
    .from("jetons_boutique")
    .select("solde_jetons")
    .eq("store_id", storeId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data?.solde_jetons ?? 0;
}

/** Historique des mouvements de jetons d'une boutique, plus récents d'abord. */
export async function obtenirHistoriqueJetons(storeId) {
  if (!storeId) return [];
  const { data, error } = await supabase
    .from("jetons_transactions")
    .select("id, montant, type, status, created_at")
    .eq("store_id", storeId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw new Error(error.message);
  return data || [];
}

/**
 * Période Premium Marketplace en cours pour une boutique, ou null si
 * aucune n'est active actuellement (expirée ou jamais activée). "Actif"
 * est vérifié à la lecture (date_expiration > maintenant), jamais stocké
 * comme booléen à tenir à jour.
 */
export async function obtenirPremiumActif(storeId) {
  if (!storeId) return null;
  const { data, error } = await supabase
    .from("premium_marketplace")
    .select("id, date_activation, date_expiration")
    .eq("store_id", storeId)
    .gt("date_expiration", new Date().toISOString())
    .order("date_expiration", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data || null;
}

/**
 * Active 1 an de Premium Marketplace pour une boutique en dépensant ses
 * jetons — dépense, journal et création de la période dans une seule
 * transaction atomique côté serveur (voir activer_premium_marketplace,
 * SECURITY DEFINER). Lève une erreur explicite (message lisible transmis
 * tel quel par PostgREST) si une période est déjà active, ou si le solde
 * est insuffisant.
 */
export async function activerPremiumMarketplace(storeId) {
  // Via la route serveur /api/premium/activer (et non plus supabase.rpc depuis le navigateur) : le serveur y voit la marque de l'application et refuse toute
  // dépense de jetons venue de la WebView (décision du 11/12/2026). Le message d'erreur reste celui de la fonction SQL.
  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData?.session?.access_token;
  if (!accessToken) throw new Error("Connectez-vous pour activer Premium Locaux.");
  const res = await fetch("/api/premium/activer", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ storeId }),
  });
  const corps = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(corps?.error || "Impossible d'activer Premium Locaux.");
  return corps.periode;
}

/**
 * Ensemble des store_id ayant actuellement une période Premium Marketplace
 * active — utilisé pour mettre en avant ces boutiques (tri + badge) sur la
 * carte et dans les résultats de recherche. Une seule requête légère,
 * jamais un JOIN ajouté aux fonctions de recherche existantes (rester au
 * plus près de ce qui existe déjà plutôt que remanier des RPC partagées).
 */
export async function obtenirBoutiquesPremiumActives() {
  const { data, error } = await supabase
    .from("premium_marketplace")
    .select("store_id")
    .gt("date_expiration", new Date().toISOString());
  if (error) throw new Error(error.message);
  return new Set((data || []).map((r) => r.store_id));
}


// ---------------------------------------------------------------------------
// Groupages (voir supabase/migrations/20261015120000_marketplace_groupages.sql)
// ---------------------------------------------------------------------------

/** Annonce une tournée (livreur accrédité). Les règles (futur, Sénégal, 3 ouverts max…) sont revérifiées en base. */
export async function publierGroupage(c) {
  const { data, error } = await supabase.rpc("publier_groupage", {
    p_depart_libelle: c.departLibelle,
    p_depart_lat: c.departLat,
    p_depart_lng: c.departLng,
    p_destination_libelle: c.destinationLibelle,
    p_destination_lat: c.destinationLat,
    p_destination_lng: c.destinationLng,
    p_heure_depart: c.heureDepart,
    p_places_max: c.placesMax,
    p_frais_xof: c.fraisXof,
    p_rayon_depart_km: c.rayonDepartKm,
    p_rayon_destination_km: c.rayonDestinationKm,
    p_note: c.note || null,
  });
  if (error) throw new Error(error.message);
  return data;
}

/** Mes groupages (RLS : le livreur voit les siens, y compris terminés et annulés). */
export async function chargerMesGroupages(userId) {
  if (!userId) return [];
  const { data, error } = await supabase
    .from("marketplace_groupages")
    .select("*")
    .eq("livreur_id", userId)
    .order("heure_depart", { ascending: false })
    .limit(20);
  if (error) throw new Error(error.message);
  return data || [];
}

/** Commandes d'un de mes groupages ; nom, téléphone et adresse restent vides tant que je n'ai pas accepté. */
export async function listerCommandesDeMonGroupage(groupageId) {
  const { data, error } = await supabase.rpc("lister_commandes_de_mon_groupage", { p_groupage_id: groupageId });
  if (error) throw new Error(error.message);
  return data || [];
}

export async function repondreCommandeGroupage(commandeId, accepter) {
  const { data, error } = await supabase.rpc("repondre_commande_groupage", { p_commande_id: commandeId, p_accepter: accepter });
  if (error) throw new Error(error.message);
  return data;
}

export async function demarrerGroupage(groupageId) {
  const { data, error } = await supabase.rpc("demarrer_groupage", { p_groupage_id: groupageId });
  if (error) throw new Error(error.message);
  return data;
}

export async function terminerGroupage(groupageId) {
  const { data, error } = await supabase.rpc("terminer_groupage", { p_groupage_id: groupageId });
  if (error) throw new Error(error.message);
  return data;
}

export async function annulerGroupage(groupageId) {
  const { data, error } = await supabase.rpc("annuler_groupage", { p_groupage_id: groupageId });
  if (error) throw new Error(error.message);
  return data;
}

/** Groupages ouverts qui vont vers ce point (lieu de livraison de l'acheteur). Prénom du livreur seulement, jamais son téléphone. */
export async function rechercherGroupages({ lat, lng, rayonKm = 25, limite = 30 }) {
  const { data, error } = await supabase.rpc("rechercher_groupages", { p_lat: lat, p_lng: lng, p_rayon_km: rayonKm, p_limite: limite });
  if (error) throw new Error(error.message);
  return data || [];
}

/** Rattache ma commande à un groupage ; la boutique, la destination et les places sont revérifiées en base. */
export async function rattacherCommandeAGroupage({ commandeId, groupageId, lat, lng }) {
  const { data, error } = await supabase.rpc("rattacher_commande_a_groupage", {
    p_commande_id: commandeId,
    p_groupage_id: groupageId,
    p_lat: lat,
    p_lng: lng,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function detacherCommandeDeGroupage(commandeId) {
  const { data, error } = await supabase.rpc("detacher_commande_de_groupage", { p_commande_id: commandeId });
  if (error) throw new Error(error.message);
  return data;
}

/** Infos de groupages (destination, heure, statut) pour les afficher sur mes commandes. RLS : ouverts et en route seulement. */
export async function chargerGroupagesParIds(ids) {
  const liste = [...new Set((ids || []).filter(Boolean))];
  if (liste.length === 0) return {};
  const { data, error } = await supabase
    .from("marketplace_groupages")
    .select("id, depart_libelle, destination_libelle, heure_depart, statut, frais_par_livraison_xof")
    .in("id", liste);
  if (error) throw new Error(error.message);
  return Object.fromEntries((data || []).map((g) => [g.id, g]));
}


// ---------------------------------------------------------------------------
// Voyages — transport de passagers (voir supabase/migrations/20261015160000_voyages.sql)
// ---------------------------------------------------------------------------

/** Mon profil chauffeur (s'il existe) et ma plus récente demande (en attente ou refusée, avec son motif). */
export async function chargerMonStatutChauffeur(userId) {
  if (!userId) return { chauffeur: null, demande: null };
  const [{ data: chauffeur }, { data: demande }] = await Promise.all([
    supabase.from("chauffeurs").select("*").eq("user_id", userId).maybeSingle(),
    supabase.from("chauffeurs_demandes").select("*").eq("user_id", userId).order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  return { chauffeur: chauffeur || null, demande: demande || null };
}

export async function demanderDevenirChauffeur(c) {
  const { data, error } = await supabase.rpc("demander_devenir_chauffeur", {
    p_nom_complet: c.nomComplet,
    p_telephone: c.telephone,
    p_ville_zone: c.villeZone,
    p_type_vehicule: c.typeVehicule,
    p_marque_modele: c.marqueModele,
    p_immatriculation: c.immatriculation,
    p_places_passagers: c.placesPassagers,
    p_document_urls: c.documentUrls,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function publierVoyage(c) {
  const { data, error } = await supabase.rpc("publier_voyage", {
    p_depart_libelle: c.departLibelle,
    p_depart_lat: c.departLat,
    p_depart_lng: c.departLng,
    p_destination_libelle: c.destinationLibelle,
    p_destination_lat: c.destinationLat,
    p_destination_lng: c.destinationLng,
    p_heure_depart: c.heureDepart,
    p_places_max: c.placesMax,
    p_prix_par_place_xof: c.prixParPlaceXof,
    p_rayon_prise_km: c.rayonPriseKm,
    p_rayon_destination_km: c.rayonDestinationKm,
    p_note: c.note || null,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function chargerMesVoyages(userId) {
  if (!userId) return [];
  const { data, error } = await supabase
    .from("voyages")
    .select("*")
    .eq("chauffeur_id", userId)
    .order("heure_depart", { ascending: false })
    .limit(20);
  if (error) throw new Error(error.message);
  return data || [];
}

/** Réservations de mon voyage ; nom et téléphone du passager vides tant que je ne l'ai pas accepté. */
export async function listerReservationsDeMonVoyage(voyageId) {
  const { data, error } = await supabase.rpc("lister_reservations_de_mon_voyage", { p_voyage_id: voyageId });
  if (error) throw new Error(error.message);
  return data || [];
}

export async function repondreReservationVoyage(reservationId, accepter) {
  const { data, error } = await supabase.rpc("repondre_reservation_voyage", { p_reservation_id: reservationId, p_accepter: accepter });
  if (error) throw new Error(error.message);
  return data;
}

export async function demarrerVoyage(voyageId) {
  const { data, error } = await supabase.rpc("demarrer_voyage", { p_voyage_id: voyageId });
  if (error) throw new Error(error.message);
  return data;
}

export async function terminerVoyage(voyageId) {
  const { data, error } = await supabase.rpc("terminer_voyage", { p_voyage_id: voyageId });
  if (error) throw new Error(error.message);
  return data;
}

export async function annulerVoyage(voyageId) {
  const { data, error } = await supabase.rpc("annuler_voyage", { p_voyage_id: voyageId });
  if (error) throw new Error(error.message);
  return data;
}

export async function envoyerPositionVoyage(voyageId, lat, lng) {
  const { data, error } = await supabase.rpc("mettre_a_jour_position_voyage", { p_voyage_id: voyageId, p_lat: lat, p_lng: lng });
  if (error) throw new Error(error.message);
  return data;
}

/** Voyages ouverts qui font mon trajet (prise en charge + destination). Prénom et type de véhicule seulement. */
export async function rechercherVoyages({ priseLat, priseLng, destLat, destLng, rayonKm = 25, limite = 30 }) {
  const { data, error } = await supabase.rpc("rechercher_voyages", {
    p_prise_lat: priseLat, p_prise_lng: priseLng, p_dest_lat: destLat, p_dest_lng: destLng, p_rayon_km: rayonKm, p_limite: limite,
  });
  if (error) throw new Error(error.message);
  return data || [];
}

export async function reserverVoyage({ voyageId, places, priseLibelle, priseLat, priseLng, destLat, destLng }) {
  const { data, error } = await supabase.rpc("reserver_voyage", {
    p_voyage_id: voyageId, p_places: places, p_prise_libelle: priseLibelle,
    p_prise_lat: priseLat, p_prise_lng: priseLng, p_dest_lat: destLat, p_dest_lng: destLng,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function annulerReservationVoyage(reservationId) {
  const { data, error } = await supabase.rpc("annuler_reservation_voyage", { p_reservation_id: reservationId });
  if (error) throw new Error(error.message);
  return data;
}

/** Mes réservations de voyage, les plus récentes d'abord (RLS : uniquement les miennes). */
export async function chargerMesReservationsVoyage(userId) {
  if (!userId) return [];
  const { data, error } = await supabase
    .from("voyages_reservations")
    .select("*")
    .eq("passager_id", userId)
    .order("created_at", { ascending: false })
    .limit(30);
  if (error) throw new Error(error.message);
  return data || [];
}

/** Infos des voyages ouverts ou en route auxquels je suis rattaché (les voyages terminés ne sont plus lisibles). */
export async function chargerVoyagesParIds(ids) {
  const liste = [...new Set((ids || []).filter(Boolean))];
  if (liste.length === 0) return {};
  const { data, error } = await supabase
    .from("voyages")
    .select("id, depart_libelle, depart_lat, depart_lng, destination_libelle, destination_lat, destination_lng, heure_depart, statut, prix_par_place_xof")
    .in("id", liste);
  if (error) throw new Error(error.message);
  return Object.fromEntries((data || []).map((v) => [v.id, v]));
}

/** Nom, téléphone, véhicule et plaque du chauffeur : renvoyés seulement une fois ma réservation acceptée. */
export async function infosChauffeurDeMaReservation(reservationId) {
  const { data, error } = await supabase.rpc("infos_chauffeur_de_ma_reservation", { p_reservation_id: reservationId });
  if (error) throw new Error(error.message);
  return (data && data[0]) || null;
}

/** Dernière position connue du chauffeur (lisible seulement par lui et les passagers acceptés). */
export async function chargerPositionVoyage(voyageId) {
  const { data, error } = await supabase.from("voyages_positions").select("lat, lng, maj_le").eq("voyage_id", voyageId).maybeSingle();
  if (error) throw new Error(error.message);
  return data || null;
}

// ---------------------------------------------------------------------------
// Livraison bloquée (voir supabase/migrations/20261016120000_livraison_litiges.sql)
// ---------------------------------------------------------------------------

/** L'acheteur signale une livraison qui n'avance plus ; refusé tant que le délai d'inactivité n'est pas écoulé. */
export async function signalerLivraisonBloquee(commandeId, motif) {
  const { data, error } = await supabase.rpc("signaler_livraison_bloquee", { p_commande_id: commandeId, p_motif: motif || null });
  if (error) throw new Error(error.message);
  return data;
}

/** Ids des commandes pour lesquelles un signalement est déjà en cours d'examen. */
export async function chargerLitigesOuverts() {
  const { data, error } = await supabase.from("livraison_litiges").select("commande_id").is("resolu_le", null);
  if (error) throw new Error(error.message);
  return (data || []).map((l) => l.commande_id);
}

// ---------------------------------------------------------------------------
// Logo (photo) d'une boutique — migration 20261018140000_boutique_logo.sql
// ---------------------------------------------------------------------------

/** Associe l'id de chaque boutique qui a un logo à l'URL publique de ce logo (une seule requête légère). */
export async function chargerLogosBoutiques() {
  const { data, error } = await supabase.from("marketplace_stores").select("id, logo_photo").not("logo_photo", "is", null);
  if (error) throw new Error(error.message);
  return new Map((data || []).map((r) => [r.id, urlPhoto(r.logo_photo)]));
}

/** Enregistre (ou retire, avec null) le logo de la boutique : seul son propriétaire le peut (fonction SQL). */
export async function definirLogoMaBoutique(storeId, chemin) {
  const { error } = await supabase.rpc("definir_logo_ma_boutique", { p_store_id: storeId, p_logo: chemin });
  if (error) throw new Error(error.message);
}

/**
 * Réduit la photo (800 px au plus, JPEG) puis l'envoie dans le bucket des photos, dans le dossier du vendeur
 * (exigé par la règle de stockage). Renvoie le chemin à enregistrer avec definirLogoMaBoutique.
 */
export async function televerserLogoBoutique(userId, fichier) {
  if (!userId) throw new Error("Connexion requise.");
  if (!fichier || !fichier.type?.startsWith("image/")) throw new Error("Choisissez une image (JPG, PNG ou WebP).");
  const image = await new Promise((resolve, reject) => {
    const url = URL.createObjectURL(fichier);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Cette image ne peut pas être lue."));
    };
    img.src = url;
  });
  const taille = Math.min(800, Math.max(image.width, image.height));
  const ratio = taille / Math.max(image.width, image.height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.width * ratio);
  canvas.height = Math.round(image.height * ratio);
  canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
  if (!blob) throw new Error("Compression de l'image impossible.");
  const chemin = `${userId}/logo-${Date.now()}.jpg`;
  const { error } = await supabase.storage.from(BUCKET).upload(chemin, blob, { contentType: "image/jpeg" });
  if (error) throw new Error(`Envoi du logo impossible : ${error.message}`);
  return chemin;
}
