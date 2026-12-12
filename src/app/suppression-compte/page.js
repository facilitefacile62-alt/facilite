import Link from "next/link";
import SupprimerIci from "./SupprimerIci";

/**
 * Page publique de demande de suppression de compte.
 *
 * Exigée par Google Play pour toute application permettant de créer un
 * compte : l'URL doit être atteignable SANS installer l'application et SANS
 * se connecter. Le formulaire Data Safety la réclame et la refuse vide —
 * c'était l'un des deux manques bloquants relevés le 2026-08-29.
 *
 * La page se lit sans session (composant serveur) ; seul le bloc d'action
 * (SupprimerIci) lit la session, pour faire la demande sur place.
 *
 * Le texte dit ce que le code fait : suppression 30 jours après la demande, annulable par le bouton seulement, fichiers de la personne
 * effacés avec le compte (variable EFFACEMENT_FICHIERS_COMPTE=actif dans Vercel : SANS elle, les phrases sur les fichiers sont fausses).
 * Ne rien y promettre qui ne soit pas codé.
 *
 * Ajoutée à PUBLIC_ROUTES dans src/proxy.js, au même titre que les autres
 * pages légales : sans cela le proxy redirigerait un visiteur anonyme vers
 * /login et Google constaterait une URL inaccessible.
 */
export const metadata = {
  title: "Supprimer mon compte — Facilité",
  description:
    "Comment demander la suppression de votre compte Facilité : procédure sur le site, demande par e-mail, délai, ce qui est effacé et ce qui ne l'est pas.",
  alternates: { canonical: "https://ffacilite.com/suppression-compte" },
};

const DONNEES_SUPPRIMEES = [
  "Votre compte et vos identifiants de connexion",
  "Votre profil : nom, coordonnées, biographie, formations, expériences, compétences",
  "Les CV et lettres de motivation enregistrés dans votre compte",
  "Les fichiers que vous avez envoyés : CV, photos, pièces d'identité, pièces jointes de vos messages, photos et vidéos de boutique",
  "Vos candidatures",
  "Vos conversations et vos messages : ils disparaissent aussi chez la personne avec qui vous parliez",
  "Votre boutique et vos annonces",
  "Vos offres d'emploi publiées sont retirées du site (une copie archivée reste, détachée de votre compte)",
  "Vos préférences et paramètres d'affichage",
];

const DONNEES_NON_EFFACEES = [
  {
    quoi: "Certains fichiers",
    texte:
      "Les fichiers que vos interlocuteurs vous ont envoyés par message ne sont pas encore effacés automatiquement. La pièce jointe d'un message signalé est gardée pour la modération. Une copie d'une photo publique peut rester quelque temps dans le cache d'un navigateur. Écrivez-nous pour toute demande.",
  },
  {
    quoi: "Traces de paiement",
    texte:
      "Certaines commandes, transactions et factures sont conservées, détachées de votre compte ; d'autres sont effacées avec lui. Une facture ou un message reçu du prestataire de paiement peut contenir votre nom, votre e-mail ou votre numéro. Leur effacement n'est pas automatique.",
  },
  {
    quoi: "Journaux de sécurité",
    texte:
      "Ils sont conservés, détachés de votre compte. Les adresses IP y sont effacées après 30 jours ; le reste n'a pas d'effacement automatique. Ils ne contiennent ni vos CV ni vos messages.",
  },
  {
    quoi: "Banque de CV",
    texte: "Si notre équipe a ajouté votre CV à sa banque de CV, il n'est pas effacé avec votre compte. Écrivez-nous pour le faire retirer.",
  },
  {
    quoi: "E-mails déjà envoyés",
    texte: "Une candidature envoyée par e-mail reste chez le recruteur : nous ne pouvons pas l'effacer.",
  },
];

export default function SuppressionComptePage() {
  return (
    <div className="min-h-screen bg-[#FAF6F1] dark:bg-gray-950 text-gray-900 dark:text-gray-100">
      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-10 sm:py-14">
        <p className="text-[11px] font-black uppercase tracking-[0.14em] text-emerald-700 dark:text-[#10E688] mb-2">
          Facilité — ffacilite.com
        </p>
        <h1 className="text-3xl sm:text-4xl font-black tracking-tight leading-tight mb-3">
          Supprimer votre compte et vos données
        </h1>
        <p className="text-sm text-gray-600 dark:text-gray-300 leading-relaxed mb-8 max-w-2xl">
          Vous pouvez demander à tout moment la suppression de votre compte Facilité. Aucune justification ne vous sera
          demandée. Ci-dessous : ce qui est effacé, et ce qui ne l&apos;est pas. Cette page est accessible sans compte et sans
          installer l&apos;application.
        </p>

        <SupprimerIci />

        <section className="bg-white dark:bg-gray-900 rounded-3xl border border-gray-200/80 dark:border-gray-800 p-6 sm:p-8 mb-5">
          <h2 className="text-lg font-extrabold mb-1">Comment faire</h2>
          <p className="text-xs text-gray-500 dark:text-gray-400 font-medium mb-4">
            Dans l&apos;application, le bouton « Supprimer mon compte » ouvre cette page.
          </p>
          <ol className="space-y-3 text-sm text-gray-700 dark:text-gray-300">
            {[
              "Dans l'application : Menu, Paramètres, « Supprimer mon compte ». Sur le site : ouvrez cette page et connectez-vous.",
              "Tapez SUPPRIMER, puis appuyez sur « Supprimer mon compte ». (Sur le site, c'est aussi possible dans votre profil, onglet « Sécurité & Connexion ».)",
              "Le compte est supprimé 30 jours plus tard. Vous recevez alors un e-mail, si votre compte a une adresse e-mail.",
            ].map((etape, i) => (
              <li key={i} className="flex gap-3">
                <span className="shrink-0 w-6 h-6 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-[#10E688] text-xs font-black flex items-center justify-center">
                  {i + 1}
                </span>
                <span className="leading-relaxed">{etape}</span>
              </li>
            ))}
          </ol>
        </section>

        <section className="bg-white dark:bg-gray-900 rounded-3xl border border-gray-200/80 dark:border-gray-800 p-6 sm:p-8 mb-5">
          <h2 className="text-lg font-extrabold mb-1">Par e-mail</h2>
          <p className="text-xs text-gray-500 dark:text-gray-400 font-medium mb-4">
            Si vous n&apos;avez plus accès à votre compte.
          </p>
          <p className="text-sm text-gray-700 dark:text-gray-300 leading-relaxed mb-4">
            Écrivez à{" "}
            <a
              href="mailto:facilitefacile@gmail.com?subject=Demande%20de%20suppression%20de%20compte"
              className="font-extrabold text-emerald-700 dark:text-[#10E688] underline underline-offset-2"
            >
              facilitefacile@gmail.com
            </a>{" "}
            depuis l&apos;adresse e-mail associée à votre compte, avec « Demande de suppression de compte » en objet.
            Nous répondons sous 30 jours au plus.
          </p>
          <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed">
            Écrire depuis l&apos;adresse du compte nous sert de vérification : sans elle, nous devrons vous demander un
            autre élément prouvant que le compte est bien le vôtre. Cette précaution évite qu&apos;un tiers fasse
            supprimer votre compte à votre place.
          </p>
        </section>

        <section className="bg-white dark:bg-gray-900 rounded-3xl border border-gray-200/80 dark:border-gray-800 p-6 sm:p-8 mb-5">
          <h2 className="text-lg font-extrabold mb-4">Ce qui est supprimé au bout des 30 jours</h2>
          <ul className="space-y-2 text-sm text-gray-700 dark:text-gray-300">
            {DONNEES_SUPPRIMEES.map((d) => (
              <li key={d} className="flex gap-2.5 leading-relaxed">
                <span aria-hidden="true" className="text-emerald-600 dark:text-[#10E688] font-black">
                  ✓
                </span>
                <span>{d}</span>
              </li>
            ))}
          </ul>

          <div className="mt-6 rounded-2xl bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/50 p-4 sm:p-5">
            <h3 className="text-sm font-extrabold text-amber-900 dark:text-amber-200 mb-1">
              Délai de 30 jours : vous pouvez annuler
            </h3>
            <p className="text-xs text-amber-900/90 dark:text-amber-200/90 leading-relaxed">
              L&apos;effacement a lieu <strong>30 jours après votre demande</strong>, par une tâche automatique quotidienne.{" "}
              <strong>
                Pour annuler, connectez-vous et appuyez sur « Annuler la suppression » : vous reconnecter seul n&apos;annule rien.
              </strong>{" "}
              Pendant ces 30 jours, votre profil n&apos;apparaît plus dans la recherche de candidats ni dans les profils
              publics ; votre boutique, vos annonces et vos offres publiées restent visibles.
            </p>
          </div>
        </section>

        <section className="bg-white dark:bg-gray-900 rounded-3xl border border-gray-200/80 dark:border-gray-800 p-6 sm:p-8 mb-5">
          <h2 className="text-lg font-extrabold mb-1">Ce qui n&apos;est pas effacé</h2>
          <p className="text-xs text-gray-500 dark:text-gray-400 font-medium mb-4">
            Voici ce qui reste après la suppression du compte.
          </p>
          <div className="space-y-4">
            {DONNEES_NON_EFFACEES.map((d) => (
              <div key={d.quoi} className="border-l-2 border-gray-200 dark:border-gray-700 pl-4">
                <p className="text-sm font-extrabold">{d.quoi}</p>
                <p className="text-xs text-gray-600 dark:text-gray-400 leading-relaxed mt-0.5">{d.texte}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="bg-white dark:bg-gray-900 rounded-3xl border border-gray-200/80 dark:border-gray-800 p-6 sm:p-8">
          <h2 className="text-lg font-extrabold mb-3">Une question ?</h2>
          <p className="text-sm text-gray-700 dark:text-gray-300 leading-relaxed">
            Écrivez à{" "}
            <a
              href="mailto:facilitefacile@gmail.com"
              className="font-extrabold text-emerald-700 dark:text-[#10E688] underline underline-offset-2"
            >
              facilitefacile@gmail.com
            </a>
            . Le détail des données que nous traitons et des services qui les reçoivent figure dans notre{" "}
            <Link
              href="/confidentialite"
              className="font-extrabold text-emerald-700 dark:text-[#10E688] underline underline-offset-2"
            >
              politique de confidentialité
            </Link>
            .
          </p>
        </section>

        <p className="text-[11px] text-gray-400 mt-8">Dernière mise à jour : 18 décembre 2026.</p>
      </main>
    </div>
  );
}
