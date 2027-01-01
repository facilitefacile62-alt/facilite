import { APPARENCE_DOCUMENT, etiquetteDocument, familleDocument } from "@/lib/typeDocument";

/** Icône carrée d'un document de la liste : bleue avec un « W » pour Word, rouge « PDF », verte « X » pour un tableur… */
export default function IconeDocument({ doc }) {
  const { couleur, lettres, picto } = APPARENCE_DOCUMENT[familleDocument(doc)];
  return (
    <div
      className="w-11 h-11 rounded-xl text-white flex items-center justify-center flex-shrink-0 font-black"
      style={{ backgroundColor: couleur }}
      role="img"
      aria-label={etiquetteDocument(doc)}
    >
      {lettres ? <span className={lettres.length === 1 ? "text-2xl" : "text-[11px]"}>{lettres}</span> : <i className={`fa-solid ${picto} text-lg`}></i>}
    </div>
  );
}

/** « WORD », « PDF », « PHOTO »… dans la couleur de l'icône. */
export function EtiquetteDocument({ doc }) {
  const { couleur } = APPARENCE_DOCUMENT[familleDocument(doc)];
  return (
    <span className="text-white text-[11px] font-black px-2 py-0.5 rounded-md whitespace-nowrap" style={{ backgroundColor: couleur }}>
      {etiquetteDocument(doc)}
    </span>
  );
}
