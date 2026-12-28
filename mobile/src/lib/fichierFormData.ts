// Ajout d'un fichier local à un FormData, compatible avec le fetch d'Expo SDK 57.
//
// Le fetch global d'Expo convertit lui-même le FormData en JavaScript et refuse
// la forme historique de React Native { uri, name, type } : il lève
// « Unsupported FormDataPart implementation ». Il n'accepte qu'une chaîne ou
// une Blob. On lit donc le fichier (comme documents.ts) et on l'ajoute en Blob,
// avec son nom et son type MIME.
export type FichierAjoutable = { uri: string; nom: string; type: string };

// `signal` : annulé par l'appelant (avecAnnulation) quand le délai de lecture est dépassé — un fichier iCloud non téléchargé ne bloque plus l'envoi sans fin.
export async function ajouterFichier(formData: FormData, champ: string, f: FichierAjoutable, signal?: AbortSignal): Promise<void> {
  const reponse = await fetch(f.uri, signal ? { signal } : undefined);
  const lu = await reponse.blob();
  // Le type lu depuis un file:// peut être vide : on impose celui du sélecteur.
  const blob = lu.type === f.type ? lu : new Blob([lu], { type: f.type });
  formData.append(champ, blob, f.nom);
}
