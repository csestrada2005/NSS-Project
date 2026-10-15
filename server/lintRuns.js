/**
 * Fila de forge_lint_runs (2c, 2026-10-15): lo que el revisor por dirección
 * encontró en una generación, lo que arregló sin IA, lo reparado y lo que quedó.
 * Para ver qué regla falla siempre en qué dirección (prompt o contrato).
 */
const COUNTS_OK = (o) => o && typeof o === 'object' && !Array.isArray(o) &&
  Object.entries(o).length <= 40 &&
  // Claves: regla (`button-radius`) o, en la revisión visual, pieza de kit con versión (`kit-escena-scrollscenes-1.1.0`).
  Object.entries(o).every(([k, v]) => /^[a-z0-9.-]{1,60}$/.test(k) && Number.isInteger(v) && v >= 0 && v < 10000);
const INT_OK = (n) => Number.isInteger(n) && n >= 0 && n < 10000;

export function buildLintRun(projectId, body) {
  const direction = typeof body.direction === 'string' && /^[a-z-]+@\d+$/.test(body.direction) ? body.direction : null;
  // 'visual' (2026-10-15): la revisión de la página pintada (lo encontrado y lo reparado).
  const lane = body.lane === 'plan' || body.lane === 'edit' || body.lane === 'visual' ? body.lane : null;
  if (!direction || !lane) return { error: 'bad_direction_or_lane' };
  if (!COUNTS_OK(body.found) || !COUNTS_OK(body.remaining)) return { error: 'bad_counts' };
  if (!INT_OK(body.autoFixed) || !INT_OK(body.repaired)) return { error: 'bad_counts' };
  return {
    row: {
      project_id: projectId,
      direction,
      lane,
      found: body.found,
      auto_fixed: body.autoFixed,
      repaired: body.repaired,
      remaining: body.remaining,
    },
  };
}
