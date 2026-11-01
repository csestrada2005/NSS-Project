// Cálculo del dashboard del vendedor (CRM bloque 2b-3). Funciones puras: reciben filas ya filtradas por la base (RLS) y la
// fecha de hoy; no tocan red ni reloj, así se prueban sin nada.

export interface SellerRaw {
  leads: { id: string; name: string; status: string | null; created_at: string }[];
  deals: { id: string; title: string; value: number; stage: string; monthly_amount: number | null; deadline: string | null; closed_at: string | null }[];
  paidThisMonth: number;
  tasks: { id: string; title: string; due_date: string | null }[];
  target: number | null;
}

export type TodayItem =
  | { kind: 'deal_deadline'; id: string; title: string; days: number }   // days < 0 = vencido
  | { kind: 'lead_stale'; id: string; title: string; days: number }
  | { kind: 'task'; id: string; title: string; days: number | null };

export interface SellerView {
  activeLeads: number;
  openDeals: number;
  openValue: number;
  closedThisMonth: number;
  paidThisMonth: number;
  target: number | null;
  progress: number | null;           // 0..1 (tope 1), null si no hay meta
  today: TodayItem[];
  months: { key: string; label: string; total: number }[];   // últimos 6, el actual al final
  monthlyToCollect: { id: string; title: string; monthly: number }[];
}

const OPEN = ['proposal', 'negotiation', 'prospecting', 'qualification'];
const DAY = 86_400_000;
export const STALE_LEAD_DAYS = 3;
export const DEADLINE_WINDOW_DAYS = 7;

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
/** 'YYYY-MM-DD' se lee como día LOCAL (new Date('2026-11-05') sería UTC y puede caer en el día anterior). */
const localDay = (s: string) => { const [y, m, d] = s.slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d).getTime(); };

export function buildSellerView(raw: SellerRaw, now: Date, monthNames: string[]): SellerView {
  const today0 = startOfDay(now);
  const thisMonth = monthKey(now);

  const openDeals = raw.deals.filter((d) => OPEN.includes(d.stage));
  const won = raw.deals.filter((d) => d.stage === 'closed_won');
  const closedThisMonth = won.filter((d) => d.closed_at && monthKey(new Date(d.closed_at)) === thisMonth).reduce((s, d) => s + Number(d.value || 0), 0);

  const months = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - (5 - i), 1);
    return { key: monthKey(d), label: monthNames[d.getMonth()], total: 0 };
  });
  for (const d of won) {
    const m = d.closed_at && months.find((x) => x.key === monthKey(new Date(d.closed_at!)));
    if (m) m.total += Number(d.value || 0);
  }

  const today: TodayItem[] = [];
  for (const d of openDeals) {
    if (!d.deadline) continue;
    const days = Math.round((localDay(d.deadline) - today0) / DAY);
    if (days <= DEADLINE_WINDOW_DAYS) today.push({ kind: 'deal_deadline', id: d.id, title: d.title, days });
  }
  for (const l of raw.leads) {
    if ((l.status ?? 'new') !== 'new') continue;
    const days = Math.floor((today0 - startOfDay(new Date(l.created_at))) / DAY);
    if (days > STALE_LEAD_DAYS) today.push({ kind: 'lead_stale', id: l.id, title: l.name, days });
  }
  for (const t of raw.tasks) today.push({ kind: 'task', id: t.id, title: t.title, days: t.due_date ? Math.round((localDay(t.due_date) - today0) / DAY) : null });
  // Lo más urgente primero: vencidos y próximos (deals y tareas) por fecha; después los leads fríos, el más viejo antes.
  const rank = (i: TodayItem) => (i.kind === 'lead_stale' ? 100000 - i.days : i.days ?? 50000);
  today.sort((x, y) => rank(x) - rank(y));

  return {
    activeLeads: raw.leads.filter((l) => l.status !== 'not_interested').length,
    openDeals: openDeals.length,
    openValue: openDeals.reduce((s, d) => s + Number(d.value || 0), 0),
    closedThisMonth,
    paidThisMonth: raw.paidThisMonth,
    target: raw.target,
    progress: raw.target && raw.target > 0 ? Math.min(1, closedThisMonth / raw.target) : null,
    today,
    months,
    monthlyToCollect: won.filter((d) => Number(d.monthly_amount) > 0).map((d) => ({ id: d.id, title: d.title, monthly: Number(d.monthly_amount) })),
  };
}
