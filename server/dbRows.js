// ---------------------------------------------------------------------------
// Filas de una tabla DEL PROYECTO (Ajustes → Base de datos → Esquema), 2026-10-25.
// Antes sólo se veían las columnas; para saber si "clases" tiene datos había que
// escribir SQL. Sólo lectura, sólo tablas de `public`, tope de filas.
// ---------------------------------------------------------------------------

export const ROWS_LIMIT = 50;
const TABLE = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;

/**
 * SQL de lectura para una tabla de public. El nombre se valida con una lista corta de
 * caracteres y se cita; cualquier otra cosa devuelve null (nunca se arma SQL con texto libre).
 * Pide una fila de más para saber si hay más que las mostradas.
 * @param {unknown} table
 * @returns {string | null}
 */
export function rowsSql(table) {
  if (typeof table !== 'string' || !TABLE.test(table)) return null;
  return `select * from public."${table}" limit ${ROWS_LIMIT + 1}`;
}

/**
 * @param {unknown} data resultado de la consulta (arreglo de filas, o nada si la tabla está vacía)
 * @returns {{ rows: Record<string, unknown>[], truncated: boolean }}
 */
export function shapeRows(data) {
  const all = Array.isArray(data) ? data : [];
  return { rows: all.slice(0, ROWS_LIMIT), truncated: all.length > ROWS_LIMIT };
}
