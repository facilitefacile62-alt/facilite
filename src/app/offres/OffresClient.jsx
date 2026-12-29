"use client";
/* eslint-disable @next/next/no-img-element */

import { sansAccent } from "@/lib/texte";
import { useState, useEffect, useMemo, useCallback, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { SELECT_LISTE_OFFRES } from "@/lib/colonnesOffres";
import { creerRafraichissement } from "@/lib/rafraichissementAccueil";
import { chargerNiveauxEtudes, comparerNiveaux } from "@/lib/niveauxEtudes";
import { useAuth } from "@/context/AuthContext";
import ApplyModal from "@/components/ApplyModal";
import SocialShareButtons from "@/components/SocialShareButtons";
import OfferImageWatermark from "@/components/OfferImageWatermark";
import OfferMediaGallery from "@/components/OfferMediaGallery";
import { interleaveSponsoredOffers, isOfferActivelySponsored } from "@/lib/sponsoredFeed";
import { LISTING_TYPE_LABELS, LISTING_TYPE_HERO } from "@/lib/listingTypes";
import { isOfferExpired } from "@/lib/offerExpiration";
import { nettoyerOffresAffichees } from "@/lib/nettoyerTexteOffre";
import { libelleContrat } from "@/lib/contratOffre";
import { adresseImage } from "@/lib/imagesPubliques";
// Import manquant depuis l'ajout des bascules de fonctionnalités sur cette
// page : les trois symboles étaient utilisés sans jamais être importés, et
// /offres tombait en production sur « ReferenceError: DEFAULT_FEATURE_TREE
// is not defined » — page entièrement blanche, aucune offre affichée.
//
// Ni `next build` ni ESLint ne l'ont vu : le build ne résout pas les
// identifiants libres d'un module client, et la règle no-undef n'est pas
// active dans cette configuration. Seule l'ouverture réelle de la page le
// révélait.
import { DEFAULT_FEATURE_TREE, subscribeFeatureFlagsTree, isFeatureAllowed } from "@/lib/featureFlags";
import { useCandidateMatchScores } from "@/lib/useCandidateMatchScores";
import BadgeMatchingOffre from "@/components/BadgeMatchingOffre";
import { NIVEAUX_OFFRE, correspondAuFiltre, texteNiveaux } from "@/lib/niveauxOffre";

export const dynamic = "force-dynamic";

// Taille d'une page du catalogue. Mesuré le 2026-08-24 : les 56 offres
// complètes pèsent 529,3 Ko de JSON par visite, la première page de 12 en
// pèse 44,5 Ko.
const TAILLE_PAGE = 12;


const FALLBACK_JOB_POSTERS = [
  "/affichedoffre.jpeg",
  "/affiche_boostez_carriere.jpg",
  "/affiche_professionnel.jpeg",
  "/affiche_cv_pro.jpg",
  "/pub.jpeg",
  "/c2k_sabodala.jpg",
  "/affiche2.jpg",
  "/pub3.jpeg",
  "/demdikk.jpeg",
  "/soboa.png",
];

const OFFICIAL_FORMATION_OFFERS = [
  {
    id: "formation-redaction-cv",
    title: "Formation Rédaction de CV Professionnel & Certification ATS",
    company: "Facilité Academy",
    instructor: "Facilité Academy · Experts Recrutement ATS",
    contract_type: "Formation Certifiante",
    location: "En ligne / Dakar, Sénégal",
    description: "🎓 Masterclass Officielle : Maîtrisez la conception de CV d'élite à fort impact, optimisés pour franchir les filtres ATS et convaincre les recruteurs en moins de 10 secondes. Certification professionnelle délivrée.",
    image_url: "/affiche_cv_pro.jpg",
    created_at: new Date().toISOString(),
    is_active: true,
    listing_type: "formation",
    is_sponsored: true,
    sponsor_priority: 100,
    sector: "Formation Numérique & E-learning",
    external_link: "/formation-redaction-cv",
    external_button_label: "Commencer",
    price: "15 000 FCFA",
    original_price: "25 000 FCFA",
    rating: 4.9,
    reviews_count: 321,
    badge_label: "Meilleure vente",
    contact_phone: "+221 77 140 08 32",
    contact_email: "contact@ffacilite.com",
  },
];

const COMPANY_COLORS = [
  "bg-emerald-600",
  "bg-blue-600",
  "bg-purple-600",
  "bg-amber-600",
  "bg-rose-600",
  "bg-teal-600",
  "bg-indigo-600",
  "bg-cyan-600",
];

function getOfferImage(offer, index = 0) {
  if (offer.image_url && offer.image_url.trim()) return offer.image_url;
  if (offer.image && offer.image.trim()) return offer.image;
  return FALLBACK_JOB_POSTERS[index % FALLBACK_JOB_POSTERS.length];
}

function OffresContent({ listingType } = {}) {
  const searchParams = useSearchParams();
  const queryParam = searchParams?.get("q") || "";

  // Session/profil chargés une seule fois pour toute l'app par AuthContext
  // (Point F1) — plus de getSession() ni de fetch profiles/user_roles propre
  // à cette page ; candidateEducationLevel dérivé directement du profil déjà
  // en contexte.
  const { session: userSession, profile: authProfile } = useAuth();
  const candidateEducationCode = authProfile?.education_level_code || "";
  const [niveauxEtudes, setNiveauxEtudes] = useState([]);
  const [offers, setOffers] = useState([]);
  const [loading, setLoading] = useState(true);
  // Pagination (2026-08-24) : la page chargeait les 56 offres complètes à
  // chaque visite — 529,3 Ko de JSON mesurés, pour un travail base de
  // données de 124 ms / 1,6 Ko une fois paginé. La première page ne coûte
  // plus que 44,5 Ko.
  const [totalOffres, setTotalOffres] = useState(null);
  const [toutCharge, setToutCharge] = useState(false);
  const [chargementSuite, setChargementSuite] = useState(false);
  const [activeTab, setActiveTab] = useState("available"); // "available" | "expired"
  const [searchQuery, setSearchQuery] = useState(queryParam);
  const [locationFilter, setLocationFilter] = useState("");
  const [niveauFiltre, setNiveauFiltre] = useState("");
  const [applyingOffer, setApplyingOffer] = useState(null);
  const [viewImageModal, setViewImageModal] = useState({ isOpen: false, url: null });

  // Stabilise la référence de job passé à ApplyModal
  const stableApplyingJob = useMemo(() => {
    if (!applyingOffer) return null;
    return {
      id: applyingOffer.id,
      titleFR: applyingOffer.title,
      titleEN: applyingOffer.title,
      company: applyingOffer.company,
      isSpontaneous: applyingOffer.isSpontaneous,
      recruiterEmail: applyingOffer.contact_email || applyingOffer.recruiterEmail || "",
      recruiterId: applyingOffer.recruiter_id || applyingOffer.recruiterId || null,
    };
  }, [applyingOffer]);

  const [toast, setToast] = useState("");

  const [semanticResults, setSemanticResults] = useState(null);
  const [isSemanticSearching, setIsSemanticSearching] = useState(false);
  const [semanticSearchError, setSemanticSearchError] = useState("");

  // Badge de correspondance candidat (point 7) — un seul appel en lot
  // (match_job_offers, même RPC que semanticResults ci-dessus et que les
  // recommandations de candidat/page.js), jamais un appel par carte. Voir
  // src/lib/useCandidateMatchScores.js (partagé avec HomeClient.jsx —
  // avant, ce bloc était copié-collé à l'identique aux deux endroits).
  const candidateMatchScores = useCandidateMatchScores(userSession?.user?.id);

  // Arbre dynamique de feature flags & permissions
  const [featureFlagsTree, setFeatureFlagsTree] = useState(DEFAULT_FEATURE_TREE);

  useEffect(() => subscribeFeatureFlagsTree(setFeatureFlagsTree), []);

  const userRole = !userSession ? "visitor" : authProfile?.role === "admin" ? "admin" : authProfile?.role === "recruiter" ? "recruiter" : "user";
  const checkFeatureAllowed = useCallback((featureKey) => {
    if (!featureKey) return true;
    return isFeatureAllowed(featureFlagsTree, featureKey, userRole);
  }, [featureFlagsTree, userRole]);

  const triggerToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(""), 3500);
  };


  useEffect(() => {
    let monte = true;
    chargerNiveauxEtudes().then((liste) => {
      if (monte) setNiveauxEtudes(liste);
    });
    return () => {
      monte = false;
    };
  }, []);

  useEffect(() => {
    if (queryParam) {
      setSearchQuery(queryParam);
    }
  }, [queryParam]);

  useEffect(() => {
    const applyId = searchParams?.get("apply") || searchParams?.get("postuler");
    if (applyId && offers.length > 0) {
      const match = offers.find((o) => String(o.id) === String(applyId));
      if (match) {
        setApplyingOffer(match);
      }
    }
  }, [searchParams, offers]);

  // Une seule construction de requête pour les trois chemins (première
  // page, page suivante, chargement complet) : le filtre serveur sur
  // listing_type des pages /concours et /formations ne peut pas diverger
  // d'un chemin à l'autre.
  const requeteOffres = useCallback(
    async (debut, fin) => {
      let query = supabase
        .from("job_offers")
        .select(SELECT_LISTE_OFFRES, { count: "exact" })
        .order("created_at", { ascending: false });
      if (listingType) {
        query = query.eq("listing_type", listingType);
      }
      return query.range(debut, fin);
    },
    [listingType]
  );

  const chargerPageSuivante = useCallback(async () => {
    if (chargementSuite || toutCharge) return;
    setChargementSuite(true);
    try {
      const { data, count, error } = await requeteOffres(offers.length, offers.length + TAILLE_PAGE - 1);
      if (!error) {
        // "draft" seulement (jamais is_active === false en général) : une
        // offre approuvée puis désactivée par un admin doit rester dans la
        // liste pour pouvoir apparaître dans l'onglet "Offres expirées"
        // (isOfferExpired la couvre déjà, critère 2) — l'exclure ici
        // l'empêchait d'y apparaître, même une fois toutes les offres
        // chargées.
        const nouvelles = nettoyerOffresAffichees((data || []).filter((o) => (o.status || "").toLowerCase() !== "draft"));
        setOffers((prev) => {
          // Dédoublonnage : une offre publiée entre deux pages décale la
          // fenêtre et pourrait renvoyer une ligne déjà affichée.
          const vus = new Set(prev.map((o) => String(o.id)));
          const cumul = [...prev, ...nouvelles.filter((o) => !vus.has(String(o.id)))];
          if (typeof count === "number" && cumul.length >= count) setToutCharge(true);
          return cumul;
        });
        if (typeof count === "number") setTotalOffres(count);
        if (!data || data.length === 0) setToutCharge(true);
      }
    } finally {
      setChargementSuite(false);
    }
  }, [chargementSuite, toutCharge, offers.length, requeteOffres]);

  // Recherche et filtres travaillent sur le tableau complet : dès que
  // l'utilisateur en active un, on charge tout une fois pour toutes plutôt
  // que de chercher dans une page partielle. La grande majorité des visites
  // ne cherche rien et ne paie donc jamais les 529 Ko.
  const chargerToutesLesOffres = useCallback(async () => {
    if (toutCharge) return;
    setChargementSuite(true);
    try {
      const { data, count, error } = await requeteOffres(0, Math.max((totalOffres || 1000) - 1, TAILLE_PAGE - 1));
      if (!error) {
        setOffers(nettoyerOffresAffichees((data || []).filter((o) => (o.status || "").toLowerCase() !== "draft")));
        if (typeof count === "number") setTotalOffres(count);
        setToutCharge(true);
      }
    } finally {
      setChargementSuite(false);
    }
  }, [toutCharge, totalOffres, requeteOffres]);

  useEffect(() => {
    if (searchQuery.trim() || locationFilter.trim() || niveauFiltre) {
      chargerToutesLesOffres();
    }
  }, [searchQuery, locationFilter, niveauFiltre, chargerToutesLesOffres]);

  useEffect(() => {
    async function loadData() {
      try {
        // Première page seulement : le tri et les filtres restent appliqués
        // côté client (filteredOffers, interleaveSponsoredOffers), donc
        // toute recherche déclenche d'abord chargerToutesLesOffres() —
        // sans quoi on ne chercherait que dans la page affichée.
        const { data, count, error } = await requeteOffres(0, TAILLE_PAGE - 1);

        if (error) {
          console.error("Erreur chargement des offres:", error);
        } else {
          const activeOffers = nettoyerOffresAffichees((data || []).filter((o) => (o.status || "").toLowerCase() !== "draft"));
          setOffers(activeOffers);
          setTotalOffres(typeof count === "number" ? count : null);
          setToutCharge(typeof count === "number" ? activeOffers.length >= count : true);
        }
      } catch (err) {
        console.error("Exception chargement des offres:", err);
      } finally {
        setLoading(false);
      }
    }
    // Événements temps réel regroupés (une seule requête 5 s après le dernier) et différés tant que l'onglet est caché ; pas de sondage (il n'y en avait pas).
    const rafraichissement = creerRafraichissement({
      charger: loadData,
      estVisible: () => document.visibilityState === "visible",
      intervalleVisibleMs: null,
      ecartMinimalMs: null,
    });
    rafraichissement.demarrer();

    // Abonnement Realtime Supabase sur la table job_offers
    const channel = supabase
      .channel(`public-job-offers-catalog-${listingType || "all"}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "job_offers" },
        () => {
          rafraichissement.surChangement();
        }
      )
      .subscribe();

    const handleVisibility = () => {
      rafraichissement.surVisibilite();
    };
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      supabase.removeChannel(channel);
      document.removeEventListener("visibilitychange", handleVisibility);
      rafraichissement.arreter();
    };
    // requeteOffres est mémoïsée sur listingType : sans elle dans les
    // dépendances, loadData garderait une fermeture obsolète et pourrait
    // interroger le mauvais listing_type après une navigation
    // /offres -> /concours.
  }, [listingType, requeteOffres]);

  const handleSemanticSearch = async () => {
    const query = searchQuery.trim();
    if (!query) return;

    setIsSemanticSearching(true);
    setSemanticSearchError("");

    try {
      const { data: embedData, error: embedError } = await supabase.functions.invoke("gemini-orchestrator", {
        body: { action: "embed", text: query },
      });

      if (embedError || !embedData?.success || !Array.isArray(embedData?.embedding)) {
        throw new Error(embedData?.error || embedError?.message || "Échec de la génération de l'embedding.");
      }

      const { data: matches, error: matchError } = await supabase.rpc("match_job_offers", {
        query_embedding: `[${embedData.embedding.join(",")}]`,
        match_threshold: 0.5,
        match_count: 10,
      });

      if (matchError) {
        throw matchError;
      }

      const simMap = {};
      (matches || []).forEach((m) => {
        simMap[m.id] = m.similarity;
      });
      setSemanticResults(simMap);
    } catch (err) {
      console.error("Erreur recherche sémantique:", err);
      setSemanticSearchError(err?.message || "Erreur lors de la recherche sémantique.");
    } finally {
      setIsSemanticSearching(false);
    }
  };

  const handleResetSearch = () => {
    setSearchQuery("");
    setSemanticResults(null);
    setSemanticSearchError("");
  };

  // Fusionne les formations certifiées officielles dans le catalogue quand listingType === "formation"
  const allBaseOffers = useMemo(() => {
    let base = offers;
    if (listingType === "formation") {
      const existingIds = new Set(offers.map((o) => String(o.id)));
      const staticToAdd = OFFICIAL_FORMATION_OFFERS.filter((o) => !existingIds.has(String(o.id)));
      base = [...staticToAdd, ...offers];
    }
    return base;
  }, [offers, listingType]);

  const filteredOffers = useMemo(() => {
    let list = allBaseOffers.filter((offer) => {
      if (semanticResults !== null) {
        if (!(offer.id in semanticResults)) return false;
      } else if (searchQuery.trim()) {
        const q = sansAccent(searchQuery);
        const matchTitle = sansAccent(offer.title).includes(q);
        const matchComp = sansAccent(offer.company).includes(q);
        const matchDesc = sansAccent(offer.description).includes(q);
        const matchLoc = sansAccent(offer.location).includes(q);

        const reqSkills = Array.isArray(offer.required_skills)
          ? sansAccent(offer.required_skills.join(" "))
          : sansAccent(offer.required_skills);
        const matchSkills = reqSkills.includes(q);

        if (!matchTitle && !matchComp && !matchDesc && !matchLoc && !matchSkills) {
          return false;
        }
      }

      if (locationFilter) {
        const locMatch = sansAccent(offer.location).includes(sansAccent(locationFilter));
        if (!locMatch) return false;
      }

      return correspondAuFiltre(offer, niveauFiltre);
    });

    if (semanticResults !== null) {
      list = [...list].sort((a, b) => {
        const simA = semanticResults[a.id] || 0;
        const simB = semanticResults[b.id] || 0;
        return simB - simA;
      });
    }

    return list;
  }, [allBaseOffers, semanticResults, searchQuery, locationFilter, niveauFiltre]);

  // Séparation en offres disponibles (actives) et offres expirées (FOMO)
  const availableOffers = useMemo(() => {
    return filteredOffers.filter((o) => !isOfferExpired(o));
  }, [filteredOffers]);

  const expiredOffers = useMemo(() => {
    return filteredOffers.filter((o) => isOfferExpired(o));
  }, [filteredOffers]);

  const currentTabOffers = activeTab === "expired" ? expiredOffers : availableOffers;

  // Entrelace 1 offre sponsorisée active toutes les 5 offres standard (uniquement sur le flux des offres disponibles)
  const feedOffers = useMemo(() => {
    return activeTab === "available"
      ? interleaveSponsoredOffers(currentTabOffers, { everyN: 5 })
      : currentTabOffers;
  }, [activeTab, currentTabOffers]);

  // Bannière hero pilotée par le vrai listing_type (prop) pour une page
  // catégorie dédiée (/concours, /formations...), pas par une détection de
  // texte tapé dans la recherche — remplace l'ancienne heuristique
  // isFormationCategory/isConcoursCategory, devenue incorrecte depuis que
  // listing_type existe et que ces pages filtrent réellement dessus.
  const hero = LISTING_TYPE_HERO[listingType] || LISTING_TYPE_HERO.offre_emploi;

  return (
    <div className="min-h-screen flex flex-col bg-gray-50 text-gray-900 font-sans pb-16">
      {/* Toast Notification */}
      <div
        className={`fixed top-20 right-4 z-[700] bg-gray-900 text-white px-5 py-3 rounded-2xl shadow-2xl transition-all duration-300 transform ${
          toast ? "translate-y-0 opacity-100" : "-translate-y-4 opacity-0 pointer-events-none"
        }`}
      >
        <span className="text-sm font-semibold">{toast}</span>
      </div>

      <main className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 pt-3 sm:pt-6 pb-12 flex-1 w-full">
        {/* Hero Banner (Format Compact & Raffiné) */}
        <div className={`bg-gradient-to-r from-emerald-800 via-teal-900 to-emerald-950 rounded-2xl sm:rounded-3xl ${listingType === "formation" ? "p-3.5 sm:py-4 sm:px-6 mb-4" : "p-4 sm:p-6 mb-4 sm:mb-6"} text-white shadow-sm sm:shadow-md relative overflow-hidden`}>
          <div className="absolute top-0 right-0 p-2 sm:p-4 opacity-10 pointer-events-none">
            <i className={`fa-solid ${hero.icon} ${listingType === "formation" ? "text-4xl sm:text-6xl" : "text-5xl sm:text-7xl"}`}></i>
          </div>
          <span className="text-[9px] sm:text-[11px] font-extrabold text-emerald-300 uppercase tracking-widest block mb-0.5 sm:mb-1 relative z-10">
            {hero.eyebrow}
          </span>
          <h1 className={`${listingType === "formation" ? "text-base sm:text-xl md:text-2xl" : "text-lg sm:text-2xl md:text-3xl"} font-extrabold tracking-tight mb-1 relative z-10 leading-snug`}>
            {hero.title}
          </h1>
          <p className="text-[11px] sm:text-xs text-emerald-100 font-medium leading-relaxed max-w-2xl relative z-10">
            {hero.description}
          </p>
        </div>

        {/* Barre de Recherche & Filtres (Filtres sur les offres d'emploi & Recherche IA) - Masquée sur la page formations */}
        {listingType !== "formation" && (checkFeatureAllowed("feat_offres_filtres") || checkFeatureAllowed("feat_offres_recherche_ia")) && (
          <div className="bg-white p-3.5 sm:p-5 rounded-2xl border border-gray-200 shadow-xs mb-4 sm:mb-8">
            <div className="flex flex-col md:flex-row items-center gap-2.5 sm:gap-4">
              {checkFeatureAllowed("feat_offres_filtres") && (
                <>
                  <div className="relative flex-1 w-full">
                    <i className="fa-solid fa-search absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 text-sm"></i>
                    <input
                      type="text"
                      placeholder="Mot-clé (titre, compétence, entreprise)..."
                      value={searchQuery}
                      onChange={(e) => {
                        setSearchQuery(e.target.value);
                        if (semanticResults !== null) setSemanticResults(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") handleSemanticSearch();
                      }}
                      className="w-full pl-10 pr-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white transition"
                    />
                  </div>

                  <div className="relative w-full md:w-64">
                    <i className="fa-solid fa-location-dot absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 text-sm"></i>
                    <input
                      type="text"
                      placeholder="Ville / Localisation..."
                      value={locationFilter}
                      onChange={(e) => setLocationFilter(e.target.value)}
                      className="w-full pl-10 pr-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white transition"
                    />
                  </div>

                  <select
                    aria-label="Filtrer par niveau d'étude"
                    value={niveauFiltre}
                    onChange={(e) => setNiveauFiltre(e.target.value)}
                    className="w-full md:w-56 px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white transition cursor-pointer"
                  >
                    <option value="">Tous les niveaux d&apos;étude</option>
                    {NIVEAUX_OFFRE.filter((n) => n.valeur !== "AUTRE" && n.valeur !== "AUCUN").map((n) => (
                      <option key={n.valeur} value={n.valeur}>{n.libelle}</option>
                    ))}
                  </select>
                </>
              )}

              {checkFeatureAllowed("feat_offres_recherche_ia") && (
                <button
                  onClick={handleSemanticSearch}
                  disabled={isSemanticSearching || !searchQuery.trim()}
                  className={`w-full md:w-auto px-5 py-2.5 rounded-xl font-extrabold text-xs transition flex items-center justify-center gap-2 cursor-pointer shadow-xs ${
                    isSemanticSearching || !searchQuery.trim()
                      ? "bg-emerald-200 text-emerald-800 cursor-not-allowed"
                      : "bg-emerald-600 hover:bg-emerald-700 text-white"
                  }`}
                >
                  {isSemanticSearching ? (
                    <>
                      <i className="fa-solid fa-circle-notch fa-spin"></i>
                      <span>Recherche IA...</span>
                    </>
                  ) : (
                    <>
                      <i className="fa-solid fa-wand-magic-sparkles"></i>
                      <span>Recherche IA</span>
                    </>
                  )}
                </button>
              )}
            </div>

            {checkFeatureAllowed("feat_offres_recherche_ia") && semanticSearchError && (
              <p className="mt-3 text-xs font-bold text-rose-600 bg-rose-50 p-2.5 rounded-xl border border-rose-100">
                <i className="fa-solid fa-triangle-exclamation mr-1.5"></i>
                {semanticSearchError}
              </p>
            )}

            {checkFeatureAllowed("feat_offres_recherche_ia") && semanticResults !== null && (
              <div className="mt-3 flex items-center justify-between bg-emerald-50 border border-emerald-200 p-3 rounded-xl text-xs text-emerald-900 font-medium">
                <span>
                  <i className="fa-solid fa-brain mr-1.5 text-emerald-700"></i>
                  Résultats triés par pertinence sémantique (IA) pour « <strong>{searchQuery}</strong> »
                </span>
                <button
                  onClick={() => setSemanticResults(null)}
                  className="text-emerald-700 font-bold underline hover:text-emerald-900 cursor-pointer"
                >
                  Revenir au filtre texte
                </button>
              </div>
            )}
          </div>
        )}

        {/* Système d'onglets FOMO : Offres disponibles vs Offres expirées - Masqué sur la page formations */}
        {listingType !== "formation" && checkFeatureAllowed("feat_offres_onglets_status") && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6 bg-white dark:bg-gray-900 p-2 sm:p-2.5 rounded-2xl border border-gray-200 dark:border-gray-800 shadow-xs">
            <div className="flex items-center gap-1.5 p-1 bg-gray-100 dark:bg-gray-800/80 rounded-xl w-full sm:w-auto">
              <button
                type="button"
                onClick={() => setActiveTab("available")}
                className={`flex-1 sm:flex-initial flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg font-black text-xs sm:text-sm transition-all cursor-pointer select-none ${
                  activeTab === "available"
                    ? "bg-white dark:bg-gray-900 text-emerald-700 dark:text-[#10E688] shadow-xs"
                    : "text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white"
                }`}
              >
                <i className="fa-solid fa-bolt text-emerald-500"></i>
                <span>Offres disponibles</span>
                <span
                  className={`text-[11px] px-2 py-0.5 rounded-full font-extrabold transition ${
                    activeTab === "available"
                      ? "bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-[#10E688]"
                      : "bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300"
                  }`}
                >
                  {availableOffers.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveTab("expired");
                  // Sans ce chargement, l'onglet n'évalue que la première
                  // page (12 offres les plus récentes, voir TAILLE_PAGE) —
                  // une offre fraîchement publiée n'a presque jamais une
                  // deadline déjà dépassée, donc l'onglet semblait toujours
                  // vide malgré de vraies offres expirées plus loin dans la
                  // liste. Idempotent si déjà tout chargé (toutCharge).
                  chargerToutesLesOffres();
                }}
                className={`flex-1 sm:flex-initial flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg font-black text-xs sm:text-sm transition-all cursor-pointer select-none ${
                  activeTab === "expired"
                    ? "bg-white dark:bg-gray-900 text-rose-600 dark:text-rose-400 shadow-xs"
                    : "text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white"
                }`}
              >
                <i className="fa-solid fa-hourglass-end text-rose-500"></i>
                <span>Offres expirées</span>
                <span
                  className={`text-[11px] px-2 py-0.5 rounded-full font-extrabold transition ${
                    activeTab === "expired"
                      ? "bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-400"
                      : "bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300"
                  }`}
                >
                  {expiredOffers.length}
                </span>
              </button>
            </div>

            {/* Bannière d'incitation & effet FOMO */}
            {activeTab === "expired" ? (
              <div className="flex items-center gap-2 text-xs font-bold text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2 rounded-xl border border-rose-200/80 dark:border-rose-900/50">
                <i className="fa-solid fa-clock-rotate-left"></i>
                <span>Ces opportunités sont clôturées. Consultez les offres disponibles pour postuler à temps !</span>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-xs font-bold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2 rounded-xl border border-emerald-200/80 dark:border-emerald-900/50">
                <i className="fa-solid fa-fire text-amber-500"></i>
                <span>Recrutements en cours : postulez rapidement avant clôture !</span>
              </div>
            )}
          </div>
        )}

        {/* Grille des Offres / Formations */}
        {loading ? (
          <div className="py-20 text-center">
            <i className="fa-solid fa-circle-notch fa-spin text-4xl text-emerald-600 mb-3"></i>
            <p className="text-sm font-bold text-gray-500">Chargement des opportunités...</p>
          </div>
        ) : feedOffers.length === 0 ? (
          <div className="bg-white dark:bg-gray-900 rounded-3xl border border-gray-200 dark:border-gray-800 p-12 text-center max-w-lg mx-auto shadow-sm">
            <div className="w-16 h-16 bg-gray-100 dark:bg-gray-800 text-gray-400 rounded-2xl flex items-center justify-center mx-auto mb-4 text-2xl">
              <i className={`fa-solid ${activeTab === "expired" ? "fa-hourglass-end" : hero.icon}`}></i>
            </div>
            <h3 className="text-lg font-extrabold text-gray-900 dark:text-white mb-1">
              {activeTab === "expired"
                ? "Aucune session archivée pour le moment"
                : listingType
                ? `Aucune offre "${LISTING_TYPE_LABELS[listingType] || hero.title}" disponible`
                : "Aucune opportunité disponible actuellement"}
            </h3>
            <p className="text-xs text-gray-500 dark:text-gray-400 mb-6">
              {activeTab === "expired"
                ? "Toutes les sessions publiées sont actuellement actives !"
                : "Essayez de modifier vos termes de recherche ou réinitialisez les filtres."}
            </p>
            {activeTab === "expired" ? (
              <button
                onClick={() => setActiveTab("available")}
                className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs rounded-xl transition cursor-pointer flex items-center justify-center gap-2 mx-auto"
              >
                <i className="fa-solid fa-bolt"></i>
                <span>Voir les opportunités disponibles</span>
              </button>
            ) : (
              <button
                onClick={handleResetSearch}
                className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs rounded-xl transition cursor-pointer"
              >
                Afficher toutes les opportunités
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {feedOffers.map((offer, idx) => {
              const isFormation = offer.listing_type === "formation" || listingType === "formation";
              const isExpired = isOfferExpired(offer);
              const offerImg = adresseImage(getOfferImage(offer, idx));
              const offerDetailHref = offer.external_link && isFormation
                ? offer.external_link
                : `/offres/${offer.id}`;

              // 1. CARTE DE FORMATION E-LEARNING (Style E-Learning / Udemy Haute Conversion)
              if (isFormation) {
                return (
                  <div
                    key={`${offer.id}-${idx}`}
                    className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-200 dark:border-gray-800 shadow-xs hover:shadow-xl hover:border-purple-300 dark:hover:border-purple-600 transition-all duration-300 overflow-hidden flex flex-col p-4 sm:p-5 group"
                  >
                    {/* Vignette Formation avec ratio 16:9 & Badges */}
                    <div className="relative mb-3.5 rounded-xl overflow-hidden bg-gray-950 aspect-video flex items-center justify-center group/img shadow-xs">
                      <img
                        src={offerImg}
                        alt={offer.title}
                        className="w-full h-full object-cover group-hover/img:scale-105 transition-transform duration-300"
                        loading="lazy"
                      />
                      {/* Badge Langue & Format */}
                      <div className="absolute top-2.5 right-2.5 z-10 flex items-center gap-1 bg-black/70 backdrop-blur-xs text-white text-[10px] font-black uppercase tracking-wider px-2 py-1 rounded-lg">
                        <span className="text-xs">🇫🇷</span>
                        <span>Français</span>
                      </div>

                      <div className="absolute top-2.5 left-2.5 z-10">
                        <span className="bg-[#10E688] text-gray-950 text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md shadow-xs">
                          Certifiante
                        </span>
                      </div>

                      {/* Bouton Agrandir l'affiche */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setViewImageModal({ isOpen: true, url: offerImg });
                        }}
                        className="absolute bottom-2.5 right-2.5 opacity-0 group-hover/img:opacity-100 transition-opacity bg-black/75 hover:bg-black text-white text-[11px] font-bold px-2.5 py-1 rounded-lg flex items-center gap-1 shadow-md cursor-pointer"
                      >
                        <i className="fa-solid fa-expand text-[10px]"></i>
                        <span>Agrandir</span>
                      </button>
                    </div>

                    {/* Titre du Cours / Formation */}
                    <Link
                      href={offerDetailHref}
                      className="text-sm sm:text-base font-extrabold text-gray-900 dark:text-white leading-snug hover:text-purple-600 dark:hover:text-purple-400 transition-colors block line-clamp-2 min-h-[44px]"
                      title={offer.title}
                    >
                      {offer.title}
                    </Link>

                    {/* Auteur / Organisme Formateur */}
                    <p className="text-xs text-gray-500 dark:text-gray-400 font-medium truncate mt-1">
                      {offer.instructor || offer.company || "Facilité Academy · Experts Recrutement ATS"}
                    </p>

                    {/* Badges & Notes (Meilleure vente, ⭐ 4,9, 321 avis) */}
                    <div className="flex items-center gap-2 mt-2.5 flex-wrap">
                      <span className="bg-[#d1f2e8] text-[#005c45] dark:bg-teal-950 dark:text-teal-300 font-black text-[10px] uppercase px-2 py-0.5 rounded-md tracking-wider">
                        {offer.badge_label || "Meilleure vente"}
                      </span>
                      <div className="flex items-center gap-1 text-xs font-black text-amber-500 bg-amber-50 dark:bg-amber-950/60 px-2 py-0.5 rounded-md border border-amber-200/60 dark:border-amber-900/40">
                        <i className="fa-solid fa-star text-[10px]"></i>
                        <span>{offer.rating ? String(offer.rating).replace(".", ",") : "4,9"}</span>
                      </div>
                      <span className="text-[11px] text-gray-500 dark:text-gray-400 font-semibold">
                        ({offer.reviews_count || 321} avis)
                      </span>
                    </div>

                    {/* Ligne Tarif & Boutons d'Action (Partager + Commencer) */}
                    <div className="mt-auto pt-4 border-t border-gray-100 dark:border-gray-800 flex items-center justify-between gap-3">
                      <div className="flex flex-col">
                        <span className="text-base sm:text-lg font-black text-gray-900 dark:text-white leading-tight">
                          {offer.price || "15 000 FCFA"}
                        </span>
                        <span className="text-xs text-gray-400 font-medium line-through">
                          {offer.original_price || "25 000 FCFA"}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        {/* Bouton Partager (Ouverture du menu de partage universel) */}
                        <SocialShareButtons
                          offer={{
                            ...offer,
                            id: offer.id,
                            title: offer.title,
                            company: offer.company || "Facilité Academy",
                            location: offer.location || "En ligne / Dakar, Sénégal",
                            external_link: offer.external_link,
                            externalLink: offer.external_link,
                          }}
                          variant="share-only"
                          isExpired={false}
                          onToast={triggerToast}
                        />

                        {/* Bouton Commencer */}
                        <Link
                          href={offerDetailHref}
                          className="px-4 sm:px-5 py-2 sm:py-2.5 bg-white dark:bg-gray-900 hover:bg-purple-50 dark:hover:bg-purple-950/40 text-purple-700 dark:text-purple-300 hover:text-purple-800 dark:hover:text-white border-2 border-purple-600 dark:border-purple-500 font-black text-xs sm:text-sm rounded-xl shadow-xs transition-all active:scale-98 cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap"
                        >
                          <span>Commencer</span>
                          <i className="fa-solid fa-arrow-right text-[11px]"></i>
                        </Link>
                      </div>
                    </div>
                  </div>
                );
              }

              // 2. CARTE STANDARD D'OFFRE D'EMPLOI / RECRUTEMENT
              const verdictNiveau = comparerNiveaux(niveauxEtudes, candidateEducationCode, offer.min_education_level_code);
              const eligible = verdictNiveau.statut !== "insuffisant";
              const initials = offer.company ? offer.company.substring(0, 2).toUpperCase() : "CO";
              const logoColor = COMPANY_COLORS[idx % COMPANY_COLORS.length];
              const dateFormatted = offer.created_at
                ? new Date(offer.created_at).toLocaleDateString("fr-FR")
                : "Récent";

              const isActivelySponsored = isOfferActivelySponsored(offer);

              return (
                <div
                  key={`${offer.id}-${idx}`}
                  className={`bg-white dark:bg-gray-900 rounded-2xl border shadow-xs hover:shadow-xl transition-all duration-300 overflow-hidden flex flex-col p-5 group ${
                    isExpired
                      ? "border-rose-200/80 dark:border-rose-950/60 bg-gray-50/40 dark:bg-gray-900/60 hover:border-rose-400"
                      : "border-gray-200 dark:border-gray-800 hover:border-emerald-300"
                  }`}
                >
                  {/* En-tête : avatar + nom de l'entreprise + horodatage / badge expiré ou sponsorisé */}
                  <div className="flex items-center gap-3 mb-2">
                    <div className={`w-10 h-10 rounded-full ${logoColor} flex items-center justify-center text-white font-extrabold text-xs shadow-xs flex-shrink-0`}>
                      {initials}
                    </div>
                    <div className="flex-grow min-w-0">
                      <p className="text-sm font-extrabold text-gray-900 dark:text-white truncate">
                        {offer.company || "Recruteur Confidentiel"}
                      </p>
                      <div className="text-[11px] text-gray-500 font-medium flex items-center gap-1 flex-wrap">
                        <span>{dateFormatted}</span>
                        {isExpired ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1 font-extrabold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/60 px-2 py-0.5 rounded-md text-[10px] border border-rose-200/70 dark:border-rose-900/40">
                              <i className="fa-solid fa-clock-rotate-left text-[9px]"></i>
                              Expirée
                            </span>
                          </>
                        ) : isActivelySponsored ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-bold text-amber-600">
                              <i className="fa-solid fa-star text-[9px] mr-0.5"></i>Sponsorisé
                            </span>
                          </>
                        ) : null}
                        <span aria-hidden="true">·</span>
                        <i className="fa-solid fa-earth-africa text-[9px]" title="Offre publique"></i>
                      </div>
                    </div>
                  </div>

                  {/* Légende : titre + description + caractéristiques */}
                  <div className="mb-3">
                    {!semanticResults && candidateMatchScores && offer.id in candidateMatchScores && (
                      <div className="mb-1.5">
                        <BadgeMatchingOffre score={candidateMatchScores[offer.id]} />
                      </div>
                    )}
                    <Link
                      href={offerDetailHref}
                      className="text-sm font-extrabold text-gray-900 dark:text-white leading-snug hover:text-emerald-700 dark:hover:text-[#10E688] transition-colors block line-clamp-1 min-h-[20px]"
                      title={offer.title}
                    >
                      {offer.title}
                    </Link>
                    <p className="text-xs text-gray-600 dark:text-gray-300 line-clamp-2 mt-1 leading-relaxed min-h-[34px]">
                      {offer.description}
                    </p>
                    {offer.education_levels?.length > 0 && (
                      <p className="text-[11px] text-gray-600 dark:text-gray-300 font-bold mt-1 line-clamp-2 break-words">🎓 {texteNiveaux(offer)}</p>
                    )}
                    <p className="text-[11px] text-gray-500 font-medium mt-1.5 flex items-center gap-1.5 flex-wrap min-h-[18px]">
                      <span>{offer.location || "Sénégal"}</span>
                      <span aria-hidden="true">·</span>
                      <span>{libelleContrat(offer.contract_type)}</span>
                      {offer.deadline && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className={isExpired ? "text-rose-600 dark:text-rose-400 font-bold" : ""}>
                            {isExpired ? "Clôturée le " : "Jusqu'au "}
                            {new Date(offer.deadline).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}
                          </span>
                        </>
                      )}
                      {verdictNiveau.exige && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Niveau {verdictNiveau.exige.libelle}</span>
                        </>
                      )}
                      {offer.listing_type && offer.listing_type !== "offre_emploi" && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-bold text-purple-700 dark:text-purple-400">{LISTING_TYPE_LABELS[offer.listing_type] || offer.listing_type}</span>
                        </>
                      )}
                      {semanticResults && offer.id in semanticResults && (
                        <span className="text-amber-700 dark:text-amber-400 font-bold">
                          ⚡ {Math.round(semanticResults[offer.id] * 100)}% pertinence
                        </span>
                      )}
                    </p>
                  </div>

                  {/* Visuel de l'offre (Support Multi-Photos avec Grille & Visionneuse Plein Écran) */}
                  {(offer.image_url || offer.image) && (
                    <div className="relative mb-3">
                      {isExpired && (
                        <div className="absolute top-2.5 left-2.5 z-20 bg-rose-600/90 backdrop-blur-xs text-white text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-lg shadow-md flex items-center gap-1.5 pointer-events-none">
                          <i className="fa-solid fa-hourglass-end text-[9px]"></i>
                          <span>Délai dépassé</span>
                        </div>
                      )}
                      <OfferMediaGallery
                        media={offer.photos || offer.images || offer.image_url || offer.image}
                        title={offer.title}
                        offer={offer}
                        loadingCouverture={idx === 0 ? "eager" : "lazy"}
                      />
                    </div>
                  )}

                  {/* Barre d'Actions Réseau Social & Postuler */}
                  <div className="mt-auto">
                    <SocialShareButtons
                      offer={{
                        ...offer,
                        id: offer.id,
                        title: offer.title,
                        company: offer.company || "Recruteur Confidentiel",
                        location: offer.location || "Sénégal",
                        contact_email: offer.contact_email || offer.recruiterEmail,
                        recruiterEmail: offer.contact_email || offer.recruiterEmail,
                        contact_phone: offer.contact_phone || offer.phone,
                        contact_whatsapp: offer.contact_whatsapp || offer.whatsapp,
                        whatsapp: offer.contact_whatsapp || offer.whatsapp,
                        external_link: offer.external_link,
                        externalLink: offer.external_link,
                      }}
                      variant="feed"
                      isExpired={isExpired}
                      onApply={() => {
                        if (isExpired) return;
                        if (userSession && !eligible && !offer.is_spontaneous) {
                          triggerToast(`Niveau requis : ${verdictNiveau.exige.libelle}. Votre profil indique ${verdictNiveau.candidat.libelle}.`);
                          return;
                        }
                        setApplyingOffer(offer);
                      }}
                      externalLink={offer.external_link}
                      externalButtonLabel={offer.external_button_label}
                      onToast={triggerToast}
                    />

                    {/* Lien secondaire vers les détails */}
                    <div className="pt-2 text-center">
                      <Link
                        href={offerDetailHref}
                        className="text-[11px] font-bold text-gray-500 hover:text-emerald-700 dark:hover:text-[#10E688] transition inline-flex items-center gap-1"
                      >
                        <span>Voir la fiche détaillée</span>
                        <i className="fa-solid fa-arrow-right text-[9px]"></i>
                      </Link>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Pagination : le catalogue ne charge plus les 56 offres complètes
            (529,3 Ko) à chaque visite, mais 12 à la fois (44,5 Ko pour la
            première page). Le bouton disparaît dès qu'une recherche ou un
            filtre est actif : dans ce cas tout est déjà chargé, sans quoi on
            ne chercherait que dans la page affichée. */}
        {!loading && !toutCharge && !searchQuery.trim() && !locationFilter.trim() && (
          <div className="flex flex-col items-center gap-2 py-8">
            <button
              type="button"
              onClick={chargerPageSuivante}
              disabled={chargementSuite}
              className="px-6 py-3 bg-white hover:bg-gray-50 border border-gray-300 text-gray-800 font-black text-sm rounded-2xl shadow-xs transition disabled:opacity-50 cursor-pointer flex items-center gap-2"
            >
              <i className={`fa-solid ${chargementSuite ? "fa-spinner fa-spin" : "fa-arrow-down"}`}></i>
              <span>{chargementSuite ? "Chargement..." : "Voir plus d'offres"}</span>
            </button>
            {typeof totalOffres === "number" && (
              <span className="text-xs font-bold text-gray-500">
                {offers.length} offre{offers.length > 1 ? "s" : ""} affichée{offers.length > 1 ? "s" : ""} sur {totalOffres}
              </span>
            )}
          </div>
        )}
      </main>

      {/* Modal Agrandissement d'Image / Affiche */}
      {viewImageModal.isOpen && (
        <div
          className="fixed inset-0 z-[800] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in"
          onClick={() => setViewImageModal({ isOpen: false, url: null })}
        >
          <div
            className="relative max-w-4xl max-h-[90vh] bg-white dark:bg-gray-900 rounded-3xl p-2 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setViewImageModal({ isOpen: false, url: null })}
              className="absolute top-4 right-4 z-20 w-9 h-9 rounded-full bg-black/60 hover:bg-black text-white flex items-center justify-center text-sm shadow-md transition cursor-pointer"
            >
              <i className="fa-solid fa-xmark"></i>
            </button>
            <img
              src={adresseImage(viewImageModal.url)}
              alt="Affiche agrandie"
              className="w-full h-auto max-h-[85vh] object-contain rounded-2xl"
            />
          </div>
        </div>
      )}

      {/* Modal Candidature */}
      <ApplyModal
        isOpen={!!applyingOffer}
        onClose={() => setApplyingOffer(null)}
        job={stableApplyingJob}
        selectedLang="FR"
        triggerToast={triggerToast}
      />

      <footer className="bg-white border-t border-gray-200 py-4 text-center text-xs font-medium text-gray-500">
        © 2026 Facilité. Toutes les offres d'emploi.
      </footer>
    </div>
  );
}

export default function OffresPage({ listingType } = {}) {
  return (
    <Suspense fallback={
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="text-center">
          <i className="fa-solid fa-circle-notch fa-spin text-4xl text-emerald-600 mb-3"></i>
          <p className="text-sm font-bold text-gray-500">Chargement des offres...</p>
        </div>
      </div>
    }>
      <OffresContent listingType={listingType} />
    </Suspense>
  );
}
