/**
 * Registre des prestataires qui reçoivent réellement des données via le site (et l'application, qui appelle les mêmes routes).
 *
 * Source UNIQUE de la liste affichée par /confidentialite (section 8) ET du test tests/unit/confidentialite-fournisseurs.spec.js, qui compare cette liste
 * avec ce que le code appelle vraiment : une clé d'API, un nom d'hôte ou un paquet absent d'ici fait échouer le test, et une entrée sans trace dans le code
 * aussi. Ajouter un service = l'ajouter ICI (et la page se met à jour toute seule).
 *
 * Champs :
 *  - nom, role, detail : le texte montré à l'utilisateur (français simple, ce qui part vraiment chez le prestataire).
 *  - pays : pays du siège de la société. hebergement : où les données sont traitées, quand le code ou la configuration le prouvent (sinon absent).
 *  - paysAConfirmer : le pays de la société n'a pas pu être établi (code, configuration, documentation officielle) ; la page l'écrit tel quel (« à confirmer »).
 *  - hebergementAConfirmer : la société est connue, mais le lieu où les données sont stockées dépend d'un réglage de notre compte (région choisie à la création) et ne
 *    se lit ni dans le code ni dans la documentation : à vérifier dans le tableau de bord du service. Établi le 11/12/2026 d'après la documentation officielle de chaque service.
 *  - sansDeepseek : ce que la page dit À LA PLACE quand l'interrupteur IA_CANDIDATS_SANS_DEEPSEEK est ouvert (src/lib/iaCandidats.js) : champs remplacés (role, detail),
 *    ou { masque: true } si le prestataire ne reçoit alors plus aucune donnée. La page suit l'interrupteur toute seule (src/lib/confidentialiteIA.js).
 *  - ia : prestataire d'intelligence artificielle (regroupés dans la section 8 ; c'est l'ordre d'appel du code qui fait « principal » ou « secours »).
 *  - equipeSeulement : outil réservé à l'équipe, qui ne reçoit aucune donnée de candidat ni d'utilisateur.
 *  - hotes / cles / traces : ce que le test cherche dans le code. hotes = noms d'hôtes (fin de nom acceptée), cles = noms de variables d'environnement
 *    (jamais leurs valeurs), traces = autres textes (paquet npm, fichier de configuration).
 */
export const FOURNISSEURS = [
  {
    id: "supabase",
    nom: "Supabase",
    role: "Hébergement des données",
    pays: "États-Unis (société)",
    hebergement: "Irlande (Union européenne)",
    detail: "Authentification, base de données et stockage des fichiers. Reçoit le profil, les CV et les messages.",
    hotes: ["supabase.co"],
    cles: ["SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SERVICE_KEY", "SUPABASE_ANON_KEY", "NEXT_PUBLIC_SUPABASE_ANON_KEY"],
    traces: ["@supabase/supabase-js"],
  },
  {
    id: "vercel",
    nom: "Vercel",
    role: "Hébergement de l'application",
    pays: "États-Unis (société)",
    hebergement: "Irlande (Union européenne) pour l'exécution des fonctions",
    detail: "Exécution des pages et des fonctions serveur, journaux techniques de requêtes.",
    traces: ["botid", '"dub1"'],
  },
  {
    id: "clarity",
    nom: "Microsoft Clarity",
    role: "Analyse d'audience",
    pays: "États-Unis (Microsoft)",
    detail: "Enregistre les interactions et rejoue les sessions de navigation pour comprendre les difficultés d'usage.",
    hotes: ["www.clarity.ms"],
  },
  {
    id: "plausible",
    nom: "Plausible",
    role: "Mesure d'audience",
    pays: "Estonie (Union européenne)",
    hebergement: "Union européenne",
    detail: "Statistiques de fréquentation, sans cookie ni identifiant persistant.",
    hotes: ["plausible.io"],
  },
  {
    id: "sentry",
    nom: "Sentry",
    role: "Rapports d'erreur",
    pays: "États-Unis (Functional Software, Inc., San Francisco)",
    hebergement: "États-Unis (Iowa) ou Union européenne (Francfort), selon la région choisie pour notre compte",
    hebergementAConfirmer: true,
    detail: "Reçoit les erreurs techniques. Les champs sensibles sont retirés avant envoi. Région de stockage de notre compte : à confirmer.",
    cles: ["NEXT_PUBLIC_SENTRY_DSN", "SENTRY_DSN"],
    traces: ["@sentry/nextjs"],
  },
  {
    id: "deepseek",
    nom: "DeepSeek",
    role: "Traitement par intelligence artificielle — fournisseur principal pour le texte des CV",
    pays: "Chine",
    hebergement: "Chine : les données envoyées y sont traitées et conservées, et la loi chinoise s'y applique (politique de confidentialité de DeepSeek)",
    detail:
      "Principal destinataire pour : l'import de CV (structuration du texte), le diagnostic de CV, l'amélioration de texte de CV, la mise en correspondance des profils pour les recruteurs (matching), le remplissage automatique du créateur de CV, l'assistant « magique », le classement des documents du profil, l'optimisation des annonces Marketplace et l'assistant vocal (la question que vous lui posez lui est envoyée). Il reçoit le texte de votre CV : nom, coordonnées (e-mail, téléphone, adresse) et parcours.",
    sansDeepseek: {
      role: "Traitement par intelligence artificielle — uniquement des tâches sans donnée de candidat",
      detail:
        "Reçoit seulement le titre, la description, la catégorie et la localisation (quartier, ville) d'une annonce de la Marketplace à optimiser, et la question posée à l'assistant vocal. Les CV, profils, coordonnées et candidatures ne lui sont jamais envoyés.",
    },
    ia: true,
    hotes: ["api.deepseek.com"],
    cles: ["DEEPSEEK_API_KEY"],
  },
  {
    id: "gemini",
    nom: "Google (Gemini)",
    role: "Traitement par intelligence artificielle",
    pays: "États-Unis (Google)",
    hebergement: "Traitement possible dans tout pays où Google exploite des serveurs",
    detail:
      "Lecture des CV envoyés en photo ou en PDF scanné, lecture des pièces d'identité (nom, prénom et quartier seulement, sans conservation), lecture des affiches d'offres, extraction d'adresses e-mail, assistant de discussion, analyse de la banque de CV et calcul des recommandations. Sert aussi de repli pour le diagnostic de CV, le classement des documents, le remplissage automatique du créateur de CV et l'assistant « magique ». Offre payante : Google n'utilise pas ces données pour améliorer ses produits ; il en garde des journaux pendant une durée limitée pour détecter les abus.",
    sansDeepseek: {
      role: "Traitement par intelligence artificielle — seul destinataire des données de candidats",
      detail:
        "Reçoit toutes les données de candidats traitées par l'intelligence artificielle : import de CV (texte, photo ou PDF scanné), diagnostic de CV, amélioration de texte, remplissage automatique du créateur de CV, assistant « magique », classement des documents du profil et mise en correspondance des profils pour les recruteurs (nom, ville, compétences et extrait de CV des profils proposés). Lit aussi les pièces d'identité (nom, prénom et quartier seulement, sans conservation), les affiches d'offres et les adresses e-mail à extraire, et alimente l'assistant de discussion, l'analyse de la banque de CV et le calcul des recommandations. Si Google ne répond pas, la fonction affiche un message d'indisponibilité ou un résultat simplifié obtenu sans intelligence artificielle : les données ne sont envoyées à aucun autre prestataire à la place. Offre payante : Google n'utilise pas ces données pour améliorer ses produits ; il en garde des journaux pendant une durée limitée pour détecter les abus.",
    },
    ia: true,
    hotes: ["generativelanguage.googleapis.com"],
    cles: ["GEMINI_API_KEY", "GOOGLE_API_KEY", "GOOGLE_GENAI_API_KEY"],
    traces: ["@google/generative-ai"],
  },
  {
    id: "groq",
    nom: "Groq",
    role: "Traitement par intelligence artificielle",
    pays: "États-Unis",
    detail:
      "Secours pour l'import de CV et le diagnostic de CV : il reçoit le texte du CV seulement quand DeepSeek ne répond pas (pour le diagnostic, le modèle utilisé y est aujourd'hui indisponible : la demande part quand même).",
    sansDeepseek: { masque: true },
    ia: true,
    hotes: ["api.groq.com"],
    cles: ["GROQ_API_KEY"],
  },
  {
    id: "openai",
    nom: "OpenAI",
    role: "Traitement par intelligence artificielle",
    pays: "États-Unis",
    detail: "Uniquement la recherche d'un produit par photo sur la Marketplace (repli quand Google ne répond pas). Cette fonction est actuellement fermée. Aucun CV ni document n'est envoyé à OpenAI.",
    ia: true,
    cles: ["OPENAI_API_KEY"],
  },
  {
    id: "kpay",
    nom: "KPay",
    role: "Paiement",
    pays: "",
    paysAConfirmer: true,
    detail: "Encaissement des commandes (Wave, Orange Money…). Vos coordonnées bancaires sont saisies chez lui et ne transitent jamais par Facilité.",
    hotes: ["kpay.site"],
    cles: ["KPAY_SECRET_KEY", "KPAY_WEBHOOK_SECRET", "NEXT_PUBLIC_KPAY_PUBLIC_KEY"],
  },
  {
    id: "paydunya",
    nom: "PayDunya",
    role: "Paiement",
    pays: "Sénégal",
    detail: "Encaissement des commandes. Vos coordonnées bancaires sont saisies chez lui et ne transitent jamais par Facilité.",
    hotes: ["paydunya.com"],
    cles: ["PAYDUNYA_MASTER_KEY", "PAYDUNYA_PRIVATE_KEY", "PAYDUNYA_TOKEN"],
  },
  {
    id: "orange-money",
    nom: "Orange Money (Orange Sonatel)",
    role: "Paiement",
    pays: "Sénégal",
    detail:
      "Intégration directe (contrairement à Wave, qui passe par le paiement hébergé de KPay/PayDunya) pour la formation de rédaction de CV et l'achat de jetons. Vos coordonnées de paiement sont saisies chez eux et ne transitent jamais par Facilité.",
    hotes: ["orange-sonatel.com"],
    cles: ["ORANGE_MONEY_API_KEY", "ORANGE_MONEY_CLIENT_ID", "ORANGE_MONEY_CLIENT_SECRET", "ORANGE_MONEY_CALLBACK_SECRET", "ORANGE_MONEY_WEBHOOK_SECRET"],
  },
  {
    id: "orange-sms",
    nom: "Orange (API SMS)",
    role: "Envoi des codes par SMS",
    pays: "Sénégal (Sonatel Mobiles, via la plateforme Orange Developer)",
    hebergementAConfirmer: true,
    detail: "Quand vous vous connectez avec votre numéro de téléphone, ce numéro et le code à six chiffres lui sont transmis pour envoyer le SMS (Twilio sert de secours).",
    hotes: ["api.orange.com"],
    cles: ["ORANGE_SMS_AUTHORIZATION_HEADER", "ORANGE_SMS_CLIENT_ID", "ORANGE_SMS_CLIENT_SECRET"],
  },
  {
    id: "resend",
    nom: "Resend",
    role: "Envoi des e-mails",
    pays: "États-Unis",
    detail: "Confirmations d'inscription, alertes et notifications de candidature.",
    cles: ["RESEND_API_KEY"],
    traces: ["resend"],
  },
  {
    id: "twilio",
    nom: "Twilio",
    role: "Notifications WhatsApp et SMS",
    pays: "États-Unis",
    detail:
      "Envoi des confirmations d'achat par WhatsApp (votre numéro de téléphone, votre nom complet et les détails de la facture lui sont transmis), des codes WhatsApp de la Marketplace et, en secours, des codes de connexion par SMS.",
    hotes: ["api.twilio.com"],
    cles: ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_API_KEY_SID", "TWILIO_API_KEY_SECRET", "TWILIO_MESSAGING_SERVICE_SID", "TWILIO_WHATSAPP_CONTENT_SID"],
  },
  {
    id: "daily",
    nom: "Daily.co",
    role: "Entretiens vidéo",
    pays: "États-Unis",
    detail: "Transport des flux audio et vidéo pendant un entretien.",
    hotes: ["daily.co"],
    cles: ["DAILY_API_KEY"],
  },
  {
    id: "cloudflare",
    nom: "Cloudflare",
    role: "Stockage de fichiers, images publiques et icônes",
    pays: "États-Unis",
    detail:
      "Stockage complémentaire des documents (R2), diffusion des images publiques des offres et des boutiques, et chargement des icônes du site : votre adresse IP lui parvient au chargement des pages.",
    hotes: ["cdnjs.cloudflare.com", "workers.dev"],
    cles: ["R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"],
  },
  {
    id: "upstash",
    nom: "Upstash",
    role: "Limitation du nombre de demandes",
    pays: "États-Unis (Upstash, Inc., Californie)",
    hebergementAConfirmer: true,
    detail:
      "Compteurs temporaires (de quelques minutes à une journée) qui empêchent les abus : ils portent un identifiant de compte ou une adresse IP, jamais le contenu de vos demandes. Région de stockage : à confirmer.",
    cles: ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"],
    traces: ["@upstash/redis"],
  },
  {
    id: "rabbitmq",
    nom: "RabbitMQ (file d'attente interne)",
    role: "Transmission des notifications de paiement",
    pays: "Suède (CloudAMQP, société 84codes AB)",
    hebergementAConfirmer: true,
    detail:
      "File d'attente qui relaie les événements de paiement vers les notifications. L'hébergeur dépend de l'adresse configurée : celle de développement pointe vers CloudAMQP (société suédoise). Région d'hébergement : à confirmer.",
    cles: ["RABBITMQ_URL"],
    traces: ["amqplib"],
  },
  {
    id: "openrouteservice",
    nom: "OpenRouteService",
    role: "Calcul d'itinéraire routier",
    pays: "Allemagne",
    detail:
      "Lorsque vous utilisez « M'y rendre » sur une boutique, votre position et celle de la boutique lui sont transmises pour calculer le trajet à pied. Facilité ne conserve pas votre position.",
    hotes: ["api.openrouteservice.org"],
    cles: ["ORS_API_KEY"],
  },
  {
    id: "openstreetmap",
    nom: "OpenStreetMap",
    role: "Fonds de carte",
    pays: "Royaume-Uni (fondation OpenStreetMap)",
    detail:
      "Fournit les images de carte affichées avec un itinéraire de transport. Votre adresse IP et la zone affichée lui parviennent au chargement de la carte ; votre position GPS ne lui est jamais transmise.",
    hotes: ["tile.openstreetmap.org", "www.openstreetmap.org"],
  },
  {
    id: "arcgis",
    nom: "Esri (ArcGIS)",
    role: "Images satellite de la carte",
    pays: "États-Unis",
    detail: "Fournit les images satellite de la carte des boutiques. Votre adresse IP et la zone affichée lui parviennent au chargement de la carte ; votre position GPS ne lui est jamais transmise.",
    hotes: ["server.arcgisonline.com"],
  },
  {
    id: "google-contenus",
    nom: "Google (YouTube et polices)",
    role: "Vidéos d'aide et polices du créateur de CV",
    pays: "États-Unis (Google)",
    detail: "Lecture des vidéos d'aide (mode sans cookie) et chargement des polices du créateur de CV : votre adresse IP lui parvient au chargement.",
    hotes: ["www.youtube-nocookie.com", "fonts.googleapis.com"],
  },
  {
    id: "flagcdn",
    nom: "FlagCDN",
    role: "Drapeaux des pays",
    pays: "République tchèque (exploitant : un indépendant, Flagpedia.net)",
    hebergement: "Serveurs Cloudflare ; le service n'indique pas dans quel pays",
    detail: "Affiche les drapeaux dans le champ du numéro de téléphone : votre adresse IP lui parvient au chargement. Le service ne dit pas s'il enregistre les adresses IP.",
    hotes: ["flagcdn.com"],
  },
  {
    id: "canva",
    nom: "Canva",
    role: "Création d'affiches (outil de l'équipe)",
    pays: "Australie",
    equipeSeulement: true,
    detail: "Outil réservé à l'équipe Facilité : ne reçoit aucune donnée de candidat ni d'utilisateur.",
    hotes: ["api.canva.com", "www.canva.com"],
    cles: ["CANVA_CLIENT_ID", "CANVA_CLIENT_SECRET"],
  },
  {
    id: "pollinations",
    nom: "Pollinations",
    role: "Génération d'images d'affiches (outil de l'équipe)",
    pays: "",
    paysAConfirmer: true,
    equipeSeulement: true,
    detail: "Outil réservé aux administrateurs et recruteurs : reçoit le texte de description d'une affiche (titre du poste, entreprise), jamais de donnée de candidat. La société et son pays ne sont pas indiqués sur le site du service.",
    hotes: ["image.pollinations.ai"],
  },
];

/** Prestataires dont le pays ou l'hébergement n'a pas pu être établi par le code : à confirmer avant de publier la page. */
export const FOURNISSEURS_A_CONFIRMER = FOURNISSEURS.filter((f) => f.paysAConfirmer || f.hebergementAConfirmer).map((f) => f.nom);

/** Ligne « pays » montrée sous chaque prestataire. Aucun pays n'est jamais deviné : sans information, la ligne dit « à confirmer ». */
export function lignePays(f) {
  const siege = f.pays ? `Société : ${f.pays}${f.paysAConfirmer ? " (à confirmer)" : ""}` : "Pays de la société : à confirmer";
  if (f.hebergement) return `${siege} · Traitement des données : ${f.hebergement}${f.hebergementAConfirmer ? " (à confirmer)" : ""}`;
  return f.hebergementAConfirmer ? `${siege} · Lieu de traitement des données : à confirmer` : siege;
}
