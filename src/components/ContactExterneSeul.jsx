"use client";

import { extractOfferContactMethods, resolveOfferAction, MESSAGE_RECRUTEUR_GRATUIT, LIBELLE_CONTACT_NON_RENSEIGNE } from "@/lib/offerContact";
import { MESSAGE_CONTACT_EXTERNE } from "@/lib/contactExterne";

// Ce que voit un candidat sur l'offre d'un recruteur en formule GRATUITE (décision du 11/12/2026) : ce recruteur ne reçoit pas les candidatures dans Facilité,
// donc AUCUN formulaire « Postuler via Facilité » : seulement ses moyens de contact (e-mail, WhatsApp, lien), tels qu'il les a indiqués dans l'offre.
// Aucun mot sur les formules ni sur un prix : le candidat n'a pas à le savoir.
function contactsDe(offer) {
  const methodes = extractOfferContactMethods(offer);
  const principale = resolveOfferAction(offer);
  const liste = [];
  const ajouter = (cle, url, libelle, icone, classes) => {
    if (url && !liste.some((c) => c.url === url)) liste.push({ cle, url, libelle, icone, classes });
  };
  if (principale.url) ajouter("principal", principale.url, principale.label, principale.iconClass, principale.buttonColorClass);
  ajouter("email", methodes.emailUrl, "Écrire par e-mail", "fa-solid fa-envelope", "bg-blue-600 hover:bg-blue-700 text-white");
  ajouter("whatsapp", methodes.waUrl, "Écrire sur WhatsApp", "fa-brands fa-whatsapp", "bg-[#25D366] hover:bg-[#20bd5a] text-white");
  ajouter("lien", methodes.portalUrl, "Ouvrir le lien de l'annonce", "fa-solid fa-arrow-up-right-from-square", "bg-gray-700 hover:bg-gray-800 text-white");
  return liste;
}

export default function ContactExterneSeul({ offer }) {
  const contacts = contactsDe(offer);
  return (
    <div className="w-full" data-testid="contact-externe-seul">
      <p className="text-sm font-bold text-gray-800 dark:text-gray-100">{MESSAGE_RECRUTEUR_GRATUIT}</p>
      {contacts.length === 0 ? (
        <p className="mt-3 rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 text-sm font-bold text-gray-600">{LIBELLE_CONTACT_NON_RENSEIGNE}</p>
      ) : (
        <div className="mt-3 flex flex-col gap-3">
          {contacts.map((c) => (
            <a
              key={c.cle}
              href={c.url}
              target={c.url.startsWith("mailto:") ? undefined : "_blank"}
              rel="noopener noreferrer"
              className={`w-full py-3.5 ${c.classes || "bg-blue-600 hover:bg-blue-700 text-white"} font-black text-sm sm:text-base rounded-2xl transition flex items-center justify-center gap-2.5 shadow-lg`}
            >
              <i className={`${c.icone} text-lg`} aria-hidden="true"></i>
              <span>{c.libelle}</span>
            </a>
          ))}
        </div>
      )}
      <p className="mt-3 text-xs font-medium text-gray-500 dark:text-gray-400">{MESSAGE_CONTACT_EXTERNE}</p>
    </div>
  );
}
