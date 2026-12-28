"use client";
/* eslint-disable @next/next/no-img-element -- même logo que AdminSidebar.jsx, pas un asset à optimiser par next/image */

// Barre latérale de l'Espace Recruteur (/recruteur), construite sur le modèle de AdminSidebar.jsx : colonne blanche fixe à gauche sur ordinateur,
// tiroir ouvert par un bouton rond sur téléphone, pied de colonne avec le compte et « Déconnexion ».
//
// Différence voulue avec l'administration : les entrées de l'Espace Recruteur sont des ONGLETS de la même page (état `activeTab` de /recruteur/page.js),
// pas des pages séparées. La barre ne connaît donc rien de cet état : elle reçoit `ongletActif` et appelle `onChoisirOnglet(id)`.
// Un recruteur non vérifié n'a aucun onglet (il ne peut ni publier ni consulter la CVthèque) : la barre ne lui montre que la messagerie et la déconnexion.
import Link from "next/link";
import { useState } from "react";
import { handleGlobalSignOut } from "@/lib/supabase";
import RoleBadge from "@/components/RoleBadge";
import UnreadBadge from "@/components/UnreadBadge";

export const ONGLETS_RECRUTEUR = [
  { id: "vue-ensemble", icone: "📊", libelle: "Vue d'ensemble" },
  { id: "offres", icone: "📢", libelle: "Mes Offres" },
  { id: "candidatures", icone: "📥", libelle: "Candidatures reçues", compteur: true },
  { id: "cvtheque", icone: "🔍", libelle: "CVthèque" },
  { id: "rag-matching", icone: "✨", libelle: "Matching IA (RAG)" },
  { id: "profil", icone: "🏢", libelle: "Profil Entreprise" },
];

function Entree({ icone, libelle, actif, onClick, href, compteur, enfant }) {
  const classes = `w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-bold transition relative text-left cursor-pointer ${
    actif ? "bg-emerald-50 text-emerald-700" : "text-gray-600 hover:bg-gray-50 hover:text-gray-900"
  }`;
  const contenu = (
    <>
      <span>{icone}</span>
      <span className="truncate">{libelle}</span>
      {compteur > 0 && (
        <span className={`ml-auto text-[10px] font-black px-2 py-0.5 rounded-full shrink-0 ${actif ? "bg-emerald-600 text-white" : "bg-gray-100 text-gray-600"}`}>{compteur}</span>
      )}
      {enfant}
    </>
  );
  if (href) {
    return (
      <Link href={href} onClick={onClick} className={classes}>
        {contenu}
      </Link>
    );
  }
  return (
    <button type="button" onClick={onClick} aria-current={actif ? "page" : undefined} className={classes}>
      {contenu}
    </button>
  );
}

function Sections({ verifie, ongletActif, onChoisirOnglet, nbCandidatures, nbMessagesNonLus, onPublier, apresChoix }) {
  return (
    <>
      {verifie && (
        <div className="pb-3">
          <button
            type="button"
            onClick={() => {
              onPublier();
              apresChoix?.();
            }}
            className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-full text-sm font-bold text-emerald-700 border border-emerald-300 hover:bg-emerald-50 transition cursor-pointer"
          >
            <span>➕</span>
            <span>Publier une offre</span>
          </button>
        </div>
      )}

      {verifie && (
        <div className="pt-3 border-t border-gray-100 first:border-t-0 first:pt-0">
          <div className="px-3.5 pb-1.5 text-[10px] font-extrabold text-gray-400 uppercase tracking-wider">Espace recruteur</div>
          <div className="space-y-1">
            {ONGLETS_RECRUTEUR.map((o) => (
              <Entree
                key={o.id}
                icone={o.icone}
                libelle={o.libelle}
                actif={ongletActif === o.id}
                compteur={o.compteur ? nbCandidatures : 0}
                onClick={() => {
                  onChoisirOnglet(o.id);
                  apresChoix?.();
                }}
              />
            ))}
          </div>
        </div>
      )}

      <div className="pt-3 mt-3 border-t border-gray-100">
        <div className="px-3.5 pb-1.5 text-[10px] font-extrabold text-gray-400 uppercase tracking-wider">Communication</div>
        <div className="space-y-1">
          <Entree icone="💬" libelle="Messagerie" href="/messagerie" onClick={apresChoix} enfant={<UnreadBadge count={nbMessagesNonLus} />} />
        </div>
      </div>
    </>
  );
}

function PiedCompte({ email }) {
  return (
    <div className="px-3 py-4 border-t border-gray-100 space-y-3">
      <div className="flex items-center gap-2 px-2">
        <div className="w-9 h-9 rounded-full bg-emerald-600 text-white font-extrabold flex items-center justify-center text-xs shadow-inner flex-shrink-0">
          {(email || "R").charAt(0).toUpperCase()}
        </div>
        <div className="min-w-0">
          <p className="text-xs font-extrabold text-gray-900 truncate">Recruteur</p>
          <p className="text-[10px] text-gray-500 truncate">{email}</p>
        </div>
      </div>
      <button
        onClick={handleGlobalSignOut}
        className="w-full text-xs font-bold text-red-600 hover:text-red-800 bg-red-50 hover:bg-red-100 px-3.5 py-2 rounded-xl transition cursor-pointer"
      >
        Déconnexion
      </button>
    </div>
  );
}

function EnTete({ onNavigate }) {
  return (
    <Link href="/" onClick={onNavigate} className="flex items-center gap-2 group cursor-pointer" title="Aller à l'accueil Facilité">
      <img src="/logo.jpeg" alt="Logo Facilité" className="w-8 h-8 rounded-full object-cover border border-gray-200 group-hover:opacity-80 transition" />
      <span className="text-base font-extrabold text-gray-900 tracking-tight group-hover:text-emerald-700 transition">Facilité</span>
    </Link>
  );
}

export default function RecruteurSidebar({ email, verifie, ongletActif, onChoisirOnglet, nbCandidatures = 0, nbMessagesNonLus = 0, onPublier }) {
  const [tiroirOuvert, setTiroirOuvert] = useState(false);
  const proprietes = { verifie, ongletActif, onChoisirOnglet, nbCandidatures, nbMessagesNonLus, onPublier };

  return (
    <>
      <aside className="hidden md:flex w-72 flex-shrink-0 bg-white border-r border-gray-200 flex-col h-screen sticky top-0">
        <div className="flex items-center gap-2 px-5 py-5 border-b border-gray-100">
          <Link href="/" className="w-8 h-8 rounded-full hover:bg-gray-100 flex items-center justify-center text-gray-500 transition" title="Retour à l'accueil">
            <i className="fa-solid fa-chevron-left text-xs"></i>
          </Link>
          <EnTete />
          <RoleBadge role="recruteur" />
        </div>
        <nav className="flex-1 px-3 py-5 overflow-y-auto" aria-label="Espace recruteur">
          <Sections {...proprietes} />
        </nav>
        <PiedCompte email={email} />
      </aside>

      <button
        type="button"
        onClick={() => setTiroirOuvert(true)}
        aria-label="Ouvrir le menu"
        className="md:hidden fixed top-4 left-4 z-40 w-10 h-10 rounded-full bg-white border border-gray-200 shadow-md flex items-center justify-center text-gray-700 cursor-pointer"
      >
        <i className="fa-solid fa-bars"></i>
      </button>

      {tiroirOuvert && (
        <div className="md:hidden fixed inset-0 z-[200] flex">
          <div className="absolute inset-0 bg-black/40" onClick={() => setTiroirOuvert(false)} />
          <div className="relative w-72 max-w-[85vw] h-full bg-white flex flex-col shadow-2xl">
            <div className="flex items-center justify-between px-5 py-5 border-b border-gray-100">
              <div className="flex items-center gap-2 min-w-0">
                <EnTete onNavigate={() => setTiroirOuvert(false)} />
                <RoleBadge role="recruteur" />
              </div>
              <button
                type="button"
                onClick={() => setTiroirOuvert(false)}
                aria-label="Fermer le menu"
                className="w-8 h-8 rounded-full hover:bg-gray-100 flex items-center justify-center text-gray-500 transition cursor-pointer"
              >
                <i className="fa-solid fa-xmark text-sm"></i>
              </button>
            </div>
            <nav className="flex-1 px-3 py-5 overflow-y-auto" aria-label="Espace recruteur">
              <Sections {...proprietes} apresChoix={() => setTiroirOuvert(false)} />
            </nav>
            <PiedCompte email={email} />
          </div>
        </div>
      )}
    </>
  );
}
