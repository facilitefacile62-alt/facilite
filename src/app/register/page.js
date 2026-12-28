"use client";
/* eslint-disable @next/next/no-img-element */

import { autorisationOauthPossible } from "@/lib/autorisationOauth";
import { APPLE_WEB_ACTIF } from "@/lib/appleWeb";
import { useState, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase";
import PhoneAuthForm from "@/components/PhoneAuthForm";
import { useConnexionTelephoneOuverte } from "@/lib/connexionTelephoneInterrupteur";
import PhoneSignupEmailPrompt from "@/components/PhoneSignupEmailPrompt";

// L'onglet Téléphone est commandé par l'interrupteur feat_connexion_telephone (même que la connexion, login/page.js) : FERMÉ par défaut et en cas de doute.

function RegisterForm() {
  const [nom, setNom] = useState("");
  const [prenom, setPrenom] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [honeypot, setHoneypot] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [erreurOauth, setErreurOauth] = useState(""); // erreur de Google/Apple, affichée sous les boutons du haut
  const [isLoading, setIsLoading] = useState(false);
  const [oauthLoading, setOauthLoading] = useState(false);
  // Onglet Email / Téléphone (masqué tant que PHONE_SIGNUP_ENABLED est
  // false) et étape post-inscription téléphone : 'formulaire' (saisie
  // numéro + code) puis 'email_prompt' si le compte créé n'a pas d'e-mail
  // (voir PhoneAuthForm mode="signup" onNeedsEmail).
  const [authMethod, setAuthMethod] = useState("email");
  const PHONE_SIGNUP_ENABLED = useConnexionTelephoneOuverte();
  const [phoneSignupStep, setPhoneSignupStep] = useState("formulaire");
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectUrl = searchParams.get("redirect") || "/";

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMessage("");

    if (password !== confirmPassword) {
      setErrorMessage("Les mots de passe ne correspondent pas.");
      return;
    }

    if (password.length < 6) {
      setErrorMessage("Le mot de passe doit contenir au moins 6 caractères.");
      return;
    }

    // Un seul champ full_name est transmis à Supabase (voir
    // /api/auth/register et le déclencheur handle_new_user) : Nom/Prénom
    // ne sont qu'une meilleure saisie côté écran, pas un nouveau schéma.
    const fullName = `${prenom.trim()} ${nom.trim()}`.trim();

    if (honeypot) {
      setIsLoading(true);
      setTimeout(() => {
        setIsLoading(false);
        router.push(`/verifiez-votre-email?email=${encodeURIComponent(email.trim())}`); // Bot: même parcours, sans le tromper sur l'issue
      }, 1500);
      return;
    }

    setIsLoading(true);

    try {
      const redirectOrigin = typeof window !== "undefined" && window.location.origin.includes("ffacilite.com")
        ? "https://ffacilite.com"
        : (typeof window !== "undefined" ? window.location.origin : "https://ffacilite.com");
      const safeRedirect = redirectUrl.startsWith("/") ? redirectUrl : "/";
      // Nouveau parcours post-inscription (12/09/2026) : le lien de
      // confirmation d'e-mail amène désormais sur /bienvenue (choix
      // Facilité / Facilité Business) plutôt que directement sur la
      // destination finale — celle-ci n'est que reportée, jamais perdue
      // (portée dans ?redirect=, lue et transmise de page en page jusqu'au
      // bout du parcours). Inchangé pour /auth/callback lui-même (ce
      // fichier honore "next" tel quel, qu'il pointe vers /bienvenue ou
      // ailleurs) et pour l'inscription Google (handleOAuthSignUp
      // ci-dessous, non concernée par ce point).
      const nextApresConfirmation = `/bienvenue?redirect=${encodeURIComponent(safeRedirect)}`;

      // Passe par /api/auth/register au lieu d'appeler Supabase directement.
      // C'est ce détour qui rend Vercel BotID opérant : le challenge est
      // attaché aux requêtes vers nos propres chemins (déclarés dans
      // instrumentation-client.js) et vérifié côté serveur. Un appel direct
      // à supabase.auth.signUp() partait vers *.supabase.co sans traverser
      // l'application, donc sans aucune vérification possible.
      const reponse = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          password,
          fullName,
          emailRedirectTo: `${redirectOrigin}/auth/callback?next=${encodeURIComponent(nextApresConfirmation)}`,
        }),
      });
      const resultat = await reponse.json().catch(() => ({}));

      if (!reponse.ok) {
        setIsLoading(false);
        setErrorMessage(resultat?.error || "Erreur lors de la création du compte.");
        return;
      }

      // L'upsert du profil qui suivait ici a été retiré : le déclencheur
      // on_auth_user_created (handle_new_user) crée déjà la ligne à partir
      // de raw_user_meta_data, où full_name est transmis. L'appel client ne
      // pouvait de toute façon pas aboutir — sans session confirmée, la
      // policy « Insertion de son propre profil » (auth.uid() = id) le
      // refusait en silence.

      // Nouvelle page dédiée plutôt qu'un message inline : la connexion
      // exige un e-mail confirmé (voir "Email not confirmed" dans
      // login/page.js), donc renvoyer vers /login ici reviendrait à faire
      // remplir le formulaire de connexion pour se faire rejeter.
      const params = new URLSearchParams({ email: email.trim() });
      if (redirectUrl && redirectUrl !== "/") params.set("redirect", redirectUrl);
      router.push(`/verifiez-votre-email?${params.toString()}`);
    } catch (err) {
      setIsLoading(false);
      setErrorMessage("Une erreur imprévue est survenue.");
    }
  };

  const handleOAuthSignUp = async (provider) => {
    if (oauthLoading) return;
    setErreurOauth("");
    setOauthLoading(true);
    try {
      const safeRedirect = redirectUrl.startsWith("/") ? redirectUrl : "/";
      // /auth/callback échange le code CÔTÉ SERVEUR puis envoie vers /bienvenue (choix Facilité / Facilité Business)
      // uniquement si le compte vient d'être créé ; un compte déjà existant va directement à sa destination.
      const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(safeRedirect)}`;
      if (provider === "apple") {
        // Apple : on prépare l'adresse SANS partir, on vérifie qu'elle répond (sinon le navigateur tomberait sur une page JSON brute), puis on y va.
        const { data, error: erreurApple } = await supabase.auth.signInWithOAuth({ provider, options: { redirectTo, skipBrowserRedirect: true } });
        if (erreurApple) throw erreurApple;
        if (data?.url && (await autorisationOauthPossible(data.url)) === false) {
          setErreurOauth("L'inscription avec Apple n'est pas encore disponible. Utilisez Google ou votre e-mail.");
          setOauthLoading(false);
          return;
        }
        if (data?.url) window.location.assign(data.url);
        return;
      }
      const { error } = await supabase.auth.signInWithOAuth({
        provider: provider,
        options: { redirectTo },
      });
      if (error) throw error;
    } catch (err) {
      setErreurOauth(`Erreur lors de l'inscription via ${provider}`);
      setOauthLoading(false);
    }
  };

  // Fin du flux d'inscription téléphone (e-mail ajouté ou "Plus tard") —
  // même destination finale que le flux e-mail (?redirect= prioritaire sur
  // redirectUrl), mais désormais reportée derrière /bienvenue (choix
  // Facilité / Facilité Business, voir plus haut).
  const terminerInscriptionTelephone = () => {
    const searchRedirect = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("redirect") : null;
    const cible = searchRedirect || redirectUrl || "/";
    router.push(`/bienvenue?redirect=${encodeURIComponent(cible)}`);
  };

  return (
    <div className="min-h-[calc(100dvh-60px)] bg-[#FAF6F1]/50 font-sans flex flex-col justify-start items-center pt-4 sm:pt-6 pb-8 px-3 sm:px-4 relative select-none">
      {/* Conteneur Principal / Carte d'Inscription */}
      <main className="w-full max-w-md px-2 py-4 z-10">
        <div className="bg-white rounded-3xl p-6 sm:p-8 shadow-xl border border-gray-100 backdrop-blur-xs transition-all duration-300">
          
          {/* Logo officiel du site au-dessus du formulaire */}
          <div className="flex justify-center mb-4">
            <Link href="/" className="cursor-pointer hover:opacity-85 transition" title="Retour à l'accueil Facilité">
              <img src="/logo.jpeg" alt="Logo Facilité" className="w-12 h-12 rounded-full object-cover shadow-md border-2 border-white ring-2 ring-gray-100" />
            </Link>
          </div>

          {/* Titre & Sous-titre */}
          <div className="text-center mb-6">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-gray-900 tracking-tight mb-1">
              Inscription
            </h1>
            <p className="text-xs sm:text-sm font-medium text-gray-500">
              Créez votre compte pour commencer.
            </p>
          </div>

          {/* Bannière d'incitation quand l'utilisateur vient d'une redirection */}
          {redirectUrl && redirectUrl !== "/" && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3.5 mb-6 flex items-start gap-2.5 text-xs text-emerald-900 font-bold animate-fade-in shadow-2xs">
              <i className="fa-solid fa-sparkles text-emerald-600 text-sm mt-0.5 flex-shrink-0"></i>
              <div>
                <p className="font-black text-emerald-950">Créez votre compte gratuit en 30 secondes</p>
                <p className="text-[11px] text-emerald-800 font-normal mt-0.5">Pour accéder à toutes les offres d&apos;emploi et postuler directement sur Facilité.</p>
              </div>
            </div>
          )}

          {/* Connexion rapide : Google et Apple en haut (comme sur la page de connexion), visibles sans défiler, quel que soit l'onglet. */}
          <div className="space-y-3 mb-1">
            {/* Bouton Google */}
            <button
              type="button"
              onClick={() => handleOAuthSignUp("google")}
              disabled={oauthLoading}
              className="w-full py-3 px-4 bg-white border border-gray-200 hover:border-gray-300 hover:bg-gray-50 text-gray-800 font-bold text-sm rounded-xl transition flex items-center justify-center space-x-2.5 shadow-xs cursor-pointer disabled:opacity-60"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.24v3.15C3.26 21.39 7.37 24 12 24z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.24C.45 8.15 0 9.99 0 12s.45 3.85 1.24 5.42l4.04-3.15z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.37 0 3.26 2.61 1.24 6.58l4.04 3.15c.95-2.83 3.6-4.98 6.72-4.98z"
                />
              </svg>
              <span>{oauthLoading ? "Redirection..." : "Continuer avec Google"}</span>
            </button>
            {/* Bouton Apple — même route /auth/callback que Google ; le fournisseur doit être activé dans Supabase. */}
            {APPLE_WEB_ACTIF && (
              <button
                type="button"
                onClick={() => handleOAuthSignUp("apple")}
                disabled={oauthLoading}
                className="w-full py-3 px-4 bg-black border border-black hover:bg-gray-900 text-white font-bold text-sm rounded-xl transition flex items-center justify-center space-x-2.5 shadow-xs cursor-pointer disabled:opacity-60"
              >
                <i className="fa-brands fa-apple text-base leading-none" aria-hidden="true"></i>
                <span>{oauthLoading ? "Redirection..." : "Continuer avec Apple"}</span>
              </button>
            )}
  {erreurOauth && (
    <p role="alert" className="text-xs font-semibold text-red-500 bg-red-50 p-2.5 rounded-lg border border-red-100">
      ⚠️ {erreurOauth}
    </p>
  )}
          </div>

          {/* Séparateur OU */}
          <div className="relative flex items-center justify-center my-5">
            <div className="absolute inset-x-0 border-t border-gray-200"></div>
            <span className="bg-white px-3 text-[11px] font-bold text-gray-600 uppercase tracking-wider relative z-10">
              OU
            </span>
          </div>

          {/* Onglets E-mail / Téléphone — Téléphone masqué tant que Twilio
              est fermé (interrupteur feat_connexion_telephone) */}
          {PHONE_SIGNUP_ENABLED && (
            <div className="flex bg-gray-100 rounded-xl p-1 mb-4" role="tablist" aria-label="Méthode d'inscription">
              <button
                type="button"
                role="tab"
                aria-selected={authMethod === "email"}
                onClick={() => setAuthMethod("email")}
                className={`flex-1 py-2 rounded-lg text-xs font-bold transition cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-900/40 ${
                  authMethod === "email" ? "bg-white text-gray-900 shadow-xs" : "text-gray-500 hover:text-gray-700"
                }`}
              >
                E-mail
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={authMethod === "phone"}
                onClick={() => setAuthMethod("phone")}
                className={`flex-1 py-2 rounded-lg text-xs font-bold transition cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-900/40 ${
                  authMethod === "phone" ? "bg-white text-gray-900 shadow-xs" : "text-gray-500 hover:text-gray-700"
                }`}
              >
                Téléphone
              </button>
            </div>
          )}

          {PHONE_SIGNUP_ENABLED && authMethod === "phone" ? (
            <div className="space-y-2.5">
              {phoneSignupStep === "formulaire" ? (
                <>
                  <p className="text-[11px] text-gray-500 font-medium text-center">
                    Un code de vérification sera envoyé par SMS. Déjà un compte ?{" "}
                    <Link href="/login" className="font-bold text-gray-900 hover:underline">
                      Connectez-vous
                    </Link>
                    .
                  </p>
                  <PhoneAuthForm
                    mode="signup"
                    onSuccessRedirect={`/bienvenue?redirect=${encodeURIComponent(redirectUrl || "/")}`}
                    onNeedsEmail={() => setPhoneSignupStep("email_prompt")}
                  />
                </>
              ) : (
                <PhoneSignupEmailPrompt onDone={terminerInscriptionTelephone} onSkip={terminerInscriptionTelephone} />
              )}
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <input
                type="text"
                name="website"
                aria-hidden="true"
                aria-label="Laisser ce champ vide"
                value={honeypot}
                onChange={(e) => setHoneypot(e.target.value)}
                style={{ position: 'absolute', opacity: 0, height: 0, width: 0, zIndex: -1 }}
                tabIndex={-1}
                autoComplete="off"
              />

              {/* Champs Nom / Prénom, côte à côte */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="reg-nom" className="block text-xs font-bold text-gray-700 mb-1.5">
                    Nom
                  </label>
                  <input
                  id="reg-nom"
                  autoComplete="family-name"
                    type="text"
                    value={nom}
                    onChange={(e) => setNom(e.target.value)}
                    required
                    placeholder="Votre nom"
                    className="w-full px-4 py-3 bg-white border border-gray-300 rounded-xl text-sm font-medium placeholder-gray-400 focus:outline-none focus:border-gray-900 focus:ring-1 focus:ring-gray-900 transition"
                  />
                </div>
                <div>
                  <label htmlFor="reg-prenom" className="block text-xs font-bold text-gray-700 mb-1.5">
                    Prénom
                  </label>
                  <input
                  id="reg-prenom"
                  autoComplete="given-name"
                    type="text"
                    value={prenom}
                    onChange={(e) => setPrenom(e.target.value)}
                    required
                    placeholder="Votre prénom"
                    className="w-full px-4 py-3 bg-white border border-gray-300 rounded-xl text-sm font-medium placeholder-gray-400 focus:outline-none focus:border-gray-900 focus:ring-1 focus:ring-gray-900 transition"
                  />
                </div>
              </div>

              {/* Champ Email */}
              <div>
                <label htmlFor="reg-email" className="block text-xs font-bold text-gray-700 mb-1.5">
                  Adresse e-mail
                </label>
                <input
                  id="reg-email"
                  autoComplete="email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  placeholder="nom@exemple.com"
                  className="w-full px-4 py-3 bg-white border border-gray-300 rounded-xl text-sm font-medium placeholder-gray-400 focus:outline-none focus:border-gray-900 focus:ring-1 focus:ring-gray-900 transition"
                />
              </div>

              {/* Champ Mot de Passe */}
              <div>
                <label htmlFor="reg-password" className="block text-xs font-bold text-gray-700 mb-1.5">
                  Mot de passe
                </label>
                <div className="relative">
                  <input
                  id="reg-password"
                  autoComplete="new-password"
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    placeholder="Créez un mot de passe"
                    className="w-full pl-4 pr-10 py-3 bg-white border border-gray-300 rounded-xl text-sm font-medium placeholder-gray-400 focus:outline-none focus:border-gray-900 focus:ring-1 focus:ring-gray-900 transition"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"}
                    className="absolute inset-y-0 right-0 w-11 flex items-center justify-center text-gray-600 hover:text-gray-900 cursor-pointer"
                  >
                    <i className={`fa-solid ${showPassword ? "fa-eye-slash" : "fa-eye"} text-xs`}></i>
                  </button>
                </div>
              </div>

              {/* Champ Confirmation Mot de Passe */}
              <div>
                <label htmlFor="reg-confirm-password" className="block text-xs font-bold text-gray-700 mb-1.5">
                  Confirmer le mot de passe
                </label>
                <input
                  id="reg-confirm-password"
                  autoComplete="new-password"
                  type={showPassword ? "text" : "password"}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  placeholder="Confirmez votre mot de passe"
                  className="w-full px-4 py-3 bg-white border border-gray-300 rounded-xl text-sm font-medium placeholder-gray-400 focus:outline-none focus:border-gray-900 focus:ring-1 focus:ring-gray-900 transition"
                />
              </div>

              {errorMessage && (
                <p className="text-xs font-semibold text-red-500 bg-red-50 p-2.5 rounded-lg border border-red-100 mt-2">
                  ⚠️ {errorMessage}
                </p>
              )}

              {/* Bouton de Soumission Principal */}
              <button
                type="submit"
                disabled={isLoading}
                className="w-full py-3.5 px-4 bg-[#10E688] hover:bg-[#0ed37c] text-gray-900 font-extrabold text-sm rounded-2xl shadow-md hover:shadow-lg transition-all duration-200 active:scale-[0.99] cursor-pointer flex items-center justify-center space-x-2 mt-4"
              >
                {isLoading ? (
                  <span className="inline-block w-4 h-4 border-2 border-gray-900 border-t-transparent rounded-full animate-spin"></span>
                ) : (
                  <span>Créer mon compte</span>
                )}
              </button>

              {/* Redirection Log in */}
              <div className="text-center pt-2">
                <p className="text-xs text-gray-500 font-medium">
                  Vous avez déjà un compte ?{" "}
                  <Link
                    href={`/login${redirectUrl && redirectUrl !== "/" ? `?redirect=${encodeURIComponent(redirectUrl)}` : ""}`}
                    className="font-extrabold text-gray-900 hover:underline cursor-pointer"
                  >
                    Se connecter
                  </Link>
                </p>
              </div>
            </form>
          )}
        </div>
      </main>

      {/* Footer minimaliste */}
      <footer className="w-full text-center py-4 text-xs font-semibold text-gray-600 z-10">
        © 2026 Facilité. Tous droits réservés.
      </footer>
    </div>
  );
}

export default function RegisterPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#FAF6F1] flex items-center justify-center"><i className="fa-solid fa-circle-notch fa-spin text-2xl text-emerald-600"></i></div>}>
      <RegisterForm />
    </Suspense>
  );
}
