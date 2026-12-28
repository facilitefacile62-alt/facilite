/**
 * Purge des comptes dont le délai de 30 jours est passé : fichiers, puis compte, puis e-mail. Les dépendances sont passées en paramètre
 * pour que les tests tournent sur des doublures, jamais sur la vraie base.
 */
import { doitEffacer, effacerFichiersCompte } from "./fichiers.js";

// Si Apple ne répond pas, on réessaie chaque jour ; au bout d'une semaine le compte est supprimé quand même.
const DELAI_ABANDON_APPLE_MS = 7 * 24 * 3600 * 1000;

export async function purgerComptesDus({ admin, mode, envoyerEmail, revoquerApple, variablesAppleManquantes = [], maintenant = new Date(), journal = console }) {
  const { data: dus, error } = await admin
    .from("profiles")
    .select("id, is_test_account, deleted_at")
    .not("deleted_at", "is", null)
    .lte("deleted_at", maintenant.toISOString());
  if (error) throw new Error(`lecture des comptes à purger : ${error.message}`);

  const comptes = dus || [];
  const bilan = { purged: 0, errors: 0, skipped: 0, total: comptes.length, mode };
  if (comptes.length === 0) return bilan;

  // Un administrateur n'est jamais purgé par la tâche. Si on ne peut pas le vérifier, on n'efface personne.
  const { data: admins, error: erreurRoles } = await admin
    .from("user_roles")
    .select("user_id")
    .eq("role", "admin")
    .in("user_id", comptes.map((c) => c.id));
  if (erreurRoles) throw new Error(`lecture des rôles : ${erreurRoles.message}`);
  const administrateurs = new Set((admins || []).map((a) => a.user_id));

  // Sans les variables Apple, les comptes sont supprimés quand même (comme avant) : on le dit dans le journal, noms de variables seulement.
  if (!revoquerApple) {
    journal.warn(`[Purge Comptes] « Se connecter avec Apple » non révoqué : ${variablesAppleManquantes.length ? "variables absentes " + variablesAppleManquantes.join(", ") : "Apple non configuré"}.`);
  }

  for (const compte of comptes) {
    if (administrateurs.has(compte.id)) {
      journal.warn(`[Purge Comptes] Compte administrateur non purgé (${compte.id}).`);
      bilan.skipped += 1;
      continue;
    }

    // Apple avant tout le reste : si la révocation échoue, rien n'est encore effacé.
    if (revoquerApple) {
      try {
        await revoquerApple(compte.id);
      } catch (erreur) {
        const abandon = maintenant - new Date(compte.deleted_at) > DELAI_ABANDON_APPLE_MS;
        journal.error(`[Purge Comptes] Apple non révoqué (${compte.id})${abandon ? ", suppression quand même" : ""} :`, erreur.message);
        if (!abandon) {
          bilan.errors += 1;
          continue;
        }
      }
    }

    const maintenantIso = maintenant.toISOString();
    const { error: erreurArchivage } = await admin
      .from("job_offers")
      .update({ is_active: false, archived_at: maintenantIso, updated_at: maintenantIso })
      .eq("recruiter_id", compte.id)
      .is("archived_at", null);
    if (erreurArchivage) {
      journal.error(`[Purge Comptes] Échec dépublication des offres (${compte.id}) :`, erreurArchivage.message);
      bilan.errors += 1;
      continue;
    }

    // Les fichiers d'abord. En mode réel, un échec garde le compte : la tâche réessaie le lendemain.
    const effacer = doitEffacer(mode, compte);
    let fichiers = null;
    try {
      fichiers = await effacerFichiersCompte(admin, compte.id, { simuler: !effacer });
    } catch (erreur) {
      journal.error(`[Purge Comptes] Fichiers illisibles (${compte.id}) :`, erreur.message);
      if (effacer) {
        bilan.errors += 1;
        continue;
      }
    }
    if (effacer && fichiers.erreurs.length > 0) {
      journal.error(`[Purge Comptes] Fichiers non effacés (${compte.id}) :`, fichiers.erreurs.join(" | "));
      bilan.errors += 1;
      continue;
    }

    // L'adresse doit être lue avant la suppression du compte.
    const { data: lu } = await admin.auth.admin.getUserById(compte.id);
    const adresse = lu?.user?.email || null;

    // Journalisé AVANT la suppression : security_logs.target_user_id est ON DELETE SET NULL, la ligne survit sans la référence.
    await admin.rpc("log_security_event", {
      p_event_type: "account_purged",
      p_severity: "warning",
      p_actor_id: null,
      p_target_user_id: compte.id,
      p_details: fichiers
        ? { fichiers: { mode: effacer ? "reel" : "simulation", trouves: fichiers.trouves, effaces: fichiers.effaces, gardes: fichiers.gardes } }
        : {},
    });

    const { error: erreurSuppression } = await admin.auth.admin.deleteUser(compte.id);
    if (erreurSuppression) {
      journal.error(`[Purge Comptes] Échec suppression (${compte.id}) :`, erreurSuppression.message);
      bilan.errors += 1;
      continue;
    }
    bilan.purged += 1;

    if (adresse && envoyerEmail) {
      try {
        await envoyerEmail(adresse);
      } catch (erreur) {
        journal.error(`[Purge Comptes] E-mail de fin non envoyé (${compte.id}) :`, erreur.message);
      }
    }
  }

  return bilan;
}

export const SUJET_COMPTE_SUPPRIME = "Votre compte Facilité a été supprimé";

export function gabaritCompteSupprime() {
  return [
    "<p>Bonjour,</p>",
    "<p>Votre compte Facilité a été supprimé, comme demandé.</p>",
    "<p>Une candidature déjà envoyée par e-mail reste chez le recruteur.</p>",
    "<p>Si vous n'êtes pas à l'origine de cette demande, écrivez à <a href=\"mailto:facilitefacile@gmail.com\">facilitefacile@gmail.com</a>.</p>",
    "<p>L'équipe Facilité</p>",
  ].join("\n");
}
