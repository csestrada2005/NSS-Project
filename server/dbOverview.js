// ---------------------------------------------------------------------------
// Resumen de la base DEL PROYECTO (Ajustes → Base de datos → Resumen),
// 2026-10-12. Antes el panel leía la base PRINCIPAL de Wyrd desde el navegador:
// dirección de Wyrd, "Tablas: --" (función inexistente) y los usuarios de Wyrd
// como si fueran del sitio. Ahora todo sale de la Supabase del proyecto.
// ---------------------------------------------------------------------------

/** Tablas propias del sitio (public) y personas registradas en su login. */
export const OVERVIEW_SQL = `
  select
    (select count(*) from information_schema.tables
       where table_schema = 'public' and table_type = 'BASE TABLE')::int as tables,
    (select count(*) from auth.users)::int as users
`;

const toCount = (v) => (Number.isInteger(v) && v >= 0 ? v : null);

/**
 * Corre OVERVIEW_SQL con el runner dado y mide cuánto tarda.
 * Nunca lanza: una base que no responde se reporta como connected:false.
 * @param {(sql: string) => Promise<{ data: unknown, error: unknown }>} runSql
 * @param {() => number} [now]
 * @returns {Promise<{ provisioned: true, connected: boolean, latencyMs: number | null, tables: number | null, users: number | null }>}
 */
export async function readProjectOverview(runSql, now = Date.now) {
  const start = now();
  try {
    const { data, error } = await runSql(OVERVIEW_SQL);
    const latencyMs = now() - start;
    const row = Array.isArray(data) ? data[0] : null;
    if (error || !row) return { provisioned: true, connected: false, latencyMs: null, tables: null, users: null };
    return { provisioned: true, connected: true, latencyMs, tables: toCount(row.tables), users: toCount(row.users) };
  } catch {
    return { provisioned: true, connected: false, latencyMs: null, tables: null, users: null };
  }
}
