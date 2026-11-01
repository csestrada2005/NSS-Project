// Tabla «Equipo» del admin (CRM bloque 2c-1). Funciones puras: reciben lo que la base entrega al admin y la fecha de hoy.

export interface TeamProfileLite { id: string; full_name: string | null; email: string | null; role: string | null; last_seen: string | null }
export interface TeamRow {
  id: string;
  name: string;
  email: string | null;
  role: string;
  lastSeen: string | null;
  isSeller: boolean;
  leads: number;
  openDeals: number;
  closedThisMonth: number;
  target: number | null;
}

export interface TeamBusiness {
  leads: { owner_id: string; status: string | null }[];
  deals: { user_id: string; stage: string; value: number; closed_at: string | null }[];
  targets: { user_id: string; target: number }[];
}

const OPEN = ['proposal', 'negotiation', 'prospecting', 'qualification'];
const monthKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}`;

export function buildTeamRows(profiles: TeamProfileLite[], biz: TeamBusiness, now: Date): TeamRow[] {
  const thisMonth = monthKey(now);
  return profiles
    .filter((p) => p.role)   // sin rol = todavía no es del equipo (aparece en «Roles»)
    .map((p) => {
      const isSeller = p.role === 'vendedor';
      const deals = biz.deals.filter((d) => d.user_id === p.id);
      return {
        id: p.id,
        name: p.full_name?.trim() || p.email || '—',
        email: p.email,
        role: p.role as string,
        lastSeen: p.last_seen,
        isSeller,
        leads: biz.leads.filter((l) => l.owner_id === p.id && l.status !== 'not_interested').length,
        openDeals: deals.filter((d) => OPEN.includes(d.stage)).length,
        closedThisMonth: deals.filter((d) => d.stage === 'closed_won' && d.closed_at && monthKey(new Date(d.closed_at)) === thisMonth).reduce((s, d) => s + Number(d.value || 0), 0),
        target: biz.targets.find((t) => t.user_id === p.id)?.target ?? null,
      };
    })
    // Vendedores primero (es lo que el admin vigila), luego por nombre.
    .sort((a, b) => Number(b.isSeller) - Number(a.isSeller) || a.name.localeCompare(b.name));
}

/** «hace 3 h», «hace 2 d»… sin librerías. */
export function ago(iso: string | null, now: Date, lang: 'en' | 'es'): string {
  if (!iso) return lang === 'es' ? 'nunca' : 'never';
  const min = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 60000));
  const [n, u] = min < 60 ? [min, 'min'] : min < 1440 ? [Math.round(min / 60), 'h'] : [Math.round(min / 1440), 'd'];
  return min < 1 ? (lang === 'es' ? 'ahora' : 'now') : lang === 'es' ? `hace ${n} ${u}` : `${n} ${u} ago`;
}
