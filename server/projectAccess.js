// Compartir proyecto (SH1, 2026-12-08): el dueño o un invitado del equipo (forge_project_collaborators, status 'accepted')
// editan el MISMO proyecto. Solo el dueño lo borra y decide con quién se comparte.

/** ¿userId es invitado aceptado de projectId? Ante un error de lectura responde false (falla cerrado). */
export async function isProjectMember(db, projectId, userId) {
  if (!db || !projectId || !userId) return false;
  try {
    const { data, error } = await db.from('forge_project_collaborators').select('id')
      .eq('project_id', projectId).eq('user_id', userId).eq('status', 'accepted').limit(1);
    return !error && (data?.length ?? 0) > 0;
  } catch {
    return false;
  }
}

/**
 * Las rutas que ya pasaron requireProjectOwnership vuelven a mirar el dueño del proyecto que leen.
 * Ese chequeo deja pasar al dueño, o al invitado que requireProjectOwnership ya aceptó en ESTA petición (req.memberOf).
 */
export const mayEditProject = (req, project) => !!project && (project.user_id === req.userId || req.memberOf === project.id);

/** Solo admins y devs se pueden invitar. */
export const SHAREABLE_ROLES = ['admin', 'dev'];

/** De los ids pedidos, los que se pueden invitar: del equipo, sin repetir y sin el dueño. */
export function pickInvitees(requested, team, ownerId) {
  const ok = new Set(team.filter((p) => SHAREABLE_ROLES.includes(p.role) && p.id !== ownerId).map((p) => p.id));
  return [...new Set(Array.isArray(requested) ? requested : [])].filter((id) => typeof id === 'string' && ok.has(id));
}
