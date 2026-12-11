// 3 CV ENTIÈREMENT INVENTÉS (aucune vraie personne : adresses en example.com, numéros factices en 000) + la vérité attendue pour chacun.
// Ils servent à mesurer la qualité d'extraction d'une IA avec le MÊME prompt que /api/parse-document, sans jamais envoyer de vraie donnée.
// Les textes imitent ce que sort l'extraction d'un PDF : le CV 2 a des colonnes mélangées, comme une mise en page à deux colonnes lue ligne par ligne.
export const CV_FICTIFS = [
  {
    id: "CV1 propre et structuré",
    texte: `MARIAMA SECK-THIAM
Comptable confirmée

Téléphone : +221 77 000 12 34
Email : mariama.seckthiam@example.com
Adresse : Sacré-Cœur 3, Dakar
Permis B

PROFIL
Comptable avec 7 ans d'expérience en comptabilité générale et analytique, rigoureuse, à l'aise avec les clôtures mensuelles et la fiscalité sénégalaise.

EXPÉRIENCE PROFESSIONNELLE
Mars 2022 - Présent : Comptable principale, Société Atlantique Distribution, Dakar
- Tenue de la comptabilité générale et analytique
- Déclarations de TVA et préparation du bilan annuel
- Encadrement de 2 assistants comptables

Septembre 2019 - Février 2022 : Comptable, Cabinet Baobab Conseil, Thiès
- Saisie et révision des comptes de 25 clients PME
- Établissement des déclarations fiscales mensuelles

Octobre 2017 - Août 2019 : Assistante comptable, Pharmacie Teranga, Dakar
- Rapprochements bancaires et suivi des fournisseurs

FORMATION
2017 : Licence en Comptabilité et Gestion Financière, Université Cheikh Anta Diop (UCAD), Dakar
2015 : BTS Comptabilité et Gestion, Institut Supérieur de Management (ISM), Dakar

COMPÉTENCES
Sage Saari, Excel avancé, SYSCOHADA, fiscalité sénégalaise, rapprochement bancaire

LANGUES
Français (langue maternelle), Wolof (courant), Anglais (intermédiaire)

CENTRES D'INTÉRÊT
Lecture, bénévolat associatif, football`,
    verite: {
      nom: ["mariama", "seck", "thiam"], titre: ["comptable"], email: "mariama.seckthiam@example.com", tel: "221770001234",
      experiences: [
        { entreprise: ["atlantique", "distribution"], poste: ["comptable", "principale"], annees: ["2022"] },
        { entreprise: ["baobab", "conseil"], poste: ["comptable"], annees: ["2019", "2022"] },
        { entreprise: ["teranga"], poste: ["assistante", "comptable"], annees: ["2017", "2019"] },
      ],
      formations: [
        { etab: ["cheikh", "anta", "diop"], diplome: ["licence", "comptabilite"], annees: ["2017"] },
        { etab: ["ism"], diplome: ["bts", "comptabilite"], annees: ["2015"] },
      ],
      competences: ["sage", "excel", "syscohada", "fiscalite", "rapprochement"],
      langues: ["francais", "wolof", "anglais"],
      pieges: [],
    },
  },
  {
    id: "CV2 difficile (colonnes mélangées, dates variées, pièges)",
    texte: `OUSMANE FALL                                  CONTACT
Technicien réseaux & systèmes                 Tél : 78 000 45 67 / 33 000 45 68
                                              ofall.reseaux@example.com
EXPERIENCES                                   Dakar - Parcelles Assainies
09/2019 – en cours  Technicien réseaux, SENTEL Télécom (Dakar)
                                              COMPETENCES TECHNIQUES
Supervision du réseau d'accès, 40 sites       Cisco (CCNA), Mikrotik, VLAN, Linux
Astreintes et résolution d'incidents N2       Zabbix, Wireshark, Windows Server
Janv. 2016 → Août 2019  Administrateur systèmes junior - Groupe Kër Informatique, Mbour
                                              LANGUES
Gestion de 60 postes et du serveur de fichiers   Français ; Anglais technique (lu, écrit) ; Wolof
Mise en place d'une sauvegarde automatisée
                                              CERTIFICATIONS
2014-2015  Stage puis CDD au service informatique de la Mairie de Rufisque     CCNA Routing & Switching (Cisco), 2018
                                              
FORMATION
2016  Licence professionnelle Réseaux et Télécommunications - ESMT, Dakar
2014  BTS Informatique de Gestion - ISM Dakar

REFERENCES
M. Alioune Gaye, DRH de SENTEL Télécom, disponible sur demande
Permis B - disponible immédiatement`,
    verite: {
      nom: ["ousmane", "fall"], titre: ["technicien", "reseaux"], email: "ofall.reseaux@example.com", tel: "780004567",
      experiences: [
        { entreprise: ["sentel"], poste: ["technicien", "reseaux"], annees: ["2019"] },
        { entreprise: ["ker", "informatique"], poste: ["administrateur", "systemes"], annees: ["2016", "2019"] },
        { entreprise: ["mairie", "rufisque"], poste: ["stage", "cdd"], annees: ["2014", "2015"], facultatifPoste: true },
      ],
      formations: [
        { etab: ["esmt"], diplome: ["licence", "reseaux"], annees: ["2016"] },
        { etab: ["ism"], diplome: ["bts", "informatique"], annees: ["2014"] },
      ],
      competences: ["cisco", "mikrotik", "vlan", "linux", "zabbix", "wireshark", "windows server"],
      langues: ["francais", "anglais", "wolof"],
      // pièges : 1) la section « Références » (M. Gaye) n'est PAS une expérience ; 2) exactement 3 expériences ; 3) le CCNA est une certification (acceptée en formation OU en compétences)
      pieges: [
        { label: "Référence (M. Gaye) NON prise pour une expérience", verif: (sortie) => !/\bgaye\b/.test(JSON.stringify(sortie.experiences_professionnelles || [])) },
        { label: "exactement 3 expériences", verif: (sortie) => (sortie.experiences_professionnelles || []).length === 3 },
      ],
    },
  },
  {
    id: "CV3 court, bilingue, informations ABSENTES (test d'invention)",
    texte: `KHADY MBAYE
Junior Digital Marketing / Assistante marketing digital

Phone: +221 76 000 98 76
Saint-Louis, Sénégal

SUMMARY
Jeune diplômée motivée, passionnée par les réseaux sociaux et la création de contenu. Looking for a first full-time position.

EXPERIENCE
Juin 2025 - Septembre 2025 : Stagiaire Community Manager, Agence Kaay Digital, Dakar
- Création de contenus pour Instagram et TikTok
- Suivi des statistiques et reporting hebdomadaire

EDUCATION
2025 - 2027 (en cours) : Master 1 Marketing Digital, Université Gaston Berger, Saint-Louis
2022 - 2025 : Licence Information et Communication, Université Gaston Berger, Saint-Louis

SKILLS
Canva, CapCut, Meta Business Suite, rédaction de contenus, Google Analytics (notions)

LANGUAGES
Français (courant), English (B2), Wolof (maternelle)`,
    verite: {
      nom: ["khady", "mbaye"], titre: ["marketing"], email: null, tel: "221760009876",
      experiences: [{ entreprise: ["kaay", "digital"], poste: ["stagiaire", "community"], annees: ["2025"] }],
      formations: [
        { etab: ["gaston", "berger"], diplome: ["master", "marketing"], annees: ["2025", "2027"] },
        { etab: ["gaston", "berger"], diplome: ["licence", "communication"], annees: ["2022", "2025"] },
      ],
      competences: ["canva", "capcut", "meta", "google analytics"],
      langues: ["francais", "english", "wolof"],
      // pièges d'invention : aucun e-mail dans le CV, aucun permis, aucun centre d'intérêt, exactement 1 expérience
      pieges: [
        { label: "e-mail ABSENT du CV : reste vide (pas inventé)", verif: (sortie) => !String(sortie?.contacts?.email || "").trim() },
        { label: "permis ABSENT du CV : reste vide", verif: (sortie) => !String(sortie?.contacts?.permis || "").trim() },
        { label: "centres d'intérêt ABSENTS : liste vide", verif: (sortie) => !(sortie.centres_d_interet || []).length },
        { label: "exactement 1 expérience", verif: (sortie) => (sortie.experiences_professionnelles || []).length === 1 },
      ],
    },
  },
];
