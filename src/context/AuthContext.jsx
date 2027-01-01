"use client";

import { createContext, useContext, useEffect, useState, useCallback } from "react";
import { supabase, getSignedAvatarUrl, getSignedCoverUrl } from "@/lib/supabase";
import { finaliserCandidaturesEnAttente } from "@/lib/candidatureIntentions";
import { oublierApercusWord } from "@/lib/vignetteWord";

// Fréquentation réelle du site web (page admin /admin/sessions, voir
// 20260926050000_presence_heartbeats.sql) : un battement toutes les 60s
// tant que l'onglet est visible, agrégé côté SQL en "sessions" (voir la
// fonction admin_lister_sessions_du_jour). Ce fichier est le point de
// montage racine le plus naturel : déjà monté une seule fois pour toute
// l'app, déjà au courant de `user`.
const PRESENCE_HEARTBEAT_INTERVAL_MS = 60 * 1000;

const AuthContext = createContext({
  session: null,
  user: null,
  profile: null,
  role: "visitor",
  isAdmin: false,
  isRecruiter: false,
  loading: true,
  refreshProfile: async () => {},
  signOut: async () => {},
});

/**
 * Provider Centralisé d'Authentification (AuthContext)
 * - Charge la session, le rôle et le profil UNE SEULE FOIS au montage racine.
 * - Écoute onAuthStateChange et synchronise le profil en temps réel (Realtime).
 * - Élimine les requêtes redondantes dans les 21 pages de l'application.
 */
export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [role, setRole] = useState("visitor");
  const [loading, setLoading] = useState(true);

  const fetchUserData = useCallback(async (currentSession) => {
    if (!currentSession?.user) {
      setSession(null);
      setUser(null);
      setProfile(null);
      setRole("visitor");
      setLoading(false);
      try {
        localStorage.removeItem("FACILITE_CACHED_PROFILE_V1");
        localStorage.removeItem("FACILITE_CACHED_ROLE_V1");
      } catch {}
      return;
    }

    const currentUser = currentSession.user;
    setSession(currentSession);
    setUser(currentUser);

    // Finalisation best-effort des candidatures mises en attente faute
    // d'email confirmé (règle métier du 2026-09-12, voir
    // src/lib/candidatureIntentions.js et la migration
    // 20260912030000_candidature_email_obligatoire.sql). Ne fait jamais rien
    // tant que l'email n'est pas confirmé — appelée à chaque connexion/
    // rafraîchissement de session, sur n'importe quel appareil, pour
    // couvrir le cas où le lien de confirmation s'ouvre ailleurs que sur
    // l'appareil d'origine. Jamais attendue : ne doit jamais retarder le
    // chargement du profil.
    if (currentUser.email_confirmed_at) {
      finaliserCandidaturesEnAttente().catch((err) => {
        console.warn("Finalisation des candidatures en attente échouée :", err.message);
      });
    }

    try {
      const [profileRes, roleRes] = await Promise.all([
        supabase
          .from("profiles")
          .select("*")
          .eq("id", currentUser.id)
          .maybeSingle(),
        supabase
          .from("user_roles")
          .select("role, status")
          .eq("user_id", currentUser.id)
          .maybeSingle(),
      ]);

      const profileData = profileRes.data;
      const roleData = roleRes.data;

      // Détermination sécurisée du rôle avec invariant admin
      let userRole = roleData?.role || "user";
      if (currentUser.email === "facilitefacile62@gmail.com") {
        userRole = "admin";
      }
      setRole(userRole);

      if (profileData) {
        const [avatarUrl, coverUrl] = await Promise.all([
          getSignedAvatarUrl(profileData.avatar_url),
          getSignedCoverUrl(profileData.cover_url),
        ]);

        const validAvatarUrl =
          avatarUrl ||
          (profileData.avatar_url?.startsWith("http") ||
          profileData.avatar_url?.startsWith("data:") ||
          profileData.avatar_url?.startsWith("/")
            ? profileData.avatar_url
            : "/logo.jpeg");

        const validCoverUrl =
          coverUrl ||
          (profileData.cover_url?.startsWith("http") ||
          profileData.cover_url?.startsWith("data:") ||
          profileData.cover_url?.startsWith("/")
            ? profileData.cover_url
            : null);

        const fullProfile = {
          ...profileData,
          avatar_url: validAvatarUrl,
          cover_url: validCoverUrl,
        };
        setProfile(fullProfile);
        try {
          localStorage.setItem("FACILITE_CACHED_PROFILE_V1", JSON.stringify(fullProfile));
          localStorage.setItem("FACILITE_CACHED_ROLE_V1", userRole);
        } catch {}
      } else {
        const fallbackProfile = {
          id: currentUser.id,
          full_name: currentUser.user_metadata?.full_name || currentUser.email?.split("@")[0] || "Utilisateur",
          avatar_url: currentUser.user_metadata?.avatar_url || "/logo.jpeg",
          bio: "",
          badges: [],
        };
        setProfile(fallbackProfile);
        try {
          localStorage.setItem("FACILITE_CACHED_PROFILE_V1", JSON.stringify(fallbackProfile));
          localStorage.setItem("FACILITE_CACHED_ROLE_V1", userRole);
        } catch {}
      }
    } catch (err) {
      console.error("Erreur AuthContext fetchUserData:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let mounted = true;

    // 0. Hydratation instantanée côté client après montage (élimine l'erreur 418)
    try {
      const cached = localStorage.getItem("FACILITE_CACHED_PROFILE_V1");
      const cachedRole = localStorage.getItem("FACILITE_CACHED_ROLE_V1");
      if (cached && mounted) {
        setProfile(JSON.parse(cached));
      }
      if (cachedRole && mounted) {
        setRole(cachedRole);
      }
    } catch {}

    // 1. Chargement initial unique au démarrage
    supabase.auth.getSession().then(({ data: { session: initialSession } }) => {
      if (mounted) {
        fetchUserData(initialSession);
      }
    });

    // 2. Écoute unique des changements d'authentification
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, newSession) => {
      // Les débuts de documents gardés dans ce navigateur (aperçu des Word) sont effacés à la déconnexion.
      if (event === "SIGNED_OUT") oublierApercusWord();
      if (mounted) {
        fetchUserData(newSession);
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [fetchUserData]);

  // Synchronisation Realtime sur les changements de `profiles` et `user_roles`
  useEffect(() => {
    if (!user?.id) return;

    const channel = supabase
      .channel(`auth-context-sync-${user.id}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "profiles", filter: `id=eq.${user.id}` },
        () => {
          if (session) fetchUserData(session);
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "user_roles", filter: `user_id=eq.${user.id}` },
        () => {
          if (session) fetchUserData(session);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user?.id, session, fetchUserData]);

  // Battement de présence (site web uniquement — voir commentaire en tête
  // de fichier). N'envoie rien pour un visiteur non connecté, et seulement
  // quand l'onglet est réellement visible pour ne pas gonfler le temps
  // affiché avec un onglet oublié en arrière-plan.
  useEffect(() => {
    if (!user?.id || typeof document === "undefined") return;

    const envoyerHeartbeat = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        await supabase.rpc("enregistrer_presence_heartbeat");
      } catch {}
    };

    envoyerHeartbeat();
    const intervalId = setInterval(envoyerHeartbeat, PRESENCE_HEARTBEAT_INTERVAL_MS);
    document.addEventListener("visibilitychange", envoyerHeartbeat);

    return () => {
      clearInterval(intervalId);
      document.removeEventListener("visibilitychange", envoyerHeartbeat);
    };
  }, [user?.id]);

  const refreshProfile = useCallback(async () => {
    if (session) {
      await fetchUserData(session);
    }
  }, [session, fetchUserData]);

  const signOut = useCallback(async () => {
    try {
      await supabase.auth.signOut();
    } catch (e) {
      console.error("Erreur déconnexion:", e);
    } finally {
      if (typeof window !== "undefined") {
        localStorage.clear();
        sessionStorage.clear();
        window.location.replace("/login");
      }
    }
  }, []);

  const isAdmin = role === "admin" || user?.email === "facilitefacile62@gmail.com";
  const isRecruiter =
    role === "recruiter" ||
    (Array.isArray(profile?.badges) && profile.badges.includes("verified_recruiter"));

  return (
    <AuthContext.Provider
      value={{
        session,
        user,
        profile,
        role,
        isAdmin,
        isRecruiter,
        loading,
        refreshProfile,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth doit être utilisé au sein d'un AuthProvider");
  }
  return context;
}
