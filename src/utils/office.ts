// Oficina virtual (CRM). Puro: de dónde sale «dónde está trabajando alguien», cuándo se avisa «sigo aquí» y cómo se muestran las horas.

export const PING_EVERY_MS = 60_000;
export const IDLE_MS = 5 * 60_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type WorkContext = { kind: 'studio'; projectId: string } | { kind: 'crm'; section: string };

/** Dónde está la persona según la ruta: un proyecto de Wyrd (studio o su hub) o una sección del CRM. */
export function contextFromPath(pathname: string): WorkContext {
  const parts = pathname.split('/').filter(Boolean);
  if (parts[0] === 'studio' && UUID.test(parts[1] ?? '')) return { kind: 'studio', projectId: parts[1].toLowerCase() };
  if (parts[0] === 'projects' && UUID.test(parts[1] ?? '') && parts[2] === 'hub') return { kind: 'studio', projectId: parts[1].toLowerCase() };
  return { kind: 'crm', section: parts[0] ?? 'inicio' };
}

/** ¿Se avisa «sigo aquí»? Sólo con la pestaña a la vista y movimiento en los últimos 5 minutos. */
export const shouldPing = (s: { visible: boolean; lastActivity: number; now: number }): boolean => s.visible && s.now - s.lastActivity < IDLE_MS;

/** 5400 -> "1 h 30 min"; 2700 -> "45 min"; menos de un minuto -> "< 1 min". */
export function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  if (mins < 1) return '< 1 min';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h === 0 ? `${m} min` : m === 0 ? `${h} h` : `${h} h ${m} min`;
}

export const SECTION_LABELS: Record<string, { en: string; es: string }> = {
  inicio: { en: 'Summary', es: 'Resumen' }, leads: { en: 'Leads', es: 'Leads' }, deals: { en: 'Deals', es: 'Deals' }, tasks: { en: 'Tasks', es: 'Pendientes' },
  groups: { en: 'Groups', es: 'Grupos' }, team: { en: 'Team', es: 'Equipo' }, roles: { en: 'Roles', es: 'Roles' }, projects: { en: 'Projects', es: 'Proyectos' },
  finance: { en: 'Payments', es: 'Pagos' }, finanzas: { en: 'Finance', es: 'Finanzas' }, credits: { en: 'Credits', es: 'Créditos' }, content: { en: 'Content', es: 'Contenido' },
  'my-projects': { en: 'My projects', es: 'Mis proyectos' }, portal: { en: 'My project', es: 'Mi proyecto' }, office: { en: 'Office', es: 'Oficina' },
  notifications: { en: 'Notifications', es: 'Notificaciones' }, settings: { en: 'Settings', es: 'Ajustes' }, forge: { en: 'Wyrd dashboard', es: 'Panel de Wyrd' },
  contacts: { en: 'Contacts', es: 'Contactos' }, metrics: { en: 'Metrics', es: 'Métricas' }, 'ai-studio': { en: 'Forge', es: 'Forge' }, proposals: { en: 'Proposals', es: 'Propuestas' },
  meetings: { en: 'Meetings', es: 'Juntas' }, folders: { en: 'Folders', es: 'Carpetas' }, rules: { en: 'Wyrd rules', es: 'Reglas de Wyrd' }, plans: { en: 'Client plans', es: 'Plan de clientes' },
  clients: { en: 'Clients', es: 'Clientes' }, analyst: { en: 'Analyst', es: 'Analista' }, audit: { en: 'History', es: 'Historial' }, errors: { en: 'Errors', es: 'Errores' },
  sites: { en: 'Sites', es: 'Sitios' }, approvals: { en: 'Approvals', es: 'Aprobaciones' },
};

export interface HourRow { user_id: string; name: string | null; role: string | null; kind: 'studio' | 'crm'; project_id: string | null; project_name: string | null; section: string | null; seconds: number }

/** "Dónde" en texto: el proyecto de Wyrd o la sección del CRM. */
export function whereLabel(r: { kind: 'studio' | 'crm'; project_name: string | null; section: string | null }, lang: 'en' | 'es'): string {
  if (r.kind === 'studio') return `${r.project_name ?? (lang === 'es' ? 'Proyecto de Wyrd' : 'Wyrd project')} (Wyrd)`;
  const s = r.section ?? 'inicio';
  return SECTION_LABELS[s]?.[lang] ?? s;
}

/** Junta las filas por persona: total y desglose por lugar, de más a menos horas. */
export function groupHours(rows: HourRow[]): { user_id: string; name: string | null; role: string | null; total: number; rows: HourRow[] }[] {
  const by = new Map<string, { user_id: string; name: string | null; role: string | null; total: number; rows: HourRow[] }>();
  for (const r of rows) {
    const g = by.get(r.user_id) ?? { user_id: r.user_id, name: r.name, role: r.role, total: 0, rows: [] };
    g.total += r.seconds;
    g.rows.push(r);
    by.set(r.user_id, g);
  }
  const out = [...by.values()];
  out.forEach((g) => g.rows.sort((a, b) => b.seconds - a.seconds));
  return out.sort((a, b) => b.total - a.total);
}

/** Fecha local AAAA-MM-DD, `back` días antes de `now`. */
export function localDay(now: Date, back = 0): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
