import { supabase } from '@/lib/supabase';

// Notifications réelles — table `public.notifications`
// (supabase/migrations/20260814030000_notifications.sql). La RLS limite la
// lecture à ses propres lignes (`user_id = auth.uid()`) et SELECT est le
// seul droit accordé à `authenticated` : le marquage « lu » passe par la
// fonction SECURITY DEFINER `mark_notification_read(notification_id)`
// (20260814040000), jamais par un UPDATE direct.
//
// Ce module remplace la liste d'exemple qui vivait dans
// PanneauNotifications : la table existe depuis le 14/08/2026, le
// commentaire « aucune table dédiée n'existe encore » était périmé.

export type TypeNotification =
  | 'jobs'
  | 'posts'
  | 'mentions'
  | 'candidature'
  | 'reponse'
  | 'badge'
  | 'message'
  | 'system'
  // Un administrateur a déposé (ou proposé) un document, CV ou lettre, dans l'espace de la personne (table document_deliveries, déclencheur notify_document_delivery).
  | 'document_delivery'
  | 'document_access';

export type NotificationFacilite = {
  id: string;
  type: TypeNotification;
  contenu: string;
  lien: string | null;
  lue: boolean;
  creeLe: string;
};

type LigneNotification = {
  id: string;
  type: string;
  content: string;
  link: string | null;
  is_read: boolean;
  created_at: string;
};

// Pastille par type, comme la maquette « Notifications » (image 42) : la
// couleur porte la nature de l'événement, elle n'est pas décorative.
export const COULEUR_TYPE: Record<TypeNotification, string> = {
  jobs: '#2563EB',
  posts: '#2563EB',
  mentions: '#8B5CF6',
  candidature: '#8B5CF6',
  reponse: '#10B981',
  badge: '#F59E0B',
  message: '#10B981',
  system: '#DC2626',
  document_delivery: '#0EA5E9',
  document_access: '#0EA5E9',
};

function versNotification(r: LigneNotification): NotificationFacilite {
  return {
    id: r.id,
    type: (r.type as TypeNotification) ?? 'system',
    contenu: r.content ?? '',
    lien: r.link,
    lue: r.is_read === true,
    creeLe: r.created_at,
  };
}

export async function chargerNotifications(limite = 30): Promise<NotificationFacilite[]> {
  const { data, error } = await supabase
    .from('notifications')
    .select('id, type, content, link, is_read, created_at')
    .order('created_at', { ascending: false })
    .limit(limite);
  if (error) throw new Error(error.message);
  return ((data ?? []) as LigneNotification[]).map(versNotification);
}

/** Compte réel des non lues. `head: true` : aucune ligne transférée. */
export async function compterNotificationsNonLues(): Promise<number> {
  const { count, error } = await supabase
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .eq('is_read', false);
  if (error) throw new Error(error.message);
  return count ?? 0;
}

/** Dossiers de candidature reçus et pas encore consultés (notifications « candidature » non lues) : pastille de l'onglet Profil. */
export async function compterCandidaturesNonLues(): Promise<number> {
  const { count, error } = await supabase
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .eq('type', 'candidature')
    .eq('is_read', false);
  if (error) throw new Error(error.message);
  return count ?? 0;
}

// Documents livrés par un administrateur (CV, lettre…) : la notification du candidat renvoie vers /candidat/…, celle qui revient à l'administrateur vers /admin/… (elle ne compte pas ici).
const LIEN_LIVRAISON_CANDIDAT = '/candidat/%';

/**
 * Notification de LIVRAISON destinée à la personne (lien côté candidat) : elle concerne Facilité (Profil > Documents), pas Locaux. Celle qui revient à l'administrateur (lien /admin/…)
 * n'est pas concernée.
 */
export function estLivraisonPourCandidat(n: { type: string; lien: string | null }): boolean {
  return n.type === 'document_delivery' && (n.lien ?? '').startsWith('/candidat/');
}

/** Documents déposés ou proposés par un administrateur et pas encore vus : s'ajoutent à la pastille de l'onglet Profil. */
export async function compterLivraisonsNonLues(): Promise<number> {
  const { count, error } = await supabase
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .eq('type', 'document_delivery')
    .like('link', LIEN_LIVRAISON_CANDIDAT)
    .eq('is_read', false);
  if (error) throw new Error(error.message);
  return count ?? 0;
}

/** La personne regarde Profil > Documents : ses notifications de livraison passent à « lues » (même fonction serveur que la cloche). Renvoie combien ont été marquées. */
export async function marquerLivraisonsLues(): Promise<number> {
  const { data, error } = await supabase
    .from('notifications')
    .select('id')
    .eq('type', 'document_delivery')
    .like('link', LIEN_LIVRAISON_CANDIDAT)
    .eq('is_read', false);
  if (error) throw new Error(error.message);
  const ids = ((data ?? []) as { id: string }[]).map((r) => r.id);
  await Promise.all(ids.map((id) => marquerNotificationLue(id)));
  return ids.length;
}

// Types qui annoncent un message ou un document reçu d'UNE personne précise (colonne actor_id).
const TYPES_ECHANGE_AVEC_UNE_PERSONNE = ['message', 'document_access', 'document_delivery'];

/**
 * La personne (en pratique l'administrateur) vient d'ouvrir le fil ou le document d'UN correspondant : les notifications encore non lues qui viennent de lui passent à « lues »,
 * par la même fonction serveur que la cloche. Idempotent : une notification déjà lue n'est jamais relue ni recomptée, donc ouvrir le même document dans l'app puis sur le site
 * ne fait rien de plus (aucune notification n'est créée, aucune n'est marquée deux fois). La notification de livraison destinée au candidat (lien /candidat/…) n'est pas touchée :
 * elle tombe quand il regarde Profil > Documents. Renvoie combien ont été marquées.
 */
export async function marquerNotificationsEchangeLues(acteurId: string): Promise<number> {
  if (!acteurId) return 0;
  const { data, error } = await supabase
    .from('notifications')
    .select('id, type, link')
    .eq('actor_id', acteurId)
    .in('type', TYPES_ECHANGE_AVEC_UNE_PERSONNE)
    .eq('is_read', false);
  if (error) throw new Error(error.message);
  const ids = ((data ?? []) as { id: string; type: string; link: string | null }[])
    .filter((n) => !estLivraisonPourCandidat({ type: n.type, lien: n.link }))
    .map((n) => n.id);
  await Promise.all(ids.map((id) => marquerNotificationLue(id)));
  return ids.length;
}

export async function marquerNotificationLue(id: string): Promise<void> {
  const { error } = await supabase.rpc('mark_notification_read', { notification_id: id });
  if (error) throw new Error(error.message);
}

/** Messages reçus non lus, pour la pastille de l'onglet Messages. */
export async function compterMessagesNonLus(userId: string, sansCandidatures = false): Promise<number> {
  const requete = supabase
    .from('messages')
    .select('id', { count: 'exact', head: true })
    .eq('receiver_id', userId)
    .eq('is_read', false);
  // Compte administrateur : les candidatures reçues (type OFFRE) ne comptent pas — elles passent par e-mail, pas par sa messagerie.
  const { count, error } = await (sansCandidatures ? requete.or('type_discussion.is.null,type_discussion.neq.OFFRE') : requete);
  if (error) throw new Error(error.message);
  return count ?? 0;
}

/** "9+" au-delà de 9 (règle §1.4 de la charte), rien en dessous de 1. */
export function libellePastille(n: number): string | null {
  if (!Number.isFinite(n) || n < 1) return null;
  return n > 9 ? '9+' : String(Math.trunc(n));
}
