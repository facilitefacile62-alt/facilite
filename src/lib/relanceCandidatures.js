// La relance « toujours en cours d'examen » parle d'un recruteur : elle ne part que si un recruteur vérifié peut vraiment
// répondre dans Facilité. Une offre publiée par Facilité pour une entreprise sans compte n'en a pas.
export async function recruteursPouvantRepondre(admin) {
  const [{ data: verifies, error }, { data: admins, error: erreurRoles }] = await Promise.all([
    admin.from("profiles").select("id").contains("badges", ["verified_recruiter"]),
    admin.from("user_roles").select("user_id").eq("role", "admin"),
  ]);
  if (error || erreurRoles) throw error || erreurRoles;
  const exclus = new Set((admins || []).map((a) => a.user_id));
  return (verifies || []).map((p) => p.id).filter((id) => !exclus.has(id));
}
