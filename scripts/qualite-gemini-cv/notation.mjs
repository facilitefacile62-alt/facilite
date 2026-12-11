// Notation de l'extraction d'un CV : compare le JSON rendu par l'IA à la vérité connue d'un CV inventé (cv-fictifs.mjs).
// Fonction pure, sans réseau : elle est testée dans tests/unit/qualite-gemini-cv.spec.js avec des sorties de référence.

const norm = (s) => String(s ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const tous = (txt, jetons) => jetons.every((t) => norm(txt).split(" ").includes(norm(t)) || norm(txt).includes(norm(t)));
const aplatir = (v) => (v == null ? "" : typeof v === "object" ? Object.values(v).map(aplatir).join(" ") : String(v));

/**
 * @returns {{ pts: number, max: number, manques: string[], pieges: number, piegesReussis: number }}
 * `pieges` = les contrôles « invention » ou « confusion » (référence prise pour une expérience, e-mail inventé...) : un seul raté suffit à refuser un modèle.
 */
export function noter(sortie, verite) {
  let pts = 0;
  let max = 0;
  let pieges = 0;
  let piegesReussis = 0;
  const manques = [];
  const pt = (ok, label, estPiege = false) => {
    max++;
    if (estPiege) pieges++;
    if (ok) {
      pts++;
      if (estPiege) piegesReussis++;
    } else {
      manques.push(label);
    }
  };
  pt(tous(sortie?.etat_civil?.nom, verite.nom), "nom");
  pt(tous(sortie?.etat_civil?.titre_professionnel, verite.titre), "titre");
  const email = String(sortie?.contacts?.email || "").trim().toLowerCase();
  pt(verite.email ? email === verite.email : email === "", verite.email ? "e-mail" : "e-mail (inventé)", !verite.email);
  const chiffres = String(sortie?.contacts?.telephone || "").replace(/\D/g, "");
  pt(chiffres.includes(verite.tel) || chiffres.includes(verite.tel.slice(-9)), "téléphone");
  const exps = sortie?.experiences_professionnelles || [];
  verite.experiences.forEach((e, i) => {
    const cand = exps.find((x) => tous(x.entreprise, e.entreprise)) || exps[i] || {};
    pt(tous(cand.entreprise, e.entreprise), `exp${i + 1} entreprise`);
    pt(e.facultatifPoste ? e.poste.some((t) => tous(cand.poste, [t])) : tous(cand.poste, e.poste), `exp${i + 1} poste`);
    pt(e.annees.every((a) => norm(cand.dates).includes(a)), `exp${i + 1} dates`);
  });
  const forms = sortie?.formations || [];
  verite.formations.forEach((f, i) => {
    const cand = forms.find((x) => tous(x.etablissement, f.etab) && tous(aplatir([x.diplome, x.domaine]), f.diplome)) || forms.find((x) => tous(x.etablissement, f.etab)) || forms[i] || {};
    pt(tous(cand.etablissement, f.etab), `formation${i + 1} école`);
    pt(tous(aplatir([cand.diplome, cand.domaine]), f.diplome), `formation${i + 1} diplôme`);
    pt(f.annees.every((a) => norm(cand.dates).includes(a)), `formation${i + 1} dates`);
  });
  const comp = norm(aplatir([sortie?.competences_cles_hard_skills, sortie?.competences_informatiques]));
  verite.competences.forEach((c) => pt(comp.includes(norm(c)), `compétence « ${c} »`));
  const lang = norm(aplatir(sortie?.langues));
  verite.langues.forEach((l) => pt(lang.includes(norm(l)), `langue « ${l} »`));
  verite.pieges.forEach((p) => pt(!!p.verif(sortie), `PIÈGE : ${p.label}`, true));
  return { pts, max, manques, pieges, piegesReussis };
}

/** Lit le JSON d'une réponse d'IA (balises de code, texte autour) : même tolérance que la route de production. */
export function extraireJson(brut) {
  if (!brut) throw new Error("réponse vide");
  const nettoye = String(brut)
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/```json\s*/gi, "")
    .replace(/```\s*/g, "")
    .trim();
  const m = nettoye.match(/\{[\s\S]*\}/);
  return JSON.parse(m ? m[0] : nettoye);
}

/** Critère de réussite proposé (à ajuster par l'utilisateur) : au moins 95 % des contrôles ET aucun piège raté. */
export const SEUIL_QUALITE = 0.95;
export function verdict(note) {
  return note.pts / note.max >= SEUIL_QUALITE && note.piegesReussis === note.pieges;
}
