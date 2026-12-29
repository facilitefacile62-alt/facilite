"use client";

import { useState, useEffect, useMemo } from "react";
import { TexteAvecLiens } from "@/lib/liens";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { televerserImagePubliee } from "@/lib/imagePubliee";
import ApplyModal from "@/components/ApplyModal";
import BadgeDisplay from "@/components/BadgeDisplay";
import SocialShareButtons from "@/components/SocialShareButtons";
import OfferImageWatermark from "@/components/OfferImageWatermark";
import OfferMediaGallery from "@/components/OfferMediaGallery";
import { isOfferExpired } from "@/lib/offerExpiration";
import { contactExterneNonVerifie, MESSAGE_CONTACT_EXTERNE } from "@/lib/contactExterne";
import { nettoyerPourAffichage } from "@/lib/nettoyerTexteOffre";
import { libelleContrat } from "@/lib/contratOffre";
import SignalerOffre from "@/components/SignalerOffre";
import ChampNiveauxOffre from "@/components/ChampNiveauxOffre";
import { champsNiveaux, erreurNiveaux, texteNiveaux } from "@/lib/niveauxOffre";

export default function OffreDetailClient({ initialOffer }) {
  const router = useRouter();
  const [offer, setOffer] = useState(initialOffer);
  const [userId, setUserId] = useState(null);
  const [userRole, setUserRole] = useState(null);
  const [applyOpen, setApplyOpen] = useState(false);
  const [toast, setToast] = useState("");

  // Status states
  const [isEditing, setIsEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [archiving, setArchiving] = useState(false);

  // Form states
  const [title, setTitle] = useState(initialOffer.title || "");
  const [company, setCompany] = useState(initialOffer.company || "");
  const [location, setLocation] = useState(initialOffer.location || "");
  const [contractType, setContractType] = useState(initialOffer.contract_type || "CDI");
  const [minEducationLevel, setMinEducationLevel] = useState(initialOffer.min_education_level || "Aucun");
  const [niveaux, setNiveaux] = useState({ education_levels: initialOffer.education_levels || [], education_other: initialOffer.education_other || "" });
  const [salaryRange, setSalaryRange] = useState(initialOffer.salary_range || "");
  const [description, setDescription] = useState(initialOffer.description || "");
  const [imageUrl, setImageUrl] = useState(initialOffer.image_url || "");
  const [contactEmail, setContactEmail] = useState(initialOffer.contact_email || "");
  const [externalLink, setExternalLink] = useState(initialOffer.external_link || "");

  const [accessToken, setAccessToken] = useState(null);
  const [isDescriptionExpanded, setIsDescriptionExpanded] = useState(false);

  useEffect(() => {
    async function loadSession() {
      const { data: { session } } = await supabase.auth.getSession();
      if (session) {
        setUserId(session.user.id);
        setAccessToken(session.access_token);
        const { data: roleData } = await supabase
          .from("user_roles")
          .select("role")
          .eq("user_id", session.user.id)
          .single();
        if (roleData) {
          setUserRole(roleData.role);
        }
      }

      if (typeof window !== "undefined") {
        const params = new URLSearchParams(window.location.search);
        if (params.get("apply") === "1" || params.get("postuler") === "1") {
          setApplyOpen(true);
        }
      }
    }
    loadSession();
  }, []);

  // L'identifiant du recruteur ne figure plus dans les données envoyées avec la page : une personne connectée le lit ici pour savoir si l'offre est la sienne
  // (modifier / archiver). Un visiteur anonyme n'a pas besoin de le connaître.
  const [recruteurId, setRecruteurId] = useState(null);
  useEffect(() => {
    if (!userId) return;
    let annule = false;
    supabase
      .from("job_offers")
      .select("recruiter_id")
      .eq("id", offer.id)
      .maybeSingle()
      .then(({ data }) => {
        if (!annule) setRecruteurId(data?.recruiter_id ?? null);
      });
    return () => {
      annule = true;
    };
  }, [userId, offer.id]);

  const isOwner = userId && userId === recruteurId;
  const isAdmin = userRole === "admin";
  const canManage = isOwner || isAdmin;

  // Score de correspondance pour CETTE offre précise — resume_offer_similarity
  // (même RPC que computeApplicationMatch dans src/lib/matchScore.js, appelé
  // ici juste pour l'affichage, avant toute candidature), pas match_job_offers
  // (qui compare une liste entière, inutile pour une seule offre déjà connue).
  // Seuil à 75% : au-delà, bandeau "correspond parfaitement à votre profil",
  // même seuil que le badge des listes (voir BadgeMatchingOffre.jsx).
  const [matchScoreOffre, setMatchScoreOffre] = useState(null);
  useEffect(() => {
    let annule = false;
    async function calculer() {
      if (!userId || isOwner) {
        setMatchScoreOffre(null);
        return;
      }
      try {
        const { data: resume } = await supabase
          .from("resumes")
          .select("id")
          .eq("user_id", userId)
          .not("embedding", "is", null)
          .order("updated_at", { ascending: false })
          .limit(1)
          .maybeSingle();

        if (!resume?.id) {
          if (!annule) setMatchScoreOffre(null);
          return;
        }

        const { data: similarity, error } = await supabase.rpc("resume_offer_similarity", {
          p_resume_id: resume.id,
          p_offer_id: offer.id,
        });

        if (!error && typeof similarity === "number" && !annule) {
          setMatchScoreOffre(similarity);
        }
      } catch (err) {
        console.error("Exception calcul score de correspondance offre:", err);
      }
    }
    calculer();
    return () => {
      annule = true;
    };
  }, [userId, isOwner, offer.id]);

  const [uploading, setUploading] = useState(false);

  const handleImageUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const allowedTypes = ["image/png", "image/jpeg", "image/webp"];
    if (!allowedTypes.includes(file.type)) {
      alert("Format d'image non supporté (seuls PNG, JPEG et WebP sont acceptés).");
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      alert("L'image est trop volumineuse (maximum 5 Mo).");
      return;
    }

    if (!userId) {
      alert("Session expirée. Veuillez vous reconnecter.");
      return;
    }

    setUploading(true);
    try {
      // WebP + variantes + cache d'un an (src/lib/imagePubliee.js).
      const { url } = await televerserImagePubliee(supabase, "job-offers", `${userId}/${Date.now()}`, file);
      if (!url) throw new Error("envoi impossible, réessayez.");

      setImageUrl(url);
    } catch (err) {
      console.error("Erreur upload:", err);
      alert("Erreur lors du téléversement de l'image : " + err.message);
    } finally {
      setUploading(false);
    }
  };

  const handleCancel = () => {
    // Revert form states to match the current offer state
    setTitle(offer.title || "");
    setCompany(offer.company || "");
    setLocation(offer.location || "");
    setContractType(offer.contract_type || "CDI");
    setMinEducationLevel(offer.min_education_level || "Aucun");
    setNiveaux({ education_levels: offer.education_levels || [], education_other: offer.education_other || "" });
    setSalaryRange(offer.salary_range || "");
    setDescription(offer.description || "");
    setImageUrl(offer.image_url || "");
    setContactEmail(offer.contact_email || "");
    setExternalLink(offer.external_link || "");
    setIsEditing(false);
  };

  const handleSave = async () => {
    if (!title.trim() || !company.trim() || !location.trim() || !description.trim()) {
      alert("Veuillez remplir tous les champs obligatoires (Titre, Entreprise, Localisation, Description).");
      return;
    }

    const erreurNiveau = erreurNiveaux(niveaux.education_levels, niveaux.education_other);
    if (erreurNiveau) {
      alert(erreurNiveau);
      return;
    }
    setSaving(true);
    const { data, error } = await supabase
      .from("job_offers")
      .update({
        title: title.trim(),
        company: company.trim(),
        location: location.trim(),
        contract_type: contractType,
        min_education_level: minEducationLevel,
        ...champsNiveaux(niveaux, offer),
        salary_range: salaryRange.trim() || null,
        description: description.trim(),
        image_url: imageUrl.trim() || null,
        contact_email: contactEmail.trim() || null,
        external_link: externalLink.trim() || null,
      })
      .eq("id", offer.id)
      .select()
      .single();

    if (error) {
      alert("Erreur lors de l'enregistrement de l'offre : " + error.message);
      setSaving(false);
      return;
    }

    // Attempt to trigger recalculation of semantic embeddings
    try {
      await fetch(`/api/recruteur/offres/${offer.id}/embedding`, {
        method: "POST",
        headers: accessToken ? {
          "Authorization": `Bearer ${accessToken}`,
          "Content-Type": "application/json"
        } : {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim()
        })
      });
    } catch (err) {
      console.error("Erreur recalcul embedding:", err);
    }

    setOffer(data);
    setIsEditing(false);
    setSaving(false);
    router.refresh();
  };

  const handleDelete = async () => {
    const confirmation = window.confirm("Êtes-vous sûr de vouloir supprimer / archiver cette offre d'emploi ?");
    if (!confirmation) return;

    setArchiving(true);
    const { data: success, error } = await supabase.rpc("archive_own_job_offer", {
      offer_id: offer.id,
    });

    if (error || !success) {
      alert("Erreur lors de la suppression de l'offre : " + (error?.message || "Échec de l'archivage"));
      setArchiving(false);
      return;
    }

    alert("L'offre d'emploi a été supprimée avec succès.");
    router.push("/offres");
  };

  // Stabilise la référence de l'objet job passé à ApplyModal (même patron
  // que OffreApplySection.jsx) — sans ça, cet objet littéral était recréé à
  // chaque rendu, et le useEffect de réinitialisation d'ApplyModal (déclenché
  // par toute nouvelle référence de job, y compris après le propre toast de
  // succès de cette page) effaçait le message "Candidature envoyée !"
  // immédiatement après l'avoir affiché, alors que la candidature était bien
  // enregistrée en base.
  const stableJob = useMemo(
    () => ({
      ...offer,
      titleFR: offer.title,
      titleEN: offer.title,
      recruiterEmail: offer.contact_email,
      contact_email: offer.contact_email,
    }),
    [offer]
  );

  return (
    <div className="min-h-screen bg-[#FAF6F1] font-sans flex flex-col">
      <header className="bg-white border-b border-gray-200 shadow-xs">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-16 flex items-center">
          <Link href="/offres" className="flex items-center space-x-2 text-gray-600 hover:text-gray-900 transition">
            <i className="fa-solid fa-arrow-left"></i>
            <span className="text-sm font-bold">Toutes les offres</span>
          </Link>
        </div>
      </header>

      <main className="flex-1 max-w-4xl mx-auto w-full px-4 sm:px-6 py-8">
        <div className="bg-white rounded-3xl border border-gray-200 shadow-xs overflow-hidden">
          {/* S'il n'est pas en cours d'édition, on affiche la galerie d'images de l'offre */}
          {!isEditing && (offer.photos || offer.images || offer.image_url || offer.image) && (
            <div className="w-full">
              <OfferMediaGallery
                media={offer.photos || offer.images || offer.image_url || offer.image}
                title={offer.title}
                className="rounded-none border-x-0 border-t-0"
                offer={offer}
              />
            </div>
          )}

          <div className="p-6 sm:p-8">
            {isEditing ? (
              <div className="space-y-6">
                <h2 className="text-xl font-bold text-gray-900 border-b pb-3">Modifier l'offre d'emploi</h2>
                
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1.5">Titre de l'offre *</label>
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-medium focus:outline-none focus:border-emerald-500 focus:bg-white transition"
                      placeholder="Ex. Développeur Full-Stack"
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1.5">Nom de l'entreprise *</label>
                    <input
                      type="text"
                      value={company}
                      onChange={(e) => setCompany(e.target.value)}
                      className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-medium focus:outline-none focus:border-emerald-500 focus:bg-white transition"
                      placeholder="Ex. Tech Solutions Inc."
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1.5">Localisation *</label>
                    <input
                      type="text"
                      value={location}
                      onChange={(e) => setLocation(e.target.value)}
                      className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-medium focus:outline-none focus:border-emerald-500 focus:bg-white transition"
                      placeholder="Ex. Dakar, Sénégal"
                      required
                    />
                  </div>


                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1.5">Type de contrat</label>
                    <select
                      value={contractType}
                      onChange={(e) => setContractType(e.target.value)}
                      className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-medium focus:outline-none focus:border-emerald-500 focus:bg-white transition"
                    >
                      <option value="CDI">CDI</option>
                      <option value="CDD">CDD</option>
                      <option value="Stage">Stage</option>
                      <option value="Freelance">Freelance</option>
                    </select>
                  </div>

                  <div>
                    <ChampNiveauxOffre
                      libelle="Niveau d'étude requis"
                      classeLabel="block text-xs font-bold text-gray-700 mb-1.5"
                      classeChamp="px-4 py-2.5 rounded-xl text-sm font-medium w-full bg-gray-50 border border-gray-200 text-gray-900 focus:outline-none focus:border-emerald-500 focus:bg-white transition cursor-pointer"
                      coches={niveaux.education_levels}
                      precision={niveaux.education_other}
                      ancien={minEducationLevel}
                      onChange={setNiveaux}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1.5">Email de contact (optionnel)</label>
                    <input
                      type="email"
                      value={contactEmail}
                      onChange={(e) => setContactEmail(e.target.value)}
                      className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-medium focus:outline-none focus:border-emerald-500 focus:bg-white transition"
                      placeholder="Ex. contact@entreprise.com"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1.5">Lien de candidature externe (optionnel)</label>
                    <input
                      type="url"
                      value={externalLink}
                      onChange={(e) => setExternalLink(e.target.value)}
                      className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-medium focus:outline-none focus:border-emerald-500 focus:bg-white transition"
                      placeholder="Ex. https://entreprise.com/apply"
                    />
                  </div>
                </div>

                <div className="border border-gray-100 bg-gray-50/50 rounded-2xl p-4 space-y-4">
                  <label className="block text-xs font-bold text-gray-700">Affiche / Image de l'offre</label>
                  
                  {imageUrl ? (
                    <div className="flex items-center gap-4 bg-white p-3 rounded-xl border border-gray-100">
                      <img
                        src={imageUrl}
                        alt="Affiche de l'offre"
                        className="h-24 w-auto object-contain rounded-lg border bg-gray-50"
                      />
                      <div className="space-y-1">
                        <p className="text-xs font-bold text-gray-800">Une image est actuellement définie</p>
                        <p className="text-[10px] text-gray-400 break-all max-w-md">{imageUrl}</p>
                        <div className="flex items-center gap-2 pt-1 flex-wrap">
                          <label className="cursor-pointer px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 hover:text-emerald-800 text-xs font-bold rounded-lg transition inline-flex items-center gap-1.5 border border-emerald-200/50">
                            {uploading ? (
                              <>
                                <i className="fa-solid fa-spinner animate-spin"></i>
                                Téléversement...
                              </>
                            ) : (
                              <>
                                <i className="fa-solid fa-rotate"></i>
                                Remplacer la photo
                              </>
                            )}
                            <input
                              type="file"
                              accept="image/png, image/jpeg, image/webp"
                              onChange={handleImageUpload}
                              disabled={uploading}
                              className="hidden"
                            />
                          </label>
                          <button
                            type="button"
                            onClick={() => setImageUrl("")}
                            className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-600 hover:text-rose-700 text-xs font-bold rounded-lg transition flex items-center gap-1.5 border border-rose-200/50"
                          >
                            <i className="fa-solid fa-trash text-sm"></i>
                            Supprimer cette photo
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="bg-white p-6 rounded-xl border border-gray-100 border-dashed text-center text-gray-500 py-8 flex flex-col items-center justify-center">
                      <i className="fa-regular fa-image text-4xl mb-3 text-gray-300"></i>
                      <p className="text-xs font-bold mb-1">Aucune image définie</p>
                      <p className="text-[10px] text-gray-400 mb-4">Ajoutez une image depuis votre ordinateur ou collez un lien ci-dessous</p>
                      <label className="cursor-pointer px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition inline-flex items-center gap-1.5 shadow-sm disabled:opacity-50">
                        {uploading ? (
                          <>
                            <i className="fa-solid fa-spinner animate-spin"></i>
                            Téléversement...
                          </>
                        ) : (
                          <>
                            <i className="fa-solid fa-upload"></i>
                            Téléverser une image
                          </>
                        )}
                        <input
                          type="file"
                          accept="image/png, image/jpeg, image/webp"
                          onChange={handleImageUpload}
                          disabled={uploading}
                          className="hidden"
                        />
                      </label>
                    </div>
                  )}

                  <div>
                    <label className="block text-[10px] font-bold text-gray-500 mb-1">Lien de l'image / affiche (optionnel)</label>
                    <input
                      type="text"
                      value={imageUrl}
                      onChange={(e) => setImageUrl(e.target.value)}
                      className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-medium focus:outline-none focus:border-emerald-500 focus:bg-white transition"
                      placeholder="Collez ici l'URL de votre image (ex. https://...)"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1.5">Description de l'offre *</label>
                  <textarea
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    rows={12}
                    className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-medium focus:outline-none focus:border-emerald-500 focus:bg-white transition whitespace-pre-wrap leading-relaxed font-sans"
                    placeholder="Saisissez la description complète de l'offre d'emploi..."
                    required
                  ></textarea>
                </div>

                <div className="flex items-center gap-3 pt-4 border-t">
                  <button
                    onClick={handleSave}
                    disabled={saving}
                    className="px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold rounded-xl transition flex items-center gap-2 disabled:opacity-50"
                  >
                    {saving ? (
                      <>
                        <i className="fa-solid fa-spinner animate-spin"></i>
                        Enregistrement...
                      </>
                    ) : (
                      "Enregistrer"
                    )}
                  </button>
                  <button
                    onClick={handleCancel}
                    disabled={saving}
                    className="px-6 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 text-sm font-bold rounded-xl transition disabled:opacity-50"
                  >
                    Annuler
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="flex justify-between items-start gap-4 mb-4">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2.5 py-1 rounded-full text-xs font-extrabold uppercase tracking-wider bg-blue-100 text-blue-700">
                      {libelleContrat(offer.contract_type)}
                    </span>
                    {texteNiveaux(offer) && (
                      <span className="px-2.5 py-1 rounded-full text-xs font-extrabold bg-purple-100 text-purple-700 break-words max-w-full">
                        🎓 {texteNiveaux(offer)}
                      </span>
                    )}
                  </div>

                  {canManage && (
                    <div className="flex items-center gap-2 shrink-0 bg-gray-50 border border-gray-200 rounded-xl p-1 shadow-sm">
                      <button
                        onClick={() => setIsEditing(true)}
                        className="text-gray-400 hover:text-emerald-600 transition p-1.5 hover:bg-white rounded-lg"
                        title="Modifier l'offre"
                      >
                        <i className="fa-solid fa-pen text-sm"></i>
                      </button>
                      <button
                        onClick={handleDelete}
                        disabled={archiving}
                        className="text-gray-400 hover:text-rose-600 transition p-1.5 hover:bg-white rounded-lg disabled:opacity-50"
                        title="Supprimer l'offre"
                      >
                        <i className="fa-solid fa-trash text-sm"></i>
                      </button>
                    </div>
                  )}
                </div>

                <h1 className="text-2xl sm:text-3xl font-extrabold text-gray-900 mb-2">{nettoyerPourAffichage(offer.title)}</h1>
                
                <div className="flex items-center gap-2 flex-wrap mb-1">
                  <p className="text-base font-bold text-gray-600">{offer.company}</p>
                  {offer.recruiterVerified && <BadgeDisplay badges={["verified_recruiter"]} />}
                </div>

                <div className="space-y-2 mb-6 text-sm text-gray-500 font-medium">
                  <div className="flex items-center gap-2">
                    <i className="fa-solid fa-location-dot text-emerald-600 w-4 text-center"></i>
                    <span>{offer.location}</span>
                  </div>
                  {offer.deadline && (
                    <div className="flex items-center gap-2 text-red-600 font-bold">
                      <i className="fa-regular fa-calendar-xmark text-red-600 w-4 text-center"></i>
                      <span>
                        Date limite : {new Date(offer.deadline).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}
                      </span>
                    </div>
                  )}
                  {offer.contact_email && (
                    <div className="flex items-center gap-2">
                      <i className="fa-solid fa-envelope text-emerald-600 w-4 text-center"></i>
                      <span>
                        Contact : <a href={`mailto:${offer.contact_email}`} className="text-emerald-700 hover:underline font-semibold">{offer.contact_email}</a>
                      </span>
                    </div>
                  )}
                  {offer.external_link && (
                    <div className="flex items-center gap-2">
                      <i className="fa-solid fa-link text-emerald-600 w-4 text-center"></i>
                      <span>
                        Lien externe : <a href={offer.external_link} target="_blank" rel="noopener noreferrer" className="text-emerald-700 hover:underline font-semibold">{offer.external_link}</a>
                      </span>
                    </div>
                  )}
                </div>

                {/* Prudence neutre pour un contact externe (e-mail personnel, WhatsApp, lien raccourci, formulaire externe) : jamais pour un recruteur vérifié. */}
                {contactExterneNonVerifie(offer).externe && (
                  <div
                    role="note"
                    data-testid="avertissement-contact-externe"
                    className="mb-6 p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 text-amber-900 dark:text-amber-200 flex items-start gap-3"
                  >
                    <i className="fa-solid fa-shield-halved mt-0.5 text-amber-600 dark:text-amber-400" aria-hidden="true"></i>
                    <p className="text-xs font-semibold leading-relaxed">{MESSAGE_CONTACT_EXTERNE}</p>
                  </div>
                )}

                {/* Toast Notification */}
                {toast && (
                  <div className="fixed top-20 right-4 z-[700] bg-gray-900 text-white px-5 py-3 rounded-2xl shadow-2xl animate-fade-in flex items-center gap-2">
                    <i className="fa-solid fa-circle-check text-emerald-400"></i>
                    <span className="text-sm font-semibold">{toast}</span>
                  </div>
                )}

                {/* Alerte de correspondance forte — même seuil (75%) que le badge
                    des listes d'offres, voir BadgeMatchingOffre.jsx. */}
                {matchScoreOffre != null && matchScoreOffre >= 0.75 && (
                  <div className="mb-6 p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/60 text-emerald-800 dark:text-emerald-300 flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-900 text-emerald-600 dark:text-emerald-400 flex items-center justify-center text-lg flex-shrink-0">
                      <i className="fa-solid fa-star"></i>
                    </div>
                    <div>
                      <h4 className="text-sm font-extrabold">Cette offre correspond parfaitement à votre profil</h4>
                      <p className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                        {Math.round(matchScoreOffre * 100)}% de compatibilité avec votre CV le plus récent.
                      </p>
                    </div>
                  </div>
                )}

                {/* Bandeau Offre Expirée (si la date limite est passée) */}
                {isOfferExpired(offer) && (
                  <div className="mb-6 p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-rose-800 dark:text-rose-300 flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-rose-100 dark:bg-rose-900 text-rose-600 dark:text-rose-400 flex items-center justify-center text-lg flex-shrink-0">
                      <i className="fa-solid fa-hourglass-end"></i>
                    </div>
                    <div>
                      <h4 className="text-sm font-extrabold">Offre clôturée</h4>
                      <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">
                        Le délai de candidature pour ce poste est dépassé. Consultez les autres offres disponibles sur Facilité pour postuler à temps !
                      </p>
                    </div>
                  </div>
                )}

                {/* Offre en attente de modération (ou refusée) : message clair, la candidature est refusée côté serveur. */}
                {offer?.status && offer.status !== "approved" && (
                  <div className="mb-6 p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 text-amber-800 dark:text-amber-300 flex items-start gap-3" role="status">
                    <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-900 flex items-center justify-center shrink-0">
                      <i className="fa-solid fa-hourglass-half"></i>
                    </div>
                    <div>
                      <h4 className="text-sm font-extrabold">
                        {offer.status === "rejected" ? "Cette offre n'est pas disponible" : "Cette offre est en cours de validation"}
                      </h4>
                      <p className="text-xs font-medium">
                        {offer.status === "rejected"
                          ? "Elle n'a pas été retenue par notre équipe de modération."
                          : "Notre équipe la vérifie avant publication. Vous pourrez postuler dès qu'elle sera validée."}
                      </p>
                    </div>
                  </div>
                )}

                {/* Barre d'Actions Alignée : [ 👍 J'aime ] [ 📤 Partager ] [ ✈️ Postuler via Facilité / Expirée ] [ 🔖 Enregistrer ] */}
                <SocialShareButtons
                  offer={{
                    ...offer,
                    titleFR: offer.title,
                    titleEN: offer.title,
                    description: offer.description,
                    descFR: offer.description,
                    contact_email: offer.contact_email,
                    recruiterEmail: offer.contact_email,
                    external_link: offer.external_link,
                    externalLink: offer.external_link,
                  }}
                  variant="feed"
                  isExpired={isOfferExpired(offer)}
                  onApply={() => {
                    if (isOfferExpired(offer)) return;
                    setApplyOpen(true);
                  }}
                  onToast={(msg) => setToast(msg)}
                  className="my-6"
                />

                {/* Signalement : comptes connectés (un visiteur est renvoyé vers la connexion) ; pas pour le propriétaire ni l'administrateur de l'offre. */}
                {!canManage && <SignalerOffre offreId={offer.id} />}

                {/* Description de l'offre (Lisibilité 100% nette sans dégradé masquant) */}
                <div className="my-6 bg-gray-50/70 dark:bg-gray-800/40 p-5 rounded-2xl border border-gray-200/80 dark:border-gray-700">
                  <h3 className="text-xs font-black text-gray-900 dark:text-white uppercase tracking-wider mb-3 flex items-center gap-2">
                    <i className="fa-solid fa-file-lines text-emerald-600"></i>
                    <span>Détails & Description du poste</span>
                  </h3>
                  
                  <div className="text-sm text-gray-900 dark:text-gray-100 whitespace-pre-line leading-relaxed font-normal break-words overflow-hidden max-w-full">
                    {(() => {
                      const fullText = nettoyerPourAffichage(offer.description || "");
                      const shouldTruncate = fullText.length > 400;
                      const displayText = shouldTruncate && !isDescriptionExpanded
                        ? fullText.substring(0, 400) + "..."
                        : fullText;

                      return (
                        <>
                          {/* Sous-point 3 : les URL de la description
                              étaient rendues en texte nu, non cliquables, et
                              débordaient horizontalement de la carte (aucun
                              break-words sur cette page). TexteAvecLiens
                              conserve les sauts de ligne, rend chaque URL et
                              chaque e-mail cliquables, et coupe l'AFFICHAGE
                              sans jamais tronquer le href. */}
                          <TexteAvecLiens
                            texte={displayText}
                            className="block text-gray-900 dark:text-gray-100 leading-relaxed"
                          />
                          {shouldTruncate && (
                            <div className="pt-3">
                              <button
                                type="button"
                                onClick={() => setIsDescriptionExpanded(!isDescriptionExpanded)}
                                className="inline-flex items-center gap-1.5 px-4 py-1.5 bg-white dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 text-blue-600 dark:text-blue-400 font-extrabold text-xs rounded-xl shadow-xs border border-gray-200 dark:border-gray-700 transition cursor-pointer"
                              >
                                <span>{isDescriptionExpanded ? "Voir moins" : "... Voir plus"}</span>
                                <i className={`fa-solid ${isDescriptionExpanded ? "fa-chevron-up" : "fa-chevron-down"} text-[10px]`}></i>
                              </button>
                            </div>
                          )}
                        </>
                      );
                    })()}
                  </div>
                </div>

                {/* Informations complémentaires (sous-points 2 et 3) :
                    documents à fournir, liens annexes, précisions
                    logistiques. Volontairement SÉPARÉ de la description et
                    de l'adresse de candidature — rien de ce qui est ici
                    n'est utilisé comme destination du bouton Postuler. */}
                {offer.additional_info && (
                  <div className="bg-white dark:bg-gray-900 rounded-3xl border border-gray-200 dark:border-gray-800 p-5 sm:p-6 shadow-xs">
                    <h3 className="text-sm font-black text-gray-900 dark:text-gray-100 flex items-center gap-2 mb-3">
                      <i className="fa-solid fa-circle-info text-blue-600"></i>
                      <span>Informations complémentaires</span>
                    </h3>
                    <TexteAvecLiens
                      texte={offer.additional_info}
                      className="block text-sm text-gray-800 dark:text-gray-200 leading-relaxed"
                    />
                  </div>
                )}

                {/* Modale de Candidature Rapide Facilité */}
                <ApplyModal
                  isOpen={applyOpen}
                  onClose={() => setApplyOpen(false)}
                  job={stableJob}
                  selectedLang="FR"
                  triggerToast={(msg) => {
                    setToast(msg);
                    setTimeout(() => setToast(""), 3500);
                  }}
                />
              </>
            )}
          </div>
        </div>
      </main>

      <footer className="bg-white border-t border-gray-200 py-4 text-center text-xs font-medium text-gray-500">
        © 2026 Facilité. Toutes les offres d'emploi.
      </footer>
    </div>
  );
}
