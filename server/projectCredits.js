// ---------------------------------------------------------------------------
// Créditos por proyecto (CRM). Reglas PURAS: quién se cobra del saldo de un proyecto y cuándo se bloquea una acción.
// server.js sólo lee el contexto, llama a estas funciones y ejecuta lo que dicen.
//
// Quién: un desarrollador (rol `dev`) que NO es admin ni tiene la cartera «ilimitada». Todos los demás siguen exactamente
// igual que antes (cartera, crédito gratis, admin sin límite). `enforce` es el interruptor PROJECT_CREDITS_ENFORCE=off.
// ---------------------------------------------------------------------------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Un id de proyecto válido o null (viene del navegador: nunca se confía). */
export const cleanProjectId = (v) => (typeof v === 'string' && UUID.test(v.trim()) ? v.trim().toLowerCase() : null);

/** ¿Este usuario se cobra del saldo del proyecto (y no de su cartera)? */
export function isProjectBilled(ctx, enforce) {
  return !!enforce && !!ctx && ctx.isDev === true && !ctx.isAdmin && !ctx.unlimited;
}

export const NO_PROJECT_MESSAGE = 'Este proyecto no tiene créditos para ti — pídeselos al admin.';

/**
 * Revisión previa de un desarrollador. `grant` = { balance } de crm_project_credits para (proyecto, usuario), o null si no hay
 * fila. Devuelve null si NO aplica (que siga el flujo de siempre) o la decisión.
 */
export function projectPreflight(ctx, projectId, grant, { enforce, floor }) {
  if (!isProjectBilled(ctx, enforce)) return null;
  if (!projectId) return { allowed: false, reason: 'PROJECT_REQUIRED', balance: 0, message: NO_PROJECT_MESSAGE };
  const balance = grant?.balance ?? 0;
  if (balance < floor) return { allowed: false, reason: 'NO_PROJECT_CREDITS', balance, message: NO_PROJECT_MESSAGE };
  return { allowed: true, balance };
}

/**
 * Interpreta la respuesta de la función deduct_project_credits de la base y la traduce al mismo formato que usa el cobro de la
 * cartera: { balance, deducted, ... }. `row` puede venir null si la base no contestó.
 */
export function projectChargeResult(row, fallbackBalance = null) {
  if (!row) return { balance: fallbackBalance, deducted: 0 };
  if (!row.success) return { balance: row.new_balance ?? fallbackBalance, deducted: 0, insufficient: true };
  const out = { balance: row.new_balance, deducted: row.charged ?? 0 };
  if (row.partial) out.partial = true;
  return out;
}
