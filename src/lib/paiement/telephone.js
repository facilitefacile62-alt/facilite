// Numéro de mobile du Sénégal : 70, 75, 76, 77 ou 78 suivi de 7 chiffres, avec ou sans +221. Retourne « +221XXXXXXXXX » ou null.
export function normaliserTelephoneSn(valeur) {
  const m = /^(?:\+221|00221|221)?(7[05678]\d{7})$/.exec(String(valeur ?? "").replace(/[\s.\-()]/g, ""));
  return m ? `+221${m[1]}` : null;
}
