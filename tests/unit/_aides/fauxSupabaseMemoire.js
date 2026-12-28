// Base simulée en mémoire, au plus près de ce que fait le client Supabase pour les fonctions testées : insert / select / update / eq / in / gte /
// order / limit / single / maybeSingle, une contrainte d'unicité facultative par table. Aucune dépendance réseau.
const { randomUUID } = require("crypto");

function projeter(ligne, colonnes) {
  if (!colonnes || colonnes.trim() === "*") return { ...ligne };
  const sortie = {};
  for (const c of colonnes.split(",").map((x) => x.trim()).filter(Boolean)) if (c in ligne) sortie[c] = ligne[c];
  return sortie;
}

function creerBase({ tables = {}, defauts = {}, unicites = {} } = {}) {
  const donnees = {};
  for (const [nom, lignes] of Object.entries(tables)) donnees[nom] = lignes.map((l) => ({ ...l }));
  const journal = { insertions: [], misesAJour: [] };

  function table(nom) {
    donnees[nom] ??= [];
    const lignes = donnees[nom];

    function chaineFiltre(etat) {
      const correspond = (l) => etat.filtres.every((f) => f(l));
      const resultats = () => {
        let sel = lignes.filter(correspond);
        if (etat.tri) sel = [...sel].sort((a, b) => (a[etat.tri.col] > b[etat.tri.col] ? 1 : -1) * (etat.tri.asc ? 1 : -1));
        if (etat.limite) sel = sel.slice(0, etat.limite);
        return sel;
      };
      const chaine = {
        eq: (c, v) => (etat.filtres.push((l) => l[c] === v), chaine),
        in: (c, vs) => (etat.filtres.push((l) => vs.includes(l[c])), chaine),
        gte: (c, v) => (etat.filtres.push((l) => String(l[c]) >= String(v)), chaine),
        order: (col, { ascending = true } = {}) => ((etat.tri = { col, asc: ascending }), chaine),
        limit: (n) => ((etat.limite = n), chaine),
        select: (colonnes) => ((etat.retour = true), (etat.colonnes = colonnes), chaine),
        single: async () => {
          const r = etat.op === "update" ? etat.execute() : resultats();
          const sel = Array.isArray(r) ? r : r.data ?? [];
          return sel.length === 1 ? { data: projeter(sel[0], etat.colonnes), error: null } : { data: null, error: { message: "single: " + sel.length + " lignes" } };
        },
        maybeSingle: async () => {
          const sel = resultats();
          return { data: sel[0] ? projeter(sel[0], etat.colonnes) : null, error: null };
        },
        then: (ok, ko) => {
          let sortie;
          if (etat.op === "update") {
            const r = etat.execute();
            sortie = r.error ? { data: null, error: r.error } : { data: etat.retour ? r.data.map((l) => projeter(l, etat.colonnes)) : null, error: null };
          } else sortie = { data: resultats().map((l) => projeter(l, etat.colonnes)), error: null };
          return Promise.resolve(sortie).then(ok, ko);
        },
      };
      return chaine;
    }

    return {
      select: (colonnes) => chaineFiltre({ op: "select", filtres: [], colonnes }),
      insert: (ligne) => {
        const nouvelle = { id: randomUUID(), created_at: new Date().toISOString(), ...(defauts[nom] ?? {}), ...ligne };
        const conflit = (unicites[nom] ?? []).some((cols) => cols.every((c) => nouvelle[c] != null) && lignes.some((l) => cols.every((c) => l[c] === nouvelle[c])));
        const resultat = conflit ? { data: null, error: { code: "23505", message: "doublon" } } : (lignes.push(nouvelle), journal.insertions.push({ nom, ligne: { ...nouvelle } }), { data: [{ ...nouvelle }], error: null });
        const chaine = {
          select: () => chaine,
          single: async () => (resultat.error ? resultat : { data: resultat.data[0], error: null }),
          then: (ok, ko) => Promise.resolve({ data: null, error: resultat.error }).then(ok, ko),
        };
        return chaine;
      },
      update: (charge) => {
        const etat = { op: "update", filtres: [], retour: false };
        etat.execute = () => {
          const cibles = lignes.filter((l) => etat.filtres.every((f) => f(l)));
          for (const cible of cibles) {
            const apres = { ...cible, ...charge };
            const conflit = (unicites[nom] ?? []).some((cols) => cols.every((c) => apres[c] != null) && lignes.some((l) => l !== cible && cols.every((c) => l[c] === apres[c])));
            if (conflit) return { data: null, error: { code: "23505", message: "doublon" } };
          }
          for (const cible of cibles) Object.assign(cible, charge);
          journal.misesAJour.push({ nom, charge: { ...charge }, nb: cibles.length });
          return { data: cibles.map((c) => ({ ...c })), error: null };
        };
        return chaineFiltre(etat);
      },
      delete: () => ({
        eq: async (c, v) => {
          for (let i = lignes.length - 1; i >= 0; i -= 1) if (lignes[i][c] === v) lignes.splice(i, 1);
          return { error: null };
        },
      }),
    };
  }
  return { admin: { from: table }, donnees, journal };
}

module.exports = { creerBase };
