// ---------------------------------------------------------------------------
// Historial de cambios del CRM (C4): lo que escribe el SERVIDOR en crm_audit_log (reasignar, roles). Monto, mensualidad, cobros y pagos
// al equipo los escriben disparadores de la base (supabase/migrations/20240157…). La tabla es sólo-insertar.
// ---------------------------------------------------------------------------

export const cleanReason = (v) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 300) : null);

/** Renglón de un cambio de dueño (lead o deal). `from`/`to` = { id, name } (from puede ser null: venía del Pool). */
export function reassignEntry({ actorId, kind, id, from, to, reason }) {
  const who = (p) => (p ? { owner_id: p.id, owner_name: p.name ?? null } : null);
  return {
    actor_id: actorId, action: `${kind}_reassigned`, subject_type: kind, subject_id: id,
    lead_id: kind === 'lead' ? id : null, deal_id: kind === 'deal' ? id : null,
    old_value: who(from), new_value: who(to), reason: cleanReason(reason),
  };
}

/** Renglón de un cambio de rol. `before`/`after` = nombre del rol o null (sin rol). */
export function roleEntry({ actorId, userId, action, before, after, extra = {} }) {
  return {
    actor_id: actorId, action, subject_type: 'person', subject_id: userId, lead_id: null, deal_id: null,
    old_value: { role: before ?? null, ...extra.old }, new_value: { role: after ?? null, ...extra.new }, reason: null,
  };
}

/** Escribe el renglón. Un fallo aquí no deshace el cambio ya hecho (queda en el log del servidor para atenderlo). */
export async function writeAudit(db, entry) {
  const { error } = await db.from('crm_audit_log').insert(entry);
  if (error) console.error(`[audit] could not write ${entry.action}:`, error.message);
  return !error;
}
