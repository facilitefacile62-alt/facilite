"use client";

import { useHydrated } from "@/lib/useHydrated";
import { audioAutorise } from "@/lib/listingTypes";
import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { resolveOfferAction, extractOfferContactMethods, candidaturesFermeesDansFacilite } from "@/lib/offerContact";
import { isOfferExpired } from "@/lib/offerExpiration";
import { nettoyerPourAffichage } from "@/lib/nettoyerTexteOffre";
import { libelleContrat } from "@/lib/contratOffre";
import LecteurAudioOffre from "@/components/LecteurAudioOffre";

function effectiveLinkForHelp(offer, externalLink) {
  const l = externalLink || offer?.external_link || offer?.externalLink || "";
  return typeof l === "string" && /^https?:\/\//.test(l) ? l : "";
}

/**
 * Barre d'Engagement & Partage Réseau Social (Design 3 Actions Ultra-Propre)
 * 1. ❓ Aide (page vidéo « comment postuler », remplace l'ancien « J'aime »)
 * 2. ↪️ Partager (Bouton avec menu déroulant de tous les réseaux sociaux)
 * 3. ✈️ Envoyer / Postuler (WhatsApp / Lien Officiel / Interne) ou Offre expirée (désactivé)
 */
export default function SocialShareButtons({
  offer,
  variant = "compact", // "compact" | "banner" | "feed"
  className = "",
  onApply,
  externalLink,
  externalButtonLabel,
  onToast,
  isExpired,
}) {
  const pret = useHydrated();
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const dropdownRef = useRef(null);

  const offerExpired = typeof isExpired === "boolean" ? isExpired : isOfferExpired(offer);
  // Offre en attente de modération (ou refusée) : visible de son auteur, mais postuler est refusé côté serveur
  // (/api/postuler répond 404 tant qu'elle n'est pas approuvée). Le bouton le dit au lieu de laisser échouer la candidature.
  const offerEnAttente = !!offer?.status && offer.status !== "approved";

  const offerId = offer?.id || "";
  const title = nettoyerPourAffichage(offer?.title || offer?.titleFR) || "Offre d'emploi";
  const company = offer?.company || "Facilite";
  const location = offer?.location || "Sénégal";
  const contract = libelleContrat(offer?.contract || offer?.contract_type);

  const strOfferId = offerId ? String(offerId) : "";
  const hash = strOfferId ? strOfferId.split("").reduce((acc, char) => acc + char.charCodeAt(0), 0) : 42;
  const initialShares = (hash * 3) % 80 + 5;

  const [sharesCount, setSharesCount] = useState(initialShares);

  const [applicantsCount, setApplicantsCount] = useState(
    offer?.applications_count ?? offer?.candidatures_count ?? offer?.applicants_count ?? 0
  );

  useEffect(() => {
    if (
      offer?.applications_count !== undefined ||
      offer?.candidatures_count !== undefined ||
      offer?.applicants_count !== undefined
    ) {
      setApplicantsCount(Number(offer.applications_count ?? offer.candidatures_count ?? offer.applicants_count) || 0);
      return;
    }
    const currentId = offer?.id;
    if (!currentId) {
      setApplicantsCount(0);
      return;
    }

    let annule = false;
    (async () => {
      try {
        const { data, error } = await supabase.rpc("compter_candidatures_par_offre", {
          p_offres: [String(currentId)],
        });
        if (annule) return;
        if (!error && Array.isArray(data) && data.length > 0 && data[0]?.nombre !== undefined) {
          setApplicantsCount(Number(data[0].nombre) || 0);
          return;
        }
      } catch (err) {
        console.warn("Erreur comptage candidatures :", err);
      }
      if (!annule) {
        setApplicantsCount(0);
      }
    })();

    return () => {
      annule = true;
    };
  }, [offer?.id, offer?.applications_count, offer?.candidatures_count, offer?.applicants_count]);

  const displayApplicantsCount = typeof applicantsCount === "number" ? applicantsCount : 0;

  const getBaseUrl = () => {
    if (typeof window !== "undefined" && window.location.origin) {
      return window.location.origin;
    }
    return (process.env.NEXT_PUBLIC_APP_URL && process.env.NEXT_PUBLIC_APP_URL.startsWith('http'))
      ? process.env.NEXT_PUBLIC_APP_URL
      : "https://ffacilite.com";
  };

  const shareUrl = offerId ? `${getBaseUrl()}/offres/${offerId}` : getBaseUrl();
  // Page d'aide vidéo : le titre de l'offre est repris, et le lien officiel (s'il y en
  // a un) sert au bouton « continuer » de la page.
  const aideLien = effectiveLinkForHelp(offer, externalLink);
  const aideHref = `/aide-candidature?titre=${encodeURIComponent(title)}${aideLien ? `&lien=${encodeURIComponent(aideLien)}` : ""}`;
  const shareText = `🚀 Recrutement : ${title} chez ${company} (${contract} - ${location}) sur Facilité.\nDécouvrez l'offre et postulez ici :`;

  // Extraction complète de tous les moyens de contact (Email + WhatsApp + Site)
  const contactMethods = extractOfferContactMethods({
    ...offer,
    external_link: externalLink || offer?.external_link || offer?.externalLink,
    contact_email: offer?.contact_email || offer?.recruiter_email || offer?.recruiterEmail,
    whatsapp: offer?.whatsapp || offer?.contact_whatsapp,
  });

  // Résolution intelligente et automatique de l'action de candidature principale
  const offerAction = resolveOfferAction(
    {
      ...offer,
      external_link: externalLink || offer?.external_link || offer?.externalLink,
      contact_email: offer?.contact_email || offer?.recruiter_email || offer?.recruiterEmail,
    },
    { customLabel: externalButtonLabel }
  );

  const effectiveLink = offerAction.url;
  const isWhatsAppAction = offerAction.isWhatsApp;
  const buttonLabel = externalButtonLabel || offerAction.label;
  const buttonIconClass = offerAction.iconClass;
  const buttonColorClass = offerAction.buttonColorClass;

  // Fermer les menus lors d'un clic extérieur
  useEffect(() => {
    function handleClickOutside(event) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setDropdownOpen(false);
              }
    }
    if (dropdownOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [dropdownOpen]);

  const handleCopyLink = (platformName = "") => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(`${shareText} ${shareUrl}`);
      setCopied(true);
      const msg = platformName
        ? `Lien copié pour partager sur ${platformName} !`
        : "Lien de l'offre copié dans le presse-papier !";
      if (onToast) onToast(msg);
      setTimeout(() => {
        setCopied(false);
        setDropdownOpen(false);
      }, 1500);
    }
  };

  const handleNativeShare = async () => {
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({
          title: `${title} - ${company}`,
          text: shareText,
          url: shareUrl,
        });
        setDropdownOpen(false);
        setSharesCount((prev) => prev + 1);
        if (onToast) onToast("Offre partagée avec succès !");
      } catch {
        // Annulation ou non-support
      }
    } else {
      handleCopyLink();
    }
  };

  const [isSaved, setIsSaved] = useState(false);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("facilite_saved_jobs") || "[]");
      if (Array.isArray(saved) && offerId) {
        setIsSaved(saved.includes(offerId) || saved.includes(Number(offerId)));
      }
    } catch {}
  }, [offerId]);

  const handleToggleSave = () => {
    if (!offerId) return;
    try {
      const saved = JSON.parse(localStorage.getItem("facilite_saved_jobs") || "[]");
      const numId = Number(offerId);
      const isAlready = saved.includes(offerId) || saved.includes(numId);
      const next = isAlready
        ? saved.filter((id) => id !== offerId && id !== numId)
        : [...saved, offerId];
      localStorage.setItem("facilite_saved_jobs", JSON.stringify(next));
      setIsSaved(!isAlready);
      if (onToast) onToast(!isAlready ? "Offre enregistrée dans vos favoris !" : "Offre retirée des favoris");
    } catch {}
  };

  const viewsRaw = (hash * 43) % 4600 + 350;
  const viewsFormatted = viewsRaw >= 1000 ? `${(viewsRaw / 1000).toFixed(1)}k` : `${viewsRaw}`;

  const shareLinks = {
    whatsapp: `https://api.whatsapp.com/send?text=${encodeURIComponent(shareText + " " + shareUrl)}`,
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`,
    linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareUrl)}`,
    twitter: `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(shareUrl)}`,
    telegram: `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(shareText)}`,
  };

  // 0. Rendu Bouton de Partage Seul (Icône carrée stylisée pour intégration à côté d'un bouton d'action)
  if (variant === "share-only" || variant === "icon") {
    return (
      <div className={`relative inline-flex items-center ${className}`} ref={dropdownRef}>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setDropdownOpen(true);
          }}
          className="w-10 h-10 flex-shrink-0 flex items-center justify-center rounded-xl bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-800 dark:text-[#10E688] transition-all border border-emerald-200/90 dark:border-emerald-800 shadow-2xs cursor-pointer active:scale-95"
          title="Partager"
        >
          <i className="fa-solid fa-arrow-up-from-bracket text-sm"></i>
        </button>

        {/* Modal de Partage Social Universel */}
        {dropdownOpen && (
          <>
            <div
              className="fixed inset-0 z-[940] bg-black/50 backdrop-blur-2xs transition-opacity animate-in fade-in"
              onClick={(e) => {
                e.stopPropagation();
                setDropdownOpen(false);
              }}
            />
            <div
              onClick={(e) => e.stopPropagation()}
              className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[calc(100vw-24px)] sm:w-96 max-w-sm bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-3xl shadow-2xl p-5 z-[950] animate-in fade-in zoom-in-95 duration-150"
            >
              <div className="flex items-center justify-between pb-3 mb-3 border-b border-gray-100 dark:border-gray-800">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-full bg-emerald-50 dark:bg-emerald-950 text-emerald-600 flex items-center justify-center text-sm shadow-2xs">
                    <i className="fa-solid fa-share-nodes"></i>
                  </div>
                  <div>
                    <h3 className="text-sm font-extrabold text-gray-900 dark:text-white">Partager</h3>
                    <p className="text-[10px] text-gray-500 font-medium">Faites rayonner cette opportunité</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDropdownOpen(false)}
                  className="w-7 h-7 rounded-full bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 text-gray-500 hover:text-gray-700 flex items-center justify-center text-xs transition cursor-pointer"
                >
                  <i className="fa-solid fa-xmark"></i>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <a
                  href={shareLinks.whatsapp}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setDropdownOpen(false)}
                  className="flex items-center gap-2 p-2.5 rounded-xl bg-emerald-50/70 hover:bg-[#25D366] text-gray-900 hover:text-white transition group text-left border border-emerald-100 dark:border-gray-700 cursor-pointer"
                >
                  <div className="w-8 h-8 rounded-lg bg-[#25D366] text-white flex items-center justify-center text-sm shadow-xs group-hover:bg-white group-hover:text-[#25D366] transition-colors flex-shrink-0">
                    <i className="fa-brands fa-whatsapp font-bold"></i>
                  </div>
                  <span className="text-xs font-bold truncate">WhatsApp</span>
                </a>

                <a
                  href={shareLinks.linkedin}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setDropdownOpen(false)}
                  className="flex items-center gap-2 p-2.5 rounded-xl bg-blue-50/70 hover:bg-[#0A66C2] text-gray-900 hover:text-white transition group text-left border border-blue-100 dark:border-gray-700 cursor-pointer"
                >
                  <div className="w-8 h-8 rounded-lg bg-[#0A66C2] text-white flex items-center justify-center text-sm shadow-xs group-hover:bg-white group-hover:text-[#0A66C2] transition-colors flex-shrink-0">
                    <i className="fa-brands fa-linkedin-in font-bold"></i>
                  </div>
                  <span className="text-xs font-bold truncate">LinkedIn</span>
                </a>

                <a
                  href={shareLinks.facebook}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setDropdownOpen(false)}
                  className="flex items-center gap-2 p-2.5 rounded-xl bg-blue-50/70 hover:bg-[#1877F2] text-gray-900 hover:text-white transition group text-left border border-blue-100 dark:border-gray-700 cursor-pointer"
                >
                  <div className="w-8 h-8 rounded-lg bg-[#1877F2] text-white flex items-center justify-center text-sm shadow-xs group-hover:bg-white group-hover:text-[#1877F2] transition-colors flex-shrink-0">
                    <i className="fa-brands fa-facebook-f font-bold"></i>
                  </div>
                  <span className="text-xs font-bold truncate">Facebook</span>
                </a>

                <button
                  type="button"
                  onClick={() => {
                    if (typeof navigator !== "undefined" && navigator.share) {
                      handleNativeShare();
                    } else {
                      handleCopyLink("TikTok");
                    }
                  }}
                  className="flex items-center gap-2 p-2.5 rounded-xl bg-gray-100 hover:bg-black text-gray-900 hover:text-white transition group text-left border border-gray-200 dark:border-gray-700 cursor-pointer"
                >
                  <div className="w-8 h-8 rounded-lg bg-black text-white flex items-center justify-center text-sm shadow-xs group-hover:bg-white group-hover:text-black transition-colors flex-shrink-0">
                    <i className="fa-brands fa-tiktok font-bold"></i>
                  </div>
                  <span className="text-xs font-bold truncate">TikTok</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (typeof navigator !== "undefined" && navigator.share) {
                      handleNativeShare();
                    } else {
                      handleCopyLink("Instagram");
                    }
                  }}
                  className="flex items-center gap-2 p-2.5 rounded-xl bg-pink-50 hover:bg-gradient-to-tr hover:from-amber-500 hover:via-pink-500 hover:to-purple-600 text-gray-900 hover:text-white transition group text-left border border-pink-100 dark:border-gray-700 cursor-pointer"
                >
                  <div className="w-8 h-8 rounded-lg bg-pink-500 text-white flex items-center justify-center text-sm shadow-xs group-hover:bg-white group-hover:text-pink-600 transition-colors flex-shrink-0">
                    <i className="fa-brands fa-instagram font-bold"></i>
                  </div>
                  <span className="text-xs font-bold truncate">Instagram</span>
                </button>

                <a
                  href={shareLinks.twitter}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setDropdownOpen(false)}
                  className="flex items-center gap-2 p-2.5 rounded-xl bg-gray-100 hover:bg-black text-gray-900 hover:text-white transition group text-left border border-gray-200 dark:border-gray-700 cursor-pointer"
                >
                  <div className="w-8 h-8 rounded-lg bg-black text-white flex items-center justify-center text-sm shadow-xs group-hover:bg-white group-hover:text-black transition-colors flex-shrink-0">
                    <i className="fa-brands fa-x-twitter font-bold"></i>
                  </div>
                  <span className="text-xs font-bold truncate">X (Twitter)</span>
                </a>

                <a
                  href={shareLinks.telegram}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setDropdownOpen(false)}
                  className="flex items-center gap-2 p-2.5 rounded-xl bg-sky-50 hover:bg-[#24A1DE] text-gray-900 hover:text-white transition group text-left border border-sky-100 dark:border-gray-700 cursor-pointer"
                >
                  <div className="w-8 h-8 rounded-lg bg-[#24A1DE] text-white flex items-center justify-center text-sm shadow-xs group-hover:bg-white group-hover:text-[#24A1DE] transition-colors flex-shrink-0">
                    <i className="fa-brands fa-telegram font-bold"></i>
                  </div>
                  <span className="text-xs font-bold truncate">Telegram</span>
                </a>

                <button
                  type="button"
                  onClick={() => handleCopyLink()}
                  className="flex items-center gap-2 p-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-600 text-emerald-900 hover:text-white transition group text-left border border-emerald-200 dark:border-emerald-700 cursor-pointer"
                >
                  <div className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center text-sm shadow-xs group-hover:bg-white group-hover:text-emerald-600 transition-colors flex-shrink-0">
                    <i className={`fa-solid ${copied ? "fa-check" : "fa-link"} font-bold`}></i>
                  </div>
                  <span className="text-xs font-bold truncate">{copied ? "Copié !" : "Copier"}</span>
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    );
  }

  // 1. Rendu Fil d'Actualité / Feed (Style Exact Facebook : [ 👍 J'aime ] [ 📤 Partager ] [ ↗ Postuler sur le site officiel ] [ 🔖 Bookmark ])
  if (variant === "feed") {
    return (
      <div className={`relative w-full ${className}`} ref={dropdownRef}>
        {/* Nombre de personnes qui ont postulé (masqué pour un recruteur en formule Gratuit : aucune candidature n'arrive dans Facilité) */}
        {!candidaturesFermeesDansFacilite(offer) && (
        <div className="flex items-center text-[11px] sm:text-xs text-gray-500 dark:text-gray-400 font-medium px-1 pb-2 pt-0.5 border-b border-gray-100 dark:border-gray-800 mb-2">
          <span className="inline-flex items-center gap-1.5">
            <i className="fa-solid fa-user-group text-blue-600 dark:text-blue-400 text-xs"></i>
            <span>
              <strong className="text-gray-900 dark:text-white font-bold tabular-nums">
                {displayApplicantsCount}
              </strong>{" "}
              {displayApplicantsCount > 1 ? "personnes ont postulé" : "personne a postulé"}
            </span>
          </span>
        </div>
        )}

        {/* Ligne d'actions 3 boutons alignés au même endroit : [ 👍 J'aime ] [ 📤 Partager ] [ ↗ Postuler sur le site officiel ] [ 🔖 Bookmark ] */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          {/* Bouton 1 : Aide — ouvre la page « vidéo d'explication pour postuler » (remplace « J'aime ») */}
          <Link
            href={aideHref}
            onClick={(e) => e.stopPropagation()}
            className="flex items-center justify-center gap-1 sm:gap-1.5 py-2.5 px-3 sm:px-4 rounded-xl text-xs font-black transition-all cursor-pointer border select-none text-gray-700 dark:text-gray-200 bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 border-gray-200 dark:border-gray-700 active:scale-95"
            title="Aide : comment postuler (vidéo)"
            aria-label="Aide : comment postuler"
          >
            <i className="fa-regular fa-circle-question text-sm"></i>
            <span className="hidden xs:inline">Aide</span>
          </Link>

          {/* Audio de l'offre (facultatif) : le bouton n'existe que si l'offre en a un. */}
          <LecteurAudioOffre url={audioAutorise(offer?.listing_type) ? offer?.audio_url || offer?.audioUrl || null : null} />

          {/* Bouton 2 : Partager */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setDropdownOpen(true);
            }}
            className="flex items-center justify-center gap-1 sm:gap-1.5 py-2.5 px-3 sm:px-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-800 dark:text-[#10E688] font-black text-xs transition-all border border-emerald-200 dark:border-emerald-800 shadow-2xs cursor-pointer active:scale-95"
            title="Partager cette annonce sur tous les réseaux"
          >
            <i className="fa-solid fa-arrow-up-from-bracket text-xs"></i>
            <span className="hidden xs:inline">Partager</span>
          </button>

          {/* Bouton 3 : Action de Candidature Principale & Fidèle */}
          {offerEnAttente ? (
            <button
              type="button"
              disabled
              className="flex-1 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 font-extrabold text-xs sm:text-sm py-2.5 px-3 sm:px-4 rounded-xl cursor-not-allowed flex items-center justify-center gap-1.5 border border-amber-200 dark:border-amber-900/60"
              title="Cette offre sera ouverte aux candidatures après validation"
            >
              <i className="fa-solid fa-hourglass-half text-xs"></i>
              <span className="truncate">En cours de validation</span>
            </button>
          ) : offerExpired ? (
            <button
              type="button"
              disabled
              className="flex-1 bg-gray-100 dark:bg-gray-800/80 text-gray-400 dark:text-gray-500 font-extrabold text-xs sm:text-sm py-2.5 px-3 sm:px-4 rounded-xl cursor-not-allowed text-center shadow-none flex items-center justify-center gap-2 border border-gray-200 dark:border-gray-700 select-none opacity-85"
              title="Le délai de candidature pour cette offre est dépassé"
            >
              <i className="fa-solid fa-clock-rotate-left text-xs text-rose-400"></i>
              <span className="truncate">Offre expirée</span>
            </button>
          ) : contactMethods.hasBoth ? (
            <div className="flex-1 flex items-center gap-1.5 min-w-0">
              <button
              disabled={!pret}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (onApply) {
                    onApply(offer);
                  } else if (contactMethods.emailUrl) {
                    window.location.href = contactMethods.emailUrl;
                  }
                }}
                className="flex-1 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 disabled:cursor-wait active:scale-98 text-white font-black text-xs sm:text-sm py-2.5 px-2 sm:px-3 rounded-xl transition cursor-pointer text-center shadow-xs flex items-center justify-center gap-1.5 min-w-0"
                title="Postuler directement via Facilité"
              >
                <i className={`fa-solid ${pret ? "fa-paper-plane" : "fa-spinner fa-spin"} text-xs`}></i>
                <span className="truncate">{pret ? "Postuler via Facilité" : "Chargement…"}</span>
              </button>
              <a
                href={contactMethods.waUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="flex-1 bg-[#25D366] hover:bg-[#20bd5a] active:scale-98 text-white font-black text-xs sm:text-sm py-2.5 px-2 sm:px-3 rounded-xl transition cursor-pointer text-center shadow-xs flex items-center justify-center gap-1.5 min-w-0"
                title="Postuler sur WhatsApp"
              >
                <i className="fa-brands fa-whatsapp text-sm sm:text-base"></i>
                <span className="truncate">Sur WhatsApp</span>
              </a>
            </div>
          ) : effectiveLink ? (
            /* Offre avec lien officiel / portail de recrutement externe */
            <a
              href={effectiveLink}
              target={effectiveLink.startsWith("mailto:") ? "_self" : "_blank"}
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className={`flex-1 ${buttonColorClass} active:scale-98 font-black text-xs sm:text-sm py-2.5 px-3 sm:px-4 rounded-xl transition cursor-pointer text-center shadow-xs flex items-center justify-center gap-2`}
              title={buttonLabel}
            >
              <i className={`${buttonIconClass} text-sm sm:text-base`}></i>
              <span className="truncate">{buttonLabel}</span>
            </a>
          ) : (offer?.contact_email || offer?.recruiter_email || offer?.recruiterEmail) ? (
            /* Offre avec E-mail : L'action exclusive est 'Postuler via Facilité' */
            <button
              disabled={!pret}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (onApply) onApply(offer);
              }}
              className="flex-1 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 disabled:cursor-wait active:scale-98 text-white font-black text-xs sm:text-sm py-2.5 px-3 sm:px-4 rounded-xl transition cursor-pointer text-center shadow-xs flex items-center justify-center gap-2"
              title="Postuler via Facilité"
            >
              <i className={`fa-solid ${pret ? "fa-paper-plane" : "fa-spinner fa-spin"} text-xs`}></i>
              <span className="truncate">{pret ? "Postuler via Facilité" : "Chargement…"}</span>
            </button>
          ) : onApply ? (
            <button
              disabled={!pret}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onApply(offer);
              }}
              className="flex-1 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 disabled:cursor-wait active:scale-98 text-white font-black text-xs sm:text-sm py-2.5 px-3 sm:px-4 rounded-xl transition cursor-pointer text-center shadow-xs flex items-center justify-center gap-2"
            >
              <i className={`fa-solid ${pret ? "fa-paper-plane" : "fa-spinner fa-spin"} text-xs`}></i>
              <span className="truncate">{pret ? "Postuler via Facilité" : "Chargement…"}</span>
            </button>
          ) : (
            <Link
              href={`/offres/${offerId}`}
              onClick={(e) => e.stopPropagation()}
              className="flex-1 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 disabled:cursor-wait active:scale-98 text-white font-black text-xs sm:text-sm py-2.5 px-3 sm:px-4 rounded-xl transition cursor-pointer text-center shadow-xs flex items-center justify-center gap-2"
            >
              <i className="fa-solid fa-arrow-up-right-from-square text-xs"></i>
              <span className="truncate">Voir l'offre</span>
            </Link>
          )}

          {/* Bouton 4 : Enregistrer / Bookmark */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleToggleSave();
            }}
            className={`w-10 h-10 flex-shrink-0 flex items-center justify-center rounded-xl border transition cursor-pointer active:scale-95 shadow-2xs ${
              isSaved
                ? "bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700 text-emerald-600 dark:text-[#10E688]"
                : "bg-white dark:bg-gray-800 hover:bg-gray-50 dark:hover:bg-gray-700 border-gray-200/90 dark:border-gray-700 text-gray-700 dark:text-gray-300"
            }`}
            title={isSaved ? "Offre enregistrée" : "Enregistrer l'offre"}
          >
            <i className={isSaved ? "fa-solid fa-bookmark text-emerald-600 dark:text-[#10E688] text-sm" : "fa-regular fa-bookmark text-gray-700 dark:text-gray-300 text-sm"}></i>
          </button>
        </div>



        {/* Modal de Partage Social Universel */}
        {dropdownOpen && (
          <>
            <div
              className="fixed inset-0 z-[940] bg-black/50 backdrop-blur-2xs transition-opacity animate-in fade-in"
              onClick={(e) => {
                e.stopPropagation();
                setDropdownOpen(false);
              }}
            />
            <div
              onClick={(e) => e.stopPropagation()}
              className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[calc(100vw-24px)] sm:w-96 max-w-sm bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-3xl shadow-2xl p-5 z-[950] animate-in fade-in zoom-in-95 duration-150"
            >
              <div className="flex items-center justify-between pb-3 mb-3 border-b border-gray-100 dark:border-gray-800">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-full bg-emerald-50 dark:bg-emerald-950 text-emerald-600 flex items-center justify-center text-sm shadow-2xs">
                    <i className="fa-solid fa-share-nodes"></i>
                  </div>
                  <div>
                    <h3 className="text-sm font-extrabold text-gray-900 dark:text-white">Partager cette offre</h3>
                    <p className="text-[10px] text-gray-500 font-medium">Faites rayonner cette opportunité</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDropdownOpen(false)}
                  className="w-7 h-7 rounded-full bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 text-gray-500 hover:text-gray-700 flex items-center justify-center text-xs transition cursor-pointer"
                >
                  <i className="fa-solid fa-xmark"></i>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <a
                  href={shareLinks.whatsapp}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setDropdownOpen(false)}
                  className="flex items-center gap-2 p-2.5 rounded-xl bg-emerald-50/70 hover:bg-[#25D366] text-gray-900 hover:text-white transition group text-left border border-emerald-100 dark:border-gray-700 cursor-pointer"
                >
                  <div className="w-8 h-8 rounded-lg bg-[#25D366] text-white flex items-center justify-center text-sm shadow-xs group-hover:bg-white group-hover:text-[#25D366] transition-colors flex-shrink-0">
                    <i className="fa-brands fa-whatsapp font-bold"></i>
                  </div>
                  <span className="text-xs font-bold truncate">WhatsApp</span>
                </a>

                <a
                  href={shareLinks.linkedin}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setDropdownOpen(false)}
                  className="flex items-center gap-2 p-2.5 rounded-xl bg-blue-50/70 hover:bg-[#0A66C2] text-gray-900 hover:text-white transition group text-left border border-blue-100 dark:border-gray-700 cursor-pointer"
                >
                  <div className="w-8 h-8 rounded-lg bg-[#0A66C2] text-white flex items-center justify-center text-sm shadow-xs group-hover:bg-white group-hover:text-[#0A66C2] transition-colors flex-shrink-0">
                    <i className="fa-brands fa-linkedin-in font-bold"></i>
                  </div>
                  <span className="text-xs font-bold truncate">LinkedIn</span>
                </a>

                <a
                  href={shareLinks.facebook}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setDropdownOpen(false)}
                  className="flex items-center gap-2 p-2.5 rounded-xl bg-blue-50/70 hover:bg-[#1877F2] text-gray-900 hover:text-white transition group text-left border border-blue-100 dark:border-gray-700 cursor-pointer"
                >
                  <div className="w-8 h-8 rounded-lg bg-[#1877F2] text-white flex items-center justify-center text-sm shadow-xs group-hover:bg-white group-hover:text-[#1877F2] transition-colors flex-shrink-0">
                    <i className="fa-brands fa-facebook-f font-bold"></i>
                  </div>
                  <span className="text-xs font-bold truncate">Facebook</span>
                </a>

                <button
                  type="button"
                  onClick={() => {
                    if (typeof navigator !== "undefined" && navigator.share) {
                      handleNativeShare();
                    } else {
                      handleCopyLink("TikTok");
                    }
                  }}
                  className="flex items-center gap-2 p-2.5 rounded-xl bg-gray-100 hover:bg-black text-gray-900 hover:text-white transition group text-left border border-gray-200 dark:border-gray-700 cursor-pointer"
                >
                  <div className="w-8 h-8 rounded-lg bg-black text-white flex items-center justify-center text-sm shadow-xs group-hover:bg-white group-hover:text-black transition-colors flex-shrink-0">
                    <i className="fa-brands fa-tiktok font-bold"></i>
                  </div>
                  <span className="text-xs font-bold truncate">TikTok</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (typeof navigator !== "undefined" && navigator.share) {
                      handleNativeShare();
                    } else {
                      handleCopyLink("Instagram");
                    }
                  }}
                  className="flex items-center gap-2 p-2.5 rounded-xl bg-rose-50/70 hover:bg-gradient-to-tr hover:from-[#F58529] hover:via-[#DD2A7B] hover:to-[#8134AF] text-gray-900 hover:text-white transition group text-left border border-rose-100 dark:border-gray-700 cursor-pointer"
                >
                  <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-[#F58529] via-[#DD2A7B] to-[#8134AF] text-white flex items-center justify-center text-sm shadow-xs group-hover:bg-white group-hover:text-[#DD2A7B] transition-colors flex-shrink-0">
                    <i className="fa-brands fa-instagram font-bold"></i>
                  </div>
                  <span className="text-xs font-bold truncate">Instagram</span>
                </button>

                <a
                  href={shareLinks.twitter}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setDropdownOpen(false)}
                  className="flex items-center gap-2 p-2.5 rounded-xl bg-gray-100 hover:bg-gray-900 text-gray-900 hover:text-white transition group text-left border border-gray-200 dark:border-gray-700 cursor-pointer"
                >
                  <div className="w-8 h-8 rounded-lg bg-gray-900 text-white flex items-center justify-center text-sm shadow-xs group-hover:bg-white group-hover:text-gray-900 transition-colors flex-shrink-0">
                    <i className="fa-brands fa-x-twitter font-bold"></i>
                  </div>
                  <span className="text-xs font-bold truncate">X / Twitter</span>
                </a>

                <a
                  href={shareLinks.telegram}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setDropdownOpen(false)}
                  className="flex items-center gap-2 p-2.5 rounded-xl bg-sky-50/70 hover:bg-[#229ED9] text-gray-900 hover:text-white transition group text-left border border-sky-100 dark:border-gray-700 cursor-pointer"
                >
                  <div className="w-8 h-8 rounded-lg bg-[#229ED9] text-white flex items-center justify-center text-sm shadow-xs group-hover:bg-white group-hover:text-[#229ED9] transition-colors flex-shrink-0">
                    <i className="fa-brands fa-telegram font-bold"></i>
                  </div>
                  <span className="text-xs font-bold truncate">Telegram</span>
                </a>

                <button
                  type="button"
                  onClick={() => handleCopyLink()}
                  className="flex items-center gap-2 p-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-600 text-emerald-900 hover:text-white transition group text-left border border-emerald-200 dark:border-emerald-700 cursor-pointer"
                >
                  <div className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center text-sm shadow-xs group-hover:bg-white group-hover:text-emerald-600 transition-colors flex-shrink-0">
                    <i className={`fa-solid ${copied ? "fa-check" : "fa-link"} font-bold`}></i>
                  </div>
                  <span className="text-xs font-bold truncate">{copied ? "Copié !" : "Copier"}</span>
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    );
  }

  // 1. Rendu Compact pour le Flux d'Accueil et Listes (Style 1:1 Facebook Footer)
  if (variant === "compact") {
    return (
      <div className={`relative w-full ${className}`} ref={dropdownRef}>
        {/* Boutons d'Action Principaux Alignés : [ 👍 J'aime ] [ 📤 Partager ] [ ↗ Postuler sur le site officiel ] [ 🔖 Bookmark ] */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          {/* Bouton 1 : Aide — ouvre la page « vidéo d'explication pour postuler » (remplace « J'aime ») */}
          <Link
            href={aideHref}
            onClick={(e) => e.stopPropagation()}
            className="flex items-center justify-center gap-1 sm:gap-1.5 py-2.5 px-3 sm:px-4 rounded-xl text-xs font-black transition-all cursor-pointer border select-none text-gray-700 dark:text-gray-200 bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 border-gray-200 dark:border-gray-700 active:scale-95"
            title="Aide : comment postuler (vidéo)"
            aria-label="Aide : comment postuler"
          >
            <i className="fa-regular fa-circle-question text-sm"></i>
            <span className="hidden xs:inline">Aide</span>
          </Link>

          {/* Audio de l'offre (facultatif) : le bouton n'existe que si l'offre en a un. */}
          <LecteurAudioOffre url={audioAutorise(offer?.listing_type) ? offer?.audio_url || offer?.audioUrl || null : null} />

          {/* Action 2 : Partager */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setDropdownOpen(true);
            }}
            className="flex items-center justify-center gap-1 sm:gap-1.5 py-2.5 px-3 sm:px-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-800 dark:text-[#10E688] font-black text-xs transition-all border border-emerald-200 dark:border-emerald-800 shadow-2xs cursor-pointer active:scale-95"
            title="Partager cette annonce sur tous les réseaux"
          >
            <i className="fa-solid fa-arrow-up-from-bracket text-xs"></i>
            <span className="hidden xs:inline">Partager</span>
          </button>

          {/* Action 3 : Action Externe ou Postuler si fourni */}
          {offerEnAttente ? (
            <button
              type="button"
              disabled
              className="flex-1 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 font-extrabold text-xs sm:text-sm py-2.5 px-3 sm:px-4 rounded-xl cursor-not-allowed flex items-center justify-center gap-1.5 border border-amber-200 dark:border-amber-900/60"
              title="Cette offre sera ouverte aux candidatures après validation"
            >
              <i className="fa-solid fa-hourglass-half text-xs"></i>
              <span className="truncate">En cours de validation</span>
            </button>
          ) : offerExpired ? (
            <button
              type="button"
              disabled
              className="flex-1 bg-gray-100 dark:bg-gray-800/80 text-gray-400 dark:text-gray-500 font-extrabold text-xs sm:text-sm py-2.5 px-3 sm:px-4 rounded-xl cursor-not-allowed text-center shadow-none flex items-center justify-center gap-2 border border-gray-200 dark:border-gray-700 select-none opacity-85"
              title="Le délai de candidature pour cette offre est dépassé"
            >
              <i className="fa-solid fa-clock-rotate-left text-xs text-rose-400"></i>
              <span className="truncate">Offre expirée</span>
            </button>
          ) : effectiveLink && !offer?.contact_email ? (
            <a
              href={effectiveLink}
              target={effectiveLink.startsWith("mailto:") ? "_self" : "_blank"}
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className={`flex-1 ${buttonColorClass} active:scale-98 font-black text-xs sm:text-sm py-2.5 px-3 sm:px-4 rounded-xl transition cursor-pointer text-center shadow-xs flex items-center justify-center gap-2`}
              title={buttonLabel}
            >
              <i className={`${buttonIconClass} text-sm sm:text-base`}></i>
              <span className="truncate">{buttonLabel}</span>
            </a>
          ) : onApply ? (
            <button
              disabled={!pret}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onApply(offer);
              }}
              className="flex-1 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 disabled:cursor-wait active:scale-98 text-white font-black text-xs sm:text-sm py-2.5 px-3 sm:px-4 rounded-xl transition cursor-pointer text-center shadow-xs flex items-center justify-center gap-2"
            >
              <i className={`fa-solid ${pret ? "fa-paper-plane" : "fa-spinner fa-spin"} text-xs`}></i>
              <span className="truncate">{pret ? "Postuler via Facilité" : "Chargement…"}</span>
            </button>
          ) : null}

          {/* Action 4 : Enregistrer / Bookmark */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleToggleSave();
            }}
            className={`w-10 h-10 flex-shrink-0 flex items-center justify-center rounded-xl border transition cursor-pointer active:scale-95 shadow-2xs ${
              isSaved
                ? "bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700 text-emerald-600 dark:text-[#10E688]"
                : "bg-white dark:bg-gray-800 hover:bg-gray-50 dark:hover:bg-gray-700 border-gray-200/90 dark:border-gray-700 text-gray-700 dark:text-gray-300"
            }`}
            title={isSaved ? "Offre enregistrée" : "Enregistrer l'offre"}
          >
            <i className={isSaved ? "fa-solid fa-bookmark text-emerald-600 dark:text-[#10E688] text-sm" : "fa-regular fa-bookmark text-gray-700 dark:text-gray-300 text-sm"}></i>
          </button>
        </div>

        {/* Pas d'action "Postuler" ici (variant="compact", utilisé uniquement
            sur la page détail d'une offre) : OffreApplySection, affiché juste
            en dessous sur cette même page, gère déjà le bouton Postuler —
            avec la vérification du niveau d'études requis et le formulaire
            de candidature interne (ApplyModal) en plus, que ce variant ne
            gérait pas. Le garder ici doublait le bouton à l'écran. */}

        {/* Modal de Partage Social 100% visible et non tronqué */}
        {dropdownOpen && (
          <>
            {/* Backdrop sombre */}
            <div
              className="fixed inset-0 z-[940] bg-black/50 backdrop-blur-2xs transition-opacity animate-in fade-in"
              onClick={(e) => {
                e.stopPropagation();
                setDropdownOpen(false);
              }}
            />

            {/* Popup modal centré */}
            <div
              onClick={(e) => e.stopPropagation()}
              className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[calc(100vw-24px)] sm:w-96 max-w-sm bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-3xl shadow-2xl p-5 z-[950] animate-in fade-in zoom-in-95 duration-150"
            >
              {/* Header Modal */}
              <div className="flex items-center justify-between pb-3 mb-3 border-b border-gray-100 dark:border-gray-800">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-full bg-emerald-50 dark:bg-emerald-950 text-emerald-600 flex items-center justify-center text-sm shadow-2xs">
                    <i className="fa-solid fa-share-nodes"></i>
                  </div>
                  <div>
                    <h3 className="text-sm font-extrabold text-gray-900 dark:text-white">
                      Partager cette opportunité
                    </h3>
                    <p className="text-[10px] text-gray-500 font-medium">
                      Faites rayonner cette offre auprès de vos réseaux
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDropdownOpen(false)}
                  className="w-7 h-7 rounded-full bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 text-gray-500 hover:text-gray-700 flex items-center justify-center text-xs transition cursor-pointer"
                  aria-label="Fermer"
                >
                  <i className="fa-solid fa-xmark"></i>
                </button>
              </div>

              {/* Boutons Réseaux Sociaux */}
              <div className="grid grid-cols-2 gap-2">
                {/* WhatsApp */}
                <a
                  href={shareLinks.whatsapp}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setDropdownOpen(false)}
                  className="flex items-center gap-2 p-2.5 rounded-xl bg-emerald-50/70 hover:bg-[#25D366] text-gray-900 hover:text-white transition group text-left border border-emerald-100 dark:border-gray-700 cursor-pointer"
                >
                  <div className="w-8 h-8 rounded-lg bg-[#25D366] text-white flex items-center justify-center text-sm shadow-xs group-hover:bg-white group-hover:text-[#25D366] transition-colors flex-shrink-0">
                    <i className="fa-brands fa-whatsapp font-bold"></i>
                  </div>
                  <span className="text-xs font-bold truncate">WhatsApp</span>
                </a>

                {/* LinkedIn */}
                <a
                  href={shareLinks.linkedin}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setDropdownOpen(false)}
                  className="flex items-center gap-2 p-2.5 rounded-xl bg-blue-50/70 hover:bg-[#0A66C2] text-gray-900 hover:text-white transition group text-left border border-blue-100 dark:border-gray-700 cursor-pointer"
                >
                  <div className="w-8 h-8 rounded-lg bg-[#0A66C2] text-white flex items-center justify-center text-sm shadow-xs group-hover:bg-white group-hover:text-[#0A66C2] transition-colors flex-shrink-0">
                    <i className="fa-brands fa-linkedin-in font-bold"></i>
                  </div>
                  <span className="text-xs font-bold truncate">LinkedIn</span>
                </a>

                {/* Facebook */}
                <a
                  href={shareLinks.facebook}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setDropdownOpen(false)}
                  className="flex items-center gap-2 p-2.5 rounded-xl bg-blue-50/70 hover:bg-[#1877F2] text-gray-900 hover:text-white transition group text-left border border-blue-100 dark:border-gray-700 cursor-pointer"
                >
                  <div className="w-8 h-8 rounded-lg bg-[#1877F2] text-white flex items-center justify-center text-sm shadow-xs group-hover:bg-white group-hover:text-[#1877F2] transition-colors flex-shrink-0">
                    <i className="fa-brands fa-facebook-f font-bold"></i>
                  </div>
                  <span className="text-xs font-bold truncate">Facebook</span>
                </a>

                {/* TikTok */}
                <button
                  type="button"
                  onClick={() => {
                    if (typeof navigator !== "undefined" && navigator.share) {
                      handleNativeShare();
                    } else {
                      handleCopyLink("TikTok");
                    }
                  }}
                  className="flex items-center gap-2 p-2.5 rounded-xl bg-gray-100 hover:bg-black text-gray-900 hover:text-white transition group text-left border border-gray-200 dark:border-gray-700 cursor-pointer"
                >
                  <div className="w-8 h-8 rounded-lg bg-black text-white flex items-center justify-center text-sm shadow-xs group-hover:bg-white group-hover:text-black transition-colors flex-shrink-0">
                    <i className="fa-brands fa-tiktok font-bold"></i>
                  </div>
                  <span className="text-xs font-bold truncate">TikTok</span>
                </button>

                {/* Instagram */}
                <button
                  type="button"
                  onClick={() => {
                    if (typeof navigator !== "undefined" && navigator.share) {
                      handleNativeShare();
                    } else {
                      handleCopyLink("Instagram");
                    }
                  }}
                  className="flex items-center gap-2 p-2.5 rounded-xl bg-rose-50/70 hover:bg-gradient-to-tr hover:from-[#F58529] hover:via-[#DD2A7B] hover:to-[#8134AF] text-gray-900 hover:text-white transition group text-left border border-rose-100 dark:border-gray-700 cursor-pointer"
                >
                  <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-[#F58529] via-[#DD2A7B] to-[#8134AF] text-white flex items-center justify-center text-sm shadow-xs group-hover:bg-white group-hover:text-[#DD2A7B] transition-colors flex-shrink-0">
                    <i className="fa-brands fa-instagram font-bold"></i>
                  </div>
                  <span className="text-xs font-bold truncate">Instagram</span>
                </button>

                {/* X / Twitter */}
                <a
                  href={shareLinks.twitter}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setDropdownOpen(false)}
                  className="flex items-center gap-2 p-2.5 rounded-xl bg-gray-100 hover:bg-gray-900 text-gray-900 hover:text-white transition group text-left border border-gray-200 dark:border-gray-700 cursor-pointer"
                >
                  <div className="w-8 h-8 rounded-lg bg-gray-900 text-white flex items-center justify-center text-sm shadow-xs group-hover:bg-white group-hover:text-gray-900 transition-colors flex-shrink-0">
                    <i className="fa-brands fa-x-twitter font-bold"></i>
                  </div>
                  <span className="text-xs font-bold truncate">X / Twitter</span>
                </a>

                {/* Telegram */}
                <a
                  href={shareLinks.telegram}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setDropdownOpen(false)}
                  className="flex items-center gap-2 p-2.5 rounded-xl bg-sky-50/70 hover:bg-[#229ED9] text-gray-900 hover:text-white transition group text-left border border-sky-100 dark:border-gray-700 cursor-pointer"
                >
                  <div className="w-8 h-8 rounded-lg bg-[#229ED9] text-white flex items-center justify-center text-sm shadow-xs group-hover:bg-white group-hover:text-[#229ED9] transition-colors flex-shrink-0">
                    <i className="fa-brands fa-telegram font-bold"></i>
                  </div>
                  <span className="text-xs font-bold truncate">Telegram</span>
                </a>

                {/* Copier le lien direct */}
                <button
                  type="button"
                  onClick={() => handleCopyLink()}
                  className={`flex items-center gap-2 p-2.5 rounded-xl transition group text-left border cursor-pointer ${
                    copied
                      ? "bg-emerald-600 text-white border-emerald-600 shadow-xs"
                      : "bg-gray-100 hover:bg-gray-200 text-gray-900 border-gray-200 dark:border-gray-700"
                  }`}
                >
                  <div
                    className={`w-8 h-8 rounded-lg flex items-center justify-center text-sm shadow-xs flex-shrink-0 ${
                      copied ? "bg-white text-emerald-600" : "bg-gray-800 text-white"
                    }`}
                  >
                    <i className={`fa-solid ${copied ? "fa-check" : "fa-link"}`}></i>
                  </div>
                  <span className="text-xs font-bold truncate">
                    {copied ? "Copié !" : "Copier lien"}
                  </span>
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    );
  }

  // 2. Rendu Bannière Complète (Pour la page /offres/[id])
  return (
    <div
      className={`bg-gradient-to-r from-emerald-50 via-teal-50 to-blue-50 border border-emerald-200/80 rounded-2xl p-4 sm:p-5 shadow-xs ${className}`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center text-sm shadow-xs">
            <svg
              className="w-5 h-5 text-white"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
              <polyline points="16 6 12 2 8 6" />
              <line x1="12" y1="2" x2="12" y2="15" />
            </svg>
          </div>
          <div>
            <h4 className="text-xs sm:text-sm font-black text-gray-900 flex items-center gap-2">
              <span>Partager cette opportunité</span>
              <span className="text-[10px] bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full font-extrabold">
                1 Clic
              </span>
            </h4>
            <p className="text-[11px] text-gray-500 font-medium">
              Faites rayonner cette offre auprès de vos contacts et réseaux
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {typeof navigator !== "undefined" && "share" in navigator && (
            <button
              type="button"
              onClick={handleNativeShare}
              className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition flex items-center gap-1.5 cursor-pointer shadow-xs"
            >
              <i className="fa-solid fa-share-from-square"></i>
              <span>Partager</span>
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2">
        {/* WhatsApp */}
        <a
          href={shareLinks.whatsapp}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-[#25D366] hover:bg-[#20bd5a] text-white text-xs font-bold transition shadow-xs"
        >
          <i className="fa-brands fa-whatsapp text-sm"></i>
          <span>WhatsApp</span>
        </a>

        {/* LinkedIn */}
        <a
          href={shareLinks.linkedin}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-[#0A66C2] hover:bg-[#084e96] text-white text-xs font-bold transition shadow-xs"
        >
          <i className="fa-brands fa-linkedin-in text-sm"></i>
          <span>LinkedIn</span>
        </a>

        {/* Facebook */}
        <a
          href={shareLinks.facebook}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-[#1877F2] hover:bg-[#1464c9] text-white text-xs font-bold transition shadow-xs"
        >
          <i className="fa-brands fa-facebook-f text-sm"></i>
          <span>Facebook</span>
        </a>

        {/* TikTok */}
        <button
          type="button"
          onClick={() => {
            if (typeof navigator !== "undefined" && navigator.share) {
              handleNativeShare();
            } else {
              handleCopyLink("TikTok");
            }
          }}
          className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-gray-900 hover:bg-black text-white text-xs font-bold transition shadow-xs cursor-pointer"
        >
          <i className="fa-brands fa-tiktok text-sm"></i>
          <span>TikTok</span>
        </button>

        {/* Instagram */}
        <button
          type="button"
          onClick={() => {
            if (typeof navigator !== "undefined" && navigator.share) {
              handleNativeShare();
            } else {
              handleCopyLink("Instagram");
            }
          }}
          className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-gradient-to-tr from-[#F58529] via-[#DD2A7B] to-[#8134AF] hover:opacity-90 text-white text-xs font-bold transition shadow-xs cursor-pointer"
        >
          <i className="fa-brands fa-instagram text-sm"></i>
          <span>Instagram</span>
        </button>

        {/* Twitter / X */}
        <a
          href={shareLinks.twitter}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-gray-800 hover:bg-black text-white text-xs font-bold transition shadow-xs"
        >
          <i className="fa-brands fa-x-twitter text-sm"></i>
          <span>X / Twitter</span>
        </a>

        {/* Copier le lien */}
        <button
          type="button"
          onClick={() => handleCopyLink()}
          className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-bold transition shadow-xs cursor-pointer ${
            copied
              ? "bg-emerald-700 text-white"
              : "bg-white hover:bg-gray-100 text-gray-800 border border-gray-200"
          }`}
        >
          <i className={`fa-solid ${copied ? "fa-check text-emerald-300" : "fa-copy"}`}></i>
          <span>{copied ? "Copié !" : "Copier lien"}</span>
        </button>
      </div>
    </div>
  );
}
