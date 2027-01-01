"use client";

import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { familleDocument } from "@/lib/typeDocument";
import { apercuDuDocument } from "@/lib/vignetteWord";

/**
 * Deux lignes du début d'un Word, sous son nom. Rien pour les autres fichiers, ni si la lecture échoue.
 * Le fichier n'est lu que lorsque la ligne est visible.
 */
export default function ApercuTexteWord({ doc }) {
  const cadre = useRef(null);
  const [lignes, setLignes] = useState([]);
  const estWord = familleDocument(doc) === "word";

  useEffect(() => {
    if (!estWord || !cadre.current) return undefined;
    let actif = true;
    const observateur = new IntersectionObserver((entrees) => {
      if (!entrees.some((e) => e.isIntersecting)) return;
      observateur.disconnect();
      apercuDuDocument({ id: doc.id, chemin: doc.file_url }, { stockage: supabase.storage.from("resumes"), memoire: window.localStorage }).then(
        (l) => {
          if (actif) setLignes(l);
        }
      );
    });
    observateur.observe(cadre.current);
    return () => {
      actif = false;
      observateur.disconnect();
    };
  }, [estWord, doc.id, doc.file_url]);

  if (!estWord) return null;
  return (
    <span ref={cadre} className="block min-h-px">
      {lignes.map((ligne, i) => (
        <span key={i} className="block truncate text-[11px] leading-4 text-gray-500">
          {ligne}
        </span>
      ))}
    </span>
  );
}
