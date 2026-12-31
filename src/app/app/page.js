import { LIEN_GOOGLE_PLAY, lienAppStore } from "@/lib/lienApp";

// Page du lien unique ffacilite.com/app. Les iPhone et les Android sont redirigés par proxy.js avant d'arriver ici :
// elle sert aux ordinateurs, aux navigateurs intégrés des applications et aux robots d'aperçu (WhatsApp, Facebook…).
const TITRE = "FFacilite : l'application";
const DESCRIPTION = "Trouvez un emploi, faites votre CV et envoyez votre candidature avec votre téléphone.";
const IMAGE = { url: "/lien-app/partage.jpg", width: 1600, height: 1000, alt: "FFacilite, application mobile" };

export const metadata = {
  title: { absolute: TITRE },
  description: DESCRIPTION,
  alternates: { canonical: "/app" },
  openGraph: { title: TITRE, description: DESCRIPTION, url: "/app", siteName: "FFacilite", locale: "fr_SN", type: "website", images: [IMAGE] },
  twitter: { card: "summary_large_image", title: TITRE, description: DESCRIPTION, images: [IMAGE.url] },
};

const BOUTON =
  "flex min-h-[72px] w-full flex-col items-center justify-center rounded-2xl bg-gray-900 px-4 py-3 text-white shadow-md hover:bg-black dark:bg-white dark:text-gray-900 dark:hover:bg-gray-100 focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-emerald-700";

export default function PageApplication() {
  const lienApple = lienAppStore();
  return (
    <main className="flex flex-1 flex-col items-center justify-center bg-[#FAF6F1] px-4 py-6 text-center text-gray-900 dark:bg-zinc-950 dark:text-gray-100">
      <div className="flex w-full max-w-sm flex-col items-center gap-4">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/lien-app/mascottes.webp" alt="Les mascottes FFacilite" width={720} height={460} className="h-auto w-full max-w-[260px] rounded-3xl" />
        <h1 className="text-3xl font-extrabold tracking-tight">Application FFacilite</h1>
        <p className="text-lg leading-snug text-gray-700 dark:text-gray-300">{DESCRIPTION}</p>

        <div className="mt-1 flex w-full flex-col gap-3">
          {lienApple && (
            <a href={lienApple} className={BOUTON}>
              <span className="text-2xl font-extrabold">App Store</span>
              <span className="text-sm">iPhone et iPad</span>
            </a>
          )}
          <a href={LIEN_GOOGLE_PLAY} className={BOUTON}>
            <span className="text-2xl font-extrabold">Google Play</span>
            <span className="text-sm">Téléphones Android</span>
          </a>
        </div>

        {/* Lien ordinaire exprès : un chargement complet remet l'en-tête et le menu du site, absents de cette page. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/" className="min-h-[44px] content-center text-base font-bold text-emerald-700 underline dark:text-[#10E688]">
          Continuer sur le site
        </a>
        <p className="text-sm text-gray-600 dark:text-gray-400">Un bouton ne marche pas ? Ouvrez cette page dans Safari ou Chrome.</p>
      </div>
    </main>
  );
}
