// Ajout d'un fichier local à un FormData, compatible avec le fetch d'Expo SDK 57.
//
// Le fetch global d'Expo convertit lui-même le FormData en JavaScript et refuse
// la forme historique de React Native { uri, name, type } : il lève
// « Unsupported FormDataPart implementation ». Il n'accepte qu'une chaîne ou
// une Blob. On lit donc le fichier (comme documents.ts) et on l'ajoute en Blob,
// avec son nom et son type MIME.
export type FichierAjoutable = { uri: string; nom: string; type: string };

export async function ajouterFichier(formData: FormData, champ: string, f: FichierAjoutable): Promise<void> {
  const reponse = await fetch(f.uri);
  const lu = await reponse.blob();
  // Le type lu depuis un file:// peut être vide : on impose celui du sélecteur.
  const blob = lu.type === f.type ? lu : new Blob([lu], { type: f.type });
  formData.append(champ, blob, f.nom);
}
