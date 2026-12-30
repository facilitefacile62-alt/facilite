// Site : temps réel + relecture de secours (messages, badges, cloche), comme dans l'application. Sans import : testable seul.
export const DELAIS_FIL = { branche: 20_000, coupe: 8_000 }; // discussion ouverte
export const DELAIS_LISTE = { branche: 60_000, coupe: 30_000 }; // liste, badges, cloche
export const SANS_FOYER = 3; // fenêtre visible mais pas au premier plan : trois fois moins de requêtes
const ECART_MINIMAL = 3_000; // « visible » et « focus » arrivent ensemble : une seule relecture
const PANNES = ["CHANNEL_ERROR", "TIMED_OUT", "CLOSED"];

/**
 * Suit une liaison en direct et la double d'une relecture, uniquement quand l'onglet est visible.
 * creer() : un canal neuf avec ses .on(...) ; retirer(canal) : le ferme ; relire() : relit la donnée.
 * Rend la fonction qui arrête tout.
 */
export function suivreEnDirect({ creer, retirer, relire, delais = () => DELAIS_LISTE, fenetre = window, page = document, horloge = Date.now }) {
  let canal = null;
  let branche = false;
  let arrete = false;
  let essais = 0;
  let minuteur = null;
  let reconnexion = null;
  let enCours = false;
  let derniere = horloge(); // la page vient de tout charger
  const visible = () => page.visibilityState !== "hidden";

  const lire = async () => {
    if (arrete || enCours || !visible() || horloge() - derniere < ECART_MINIMAL) return;
    enCours = true;
    derniere = horloge();
    try {
      await relire();
    } catch {
      // réseau coupé : la relecture suivante rattrapera
    } finally {
      enCours = false;
    }
  };

  const planifier = () => {
    clearTimeout(minuteur);
    if (arrete || !visible()) return;
    const d = delais();
    const foyer = page.hasFocus ? page.hasFocus() : true;
    minuteur = setTimeout(() => {
      void lire();
      planifier();
    }, (branche ? d.branche : d.coupe) * (foyer ? 1 : SANS_FOYER));
  };

  const ouvrir = () => {
    const nouveau = creer();
    canal = nouveau;
    nouveau.subscribe((etat) => {
      if (arrete || nouveau !== canal) return; // réponse d'un ancien canal
      if (etat === "SUBSCRIBED") {
        branche = true;
        if (essais) void lire(); // rattraper ce qui est passé pendant la coupure
        essais = 0;
        planifier();
      } else if (PANNES.includes(etat)) {
        branche = false;
        planifier();
        if (reconnexion) return;
        essais += 1;
        reconnexion = setTimeout(() => {
          reconnexion = null;
          const ancien = canal;
          canal = null;
          retirer(ancien);
          ouvrir();
        }, Math.min(60_000, 2_000 * 2 ** (essais - 1)));
      }
    });
  };

  const retour = () => {
    if (visible()) void lire();
    planifier(); // onglet caché : plus aucune minuterie
  };
  const signaux = [[page, "visibilitychange"], [fenetre, "focus"], [fenetre, "blur"], [fenetre, "online"]];
  for (const [cible, nom] of signaux) cible.addEventListener(nom, retour);
  ouvrir();
  planifier();

  return () => {
    arrete = true;
    clearTimeout(minuteur);
    clearTimeout(reconnexion);
    for (const [cible, nom] of signaux) cible.removeEventListener(nom, retour);
    if (canal) retirer(canal);
  };
}

/** Mon message encore en cours d'envoi (identifiant provisoire) : ne pas l'ajouter une seconde fois. */
export const envoiEnAttente = (messages, m, moi) => m.sender_id === moi && messages.some((x) => String(x.id).startsWith("temp-") && x.text === m.content);

export const trierParDate = (messages) => [...messages].sort((a, b) => (Date.parse(a.createdAt) || Infinity) - (Date.parse(b.createdAt) || Infinity) || 0);
