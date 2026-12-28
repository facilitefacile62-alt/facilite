import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { getPrimaryOfferImage } from '@/lib/offerMedia';

export type OffreDetail = {
  id: string;
  titre: string;
  entreprise: string;
  localisation: string;
  contrat: string;
  salaire: string;
  description: string;
  posted: string;
  logoBg: string;
  logo: string;
  posterUri?: string;
  rawImage?: unknown;
  audioUrl?: string;
  contactEmail?: string;
  contactPhone?: string;
  externalLink?: string;
  applicationUrl?: string;
  applicationEmail?: string;
  /** false = le recruteur est en formule Gratuit : aucune candidature dans Facilité (colonne ajoutée aux lectures avec la migration). */
  candidaturesDansFacilite?: boolean;
  contactWhatsapp?: string;
  deadline?: string;
  applicantsCount: number;
};

const TEINTES = ['#2563EB', '#10B981', '#F59E0B', '#8B5CF6', '#EC4899'];

function initiales(nom: string): string {
  const mots = nom.trim().split(/\s+/).filter(Boolean);
  if (mots.length === 0) return 'FA';
  if (mots.length === 1) return mots[0].slice(0, 2).toUpperCase();
  return (mots[0][0] + mots[1][0]).toUpperCase();
}

function teinte(id: string): string {
  let somme = 0;
  for (let i = 0; i < id.length; i++) somme += id.charCodeAt(i);
  return TEINTES[somme % TEINTES.length];
}

function dateRelative(iso: string): string {
  if (!iso) return "Récemment";
  const diffMs = Date.now() - new Date(iso).getTime();
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 60) return minutes <= 1 ? "à l'instant" : `il y a ${minutes} min`;
  const heures = Math.floor(diffMs / 3_600_000);
  if (heures < 24) return `il y a ${heures} h`;
  const jours = Math.floor(heures / 24);
  if (jours < 30) return `il y a ${jours} j`;
  const mois = Math.floor(jours / 30);
  return `il y a ${mois} mois`;
}

export function useOffreDetail(id: string | undefined) {
  const [offre, setOffre] = useState<OffreDetail | null>(null);
  const [erreur, setErreur] = useState(false);

  useEffect(() => {
    if (!id) return;
    let annule = false;

    async function charger() {
      try {
        const [{ data, error }, compteur] = await Promise.all([
          supabase
            .from('job_offers')
            .select('id, title, company, location, contract_type, salary_range, description, contact_email, contact_phone, contact_whatsapp, external_link, application_url, application_email, deadline, image_url, audio_url, created_at, candidatures_dans_facilite')
            .eq('id', id)
            .single(),
          // Compteur réel via la fonction du site : la RLS de candidatures
          // ne laisse voir que SES PROPRES lignes, un select direct renverrait
          // presque toujours 0 (voir OffreApplySection côté web).
          supabase.rpc('compter_candidatures_par_offre', { p_offres: [id] }),
        ]);

        if (error || !data) {
          if (!annule) setErreur(true);
          return;
        }

        if (!annule) {
          setOffre({
            id: data.id,
            titre: data.title || 'Offre',
            entreprise: data.company || 'Entreprise',
            localisation: data.location || 'Sénégal',
            contrat: data.contract_type || 'CDI',
            salaire: data.salary_range || 'Non précisé',
            description: data.description || 'Aucune description fournie pour cette offre.',
            posted: dateRelative(data.created_at),
            logoBg: teinte(data.id),
            logo: initiales(data.company || ''),
            posterUri: getPrimaryOfferImage(data.image_url),
            rawImage: data.image_url,
            audioUrl: (data.audio_url as string | null) || undefined,
            contactEmail: data.contact_email || undefined,
            contactPhone: data.contact_phone || undefined,
            externalLink: data.external_link || undefined,
            applicationUrl: data.application_url || undefined,
            applicationEmail: data.application_email || undefined,
            candidaturesDansFacilite: data.candidatures_dans_facilite === false ? false : undefined,
            contactWhatsapp: data.contact_whatsapp || undefined,
            deadline: data.deadline || undefined,
            applicantsCount: (compteur.data as Array<{ nombre: number }> | null)?.[0]?.nombre ?? 0,
          });
          setErreur(false);
        }
      } catch (err) {
        console.error('Exception chargement de la fiche offre:', err);
        if (!annule) setErreur(true);
      }
    }

    charger();
    return () => {
      annule = true;
    };
  }, [id]);

  return { offre, erreur };
}
