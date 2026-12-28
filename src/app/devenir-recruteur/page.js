import { canonicalMetadata } from "@/lib/staticPageMetadata";
import DevenirRecruteurClient from "./DevenirRecruteurClient";

// Wrapper serveur pur (même patron que /fonctionnalites, /recrutement-journalier) : page publique de présentation de l'espace recruteur.
// Elle doit figurer dans PUBLIC_BROWSABLE_ROUTES de src/proxy.js, sinon un visiteur sans compte est renvoyé vers /login.
export const metadata = {
  title: "Devenir recruteur sur Facilité : publier vos offres d'emploi",
  description:
    "Créez votre compte, faites accréditer votre entreprise, puis publiez vos offres d'emploi, recevez les candidatures avec leur CV et écrivez aux candidats.",
  ...canonicalMetadata("/devenir-recruteur"),
};

export default function Page() {
  return <DevenirRecruteurClient />;
}
