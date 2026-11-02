// Finanzas (CRM bloque 7c-F1). Puro: meses y totales, sin red ni reloj. Un mes se escribe 'AAAA-MM-01'.

export interface CostRow { id: string; kind: 'fijo' | 'variable'; name: string; amount: number; start_month: string; end_month: string | null; source: 'manual' | 'tarjeta' }

export const monthKey = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;

export function addMonths(key: string, n: number): string {
  const [y, m] = key.split('-').map(Number);
  return monthKey(new Date(y, m - 1 + n, 1));
}

/** Los n meses que terminan en `end`, del más viejo al más nuevo. */
export function lastMonths(end: string, n: number): string[] {
  return Array.from({ length: n }, (_, i) => addMonths(end, i - (n - 1)));
}

/** ¿Este costo cuenta en ese mes? Fijo: desde su inicio hasta su fin (sin fin = sigue). Variable: sólo su mes. */
export function costAppliesTo(c: CostRow, month: string): boolean {
  if (c.kind === 'variable') return c.start_month === month;
  return c.start_month <= month && (c.end_month === null || c.end_month >= month);
}

export function monthTotals(costs: CostRow[], month: string): { fijos: number; variables: number } {
  let fijos = 0;
  let variables = 0;
  for (const c of costs) {
    if (!costAppliesTo(c, month)) continue;
    if (c.kind === 'fijo') fijos += c.amount; else variables += c.amount;
  }
  return { fijos, variables };
}

/** Ganancia del mes = cobrado - fijos - variables. */
export const profit = (income: number, t: { fijos: number; variables: number }): number => income - t.fijos - t.variables;

/** Qué parte de los costos fijos cubren las mensualidades (null si no hay costos fijos). */
export const coverage = (mrr: number, fijos: number): number | null => (fijos > 0 ? mrr / fijos : null);

// ── Rentabilidad por proyecto (F2) ──────────────────────────────────────────────────────────────────────────────
/** Comisión del vendedor: 10% de la mensualidad por mes, 3 meses mínimo (regla de Samuel, 2026-11-02). Es un ESTIMADO. */
export const COMMISSION_RATE = 0.1;
export const COMMISSION_MONTHS = 3;

export interface ProjectRow {
  group_id: string; name: string; seller: string | null; deal_value: number; monthly_amount: number; closed_at: string | null;
  forge_project_id: string | null; collected: number; credits_usd: number; credits_units: number; extras: number;
}

export function projectFigures(p: ProjectRow, usdMxn: number, alertPct: number) {
  const creditsMxn = p.credits_usd * usdMxn;
  const commission = p.monthly_amount * COMMISSION_RATE * COMMISSION_MONTHS;
  const spent = creditsMxn + p.extras;                      // lo que cuesta producirlo (sin la comisión)
  const margin = p.collected - spent - commission;
  const spentPct = p.collected > 0 ? (spent / p.collected) * 100 : null;
  // Aviso: gasta más del % permitido de lo que ha cobrado, o ya gastó sin haber cobrado nada.
  const alert = spent > 0 && (spentPct === null || spentPct > alertPct);
  return { creditsMxn, commission, spent, margin, spentPct, alert };
}
