// ---------------------------------------------------------------------------
// reassign — el admin pasa un lead o un deal a otro vendedor (CRM bloque 2c-2). Regla pura; server.js lee, llama y escribe
// con la llave de servidor (así también puede avisar a los dos vendedores, que desde el navegador no se podría).
// ---------------------------------------------------------------------------

export const REASSIGN_KINDS = Object.freeze(['lead', 'deal']);
/** Quién puede RECIBIR un lead o deal: vendedores y admins (que también venden). */
export const ASSIGNEE_ROLES = Object.freeze(['vendedor', 'admin']);

/**
 * @param {{ kind: string, row: object|null, toProfile: {id:string, role:string|null, full_name?:string|null, email?:string|null}|null, now?: string }} input
 *   `row` = contacts (kind lead: id, name, type, owner_id) o deals (kind deal: id, title, user_id).
 * @returns {{ ok: true, table: string, update: object, notifications: object[] } | { ok: false, status: number, error: string }}
 */
export function planReassign({ kind, row, toProfile, now = new Date().toISOString() }) {
  if (!REASSIGN_KINDS.includes(kind)) return { ok: false, status: 400, error: 'kind must be "lead" or "deal"' };
  if (!row) return { ok: false, status: 404, error: `${kind} not found` };
  if (kind === 'lead' && row.type !== 'lead') return { ok: false, status: 400, error: 'Contact is not a lead' };
  if (!toProfile) return { ok: false, status: 404, error: 'Assignee not found' };
  if (!ASSIGNEE_ROLES.includes(toProfile.role)) return { ok: false, status: 400, error: 'Assignee must be a seller or an admin' };

  const previousOwner = kind === 'lead' ? row.owner_id : row.user_id;
  if (previousOwner === toProfile.id) return { ok: false, status: 409, error: 'Already assigned to that person' };

  const name = kind === 'lead' ? row.name : row.title;
  const notifications = [{
    user_id: toProfile.id,
    type: `${kind}_assigned`,
    title: kind === 'lead' ? 'A lead was assigned to you' : 'A deal was assigned to you',
    body: `"${name}" is now yours.`,
    read: false,
  }];
  if (previousOwner) {
    notifications.push({
      user_id: previousOwner,
      type: `${kind}_reassigned`,
      title: kind === 'lead' ? 'A lead was moved to someone else' : 'A deal was moved to someone else',
      body: `"${name}" is no longer yours.`,
      read: false,
    });
  }
  return kind === 'lead'
    // Asignar un lead lo saca del Pool si estaba ahí: queda como si el vendedor lo hubiera tomado.
    ? { ok: true, table: 'contacts', update: { owner_id: toProfile.id, in_pool: false, claimed_at: now }, notifications }
    : { ok: true, table: 'deals', update: { user_id: toProfile.id }, notifications };
}
