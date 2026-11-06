// Quién puede conectar Google y quién puede prender el interruptor de un proyecto (Conectores, bloque 3). Reglas puras; server.js lee la base.

/** Admin siempre; el cliente sólo si en alguno de SUS proyectos el desarrollador prendió el interruptor; el resto del equipo no (por ahora). */
export function canConnectGoogle({ role, enabledGroupCount }) {
  if (role === 'admin') return true;
  return role === 'cliente' && enabledGroupCount > 0;
}

/** El interruptor lo mueve el admin, o un dev que esté en ESE grupo. */
export function canToggleGoogle({ role, isMember }) {
  return role === 'admin' || (role === 'dev' && isMember === true);
}
