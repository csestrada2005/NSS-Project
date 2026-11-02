// Eliminar a una persona (admin, desde Roles). Es DEFINITIVO, así que sólo se permite cuando no arrastra nada:
//  - nunca a uno mismo ni a otro admin (primero se le quita el acceso);
//  - nunca si tiene proyectos de Wyrd (borrar su cuenta los borraría);
//  - si tiene historial en el CRM (tareas, mensajes, leads, deals…), la base lo impide y se explica; para esos casos existe «Quitar acceso».

export function planUserDelete({ actorId, target }) {
  if (!target) return { ok: false, status: 404, code: 'not_found', error: 'User not found' };
  if (target.id === actorId) return { ok: false, status: 400, code: 'self', error: 'You cannot delete yourself' };
  if (target.role === 'admin') return { ok: false, status: 409, code: 'is_admin', error: 'Remove this admin\'s access first' };
  return { ok: true };
}

/** El error de la base al borrar la cuenta: una llave foránea (historial que la referencia) no es un fallo del servidor. */
export function isForeignKeyError(err) {
  const text = `${err?.code ?? ''} ${err?.status ?? ''} ${err?.message ?? ''}`.toLowerCase();
  return text.includes('23503') || text.includes('foreign key') || text.includes('violates') || text.includes('database error deleting user');
}
