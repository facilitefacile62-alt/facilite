# Banque de CV — brouillon de l'e-mail de consentement

> **BROUILLON. Rien n'a été envoyé et rien ne doit l'être sans le « go » explicite de l'utilisateur.**
> Les points entre `[crochets]` sont à remplir par l'utilisateur : je n'invente ni l'origine des CV, ni l'identité du responsable de traitement.

## État au 11/12/2026

- La banque contient **773 CV** importés sans accord préalable des personnes concernées.
- Elle est **gelée** par le code (`src/lib/banqueCvGel.js`) : plus d'import, plus d'envoi à l'IA, plus de recherche. Rien n'est supprimé.
- Les fonctions « recherche rapide » côté recruteur qui s'appuieraient sur la banque restent **fermées et vides** tant que la campagne ci-dessous n'a pas eu lieu : seuls les profils ayant **accepté** y figureront.

## Point juridique à faire vérifier avant tout envoi

Un e-mail qui demande le consentement est **lui-même un premier contact** avec des personnes qui n'ont encore rien accepté. Il faut donc, avant d'envoyer :

1. **Savoir d'où viennent les 773 CV** et sur quelle base ils ont été obtenus (remis directement par les personnes, salon de l'emploi, recommandation, récupérés en ligne…). Le texte ci-dessous change selon la réponse. `[ORIGINE DES CV : à confirmer par l'utilisateur]`
2. **Faire valider le texte et la démarche** par la Commission de protection des Données Personnelles (CDP) du Sénégal ou par un juriste, à la lumière de la loi n° 2008-12 du 25 janvier 2008 sur la protection des données à caractère personnel. Je n'ai pas vérifié ce texte de loi : à confirmer.
3. **Ne contacter que les personnes dont on a une adresse e-mail obtenue légitimement.** Les CV sans e-mail exploitable ne peuvent pas entrer dans la campagne ; ils restent gelés.
4. **Le silence ne vaut jamais accord.** Sans réponse, le profil reste hors de la liste, et une seule relance au plus est prévue.

## Règles de la campagne (à appliquer dans le code plus tard, après « go »)

- Un profil n'entre dans la liste « banque de CV » côté recruteur **que s'il a cliqué sur « J'accepte »**. Table de consentement : identifiant du CV, date et heure, version du texte accepté, adresse IP **non conservée**.
- Un lien « Je refuse / Supprimer mon CV » dans chaque e-mail ; le refus déclenche la suppression du CV et de ses fichiers (après validation de l'utilisateur, pas automatiquement au début).
- Les recruteurs ne voient **aucune coordonnée** : ils demandent un contact, et c'est Facilité qui écrit à la personne (file d'attente validée message par message par l'utilisateur).
- Envoi par lots, **jamais en masse d'un coup** ; chaque lot validé par l'utilisateur.

## Texte de l'e-mail (version 1)

**Objet :** Votre CV chez Facilité : acceptez-vous qu'il soit proposé à des recruteurs ?

Bonjour `[Prénom]`,

Nous sommes **Facilité**, `[IDENTITÉ DU RESPONSABLE DE TRAITEMENT : nom, adresse, e-mail de contact : à compléter]`.

Nous conservons votre CV `[ORIGINE : par exemple « que vous nous avez remis lors de … »]`. Nous aimerions le proposer à des recruteurs qui cherchent un profil comme le vôtre, **mais seulement si vous êtes d'accord**.

**Ce qui se passerait si vous acceptez**
- Quand un recruteur abonné cherche un profil proche du vôtre, nous pouvons vous écrire pour vous le signaler.
- **Le recruteur ne reçoit ni votre nom, ni votre e-mail, ni votre téléphone.** C'est Facilité qui vous contacte : vous décidez seul de répondre ou non.
- Votre CV peut être lu automatiquement par un outil d'analyse pour le classer par métier et par niveau.

**Ce qui se passe si vous refusez ou ne répondez pas**
- Votre CV ne sera ni analysé, ni proposé à personne. `[Option à décider : il est supprimé / conservé gelé pendant X jours puis supprimé.]`

**Combien de temps** : `[DURÉE DE CONSERVATION : à fixer, par exemple 24 mois]`, puis suppression, sauf si vous renouvelez votre accord.

**Vos droits** : vous pouvez à tout moment consulter, corriger ou faire supprimer votre CV, et retirer votre accord, en écrivant à `[ADRESSE E-MAIL DE CONTACT]` ou en cliquant ci-dessous.

[ **J'accepte** ]  `[LIEN D'ACCEPTATION : à créer]`

[ **Je refuse et je demande la suppression de mon CV** ]  `[LIEN DE REFUS : à créer]`

Sans réponse de votre part, nous ne ferons rien de plus.

Merci,
L'équipe Facilité

## Ce qui reste à décider (pour l'utilisateur)

| Point | Décision attendue |
|---|---|
| Origine des 773 CV | À écrire dans l'e-mail |
| Responsable de traitement | Nom, adresse, e-mail de contact |
| Durée de conservation | Combien de mois |
| Refus ou silence | Suppression immédiate, ou gel puis suppression après X jours |
| CV sans adresse e-mail | Restent gelés, ou suppression |
| Validation juridique | CDP ou juriste, avant l'envoi |
| Relance | Aucune, ou une seule |
