import {
  getPoolLeads, getOwnedLeads, getMyDeals, getProjects, getPayments, getTasks, getFinanceOverview, getCreditsOverview,
  getOfficeNow, getAnalystReports, getRecentProjects, getMyGroups, getContentItems, getSellerRaw,
} from '@/services/data/supabaseData';
import { AdminService } from '@/services/AdminService';
import { buildSellerView } from '@/utils/sellerDashboard';
import { daysLeft } from '@/utils/tasks';
import { monthKey } from '@/utils/finance';
import { canAccess } from '@/utils/roleAccess';

type Text = { es: string; en: string };
export interface Stat { label: Text; value: string }
export interface LoadCtx { userId: string; unread: number; now: Date }

export interface ResumenCardDef {
  id: string;
  title: Text;
  route: string;
  /** Roles que ven la tarjeta (además de que el rol pueda abrir la ruta). */
  roles: string[];
  load: (ctx: LoadCtx) => Promise<Stat[]>;
}

const TEAM = ['admin', 'dev', 'vendedor', 'marketing', 'disenadora', 'finanzas', 'socio'];
const money = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;
const need = <T>(v: T | null): T => { if (v === null) throw new Error('load failed'); return v; };
const ok = <T>(r: { ok: true; data: T } | { ok: false }): T => { if (!r.ok) throw new Error('load failed'); return r.data; };

export const RESUMEN_CARDS: ResumenCardDef[] = [
  {
    id: 'mimes', title: { es: 'Mi mes', en: 'My month' }, route: '/deals', roles: ['vendedor'],
    load: async ({ userId, now }) => {
      const v = buildSellerView(await getSellerRaw(userId, now), now, []);
      return [{ label: { es: 'Cerrado este mes', en: 'Closed this month' }, value: money(v.closedThisMonth) }, { label: { es: 'Cobrado este mes', en: 'Collected this month' }, value: money(v.paidThisMonth) }];
    },
  },
  {
    id: 'leads', title: { es: 'Leads', en: 'Leads' }, route: '/leads', roles: ['admin', 'vendedor', 'marketing'],
    load: async ({ userId }) => {
      const [pool, mine] = await Promise.all([getPoolLeads(), getOwnedLeads(userId)]);
      return [{ label: { es: 'En el Pool', en: 'In the Pool' }, value: String(ok(pool).length) }, { label: { es: 'Míos', en: 'Mine' }, value: String(ok(mine).length) }];
    },
  },
  {
    id: 'pipeline', title: { es: 'Pipeline', en: 'Pipeline' }, route: '/deals', roles: ['admin', 'vendedor'],
    load: async () => {
      const deals = need(await getMyDeals());
      const open = deals.filter((d) => d.stage !== 'closed_won' && d.stage !== 'closed_lost');
      return [{ label: { es: 'Deals abiertos', en: 'Open deals' }, value: String(open.length) }, { label: { es: 'Ganados', en: 'Won' }, value: String(deals.filter((d) => d.stage === 'closed_won').length) }];
    },
  },
  {
    id: 'projects', title: { es: 'Proyectos', en: 'Projects' }, route: '/projects', roles: ['admin', 'vendedor'],
    load: async () => [{ label: { es: 'Proyectos', en: 'Projects' }, value: String((await getProjects(1, 1)).count) }],
  },
  {
    id: 'payments', title: { es: 'Pagos', en: 'Payments' }, route: '/finance', roles: ['admin', 'vendedor'],
    load: async () => {
      const { data } = await getPayments(1, 100);
      return [{ label: { es: 'Pendientes', en: 'Pending' }, value: String(data.filter((p) => p.status === 'pending').length) }, { label: { es: 'Vencidos', en: 'Overdue' }, value: String(data.filter((p) => p.status === 'overdue').length) }];
    },
  },
  {
    id: 'finanzas', title: { es: 'Finanzas', en: 'Finance' }, route: '/finanzas', roles: ['admin', 'finanzas'],
    load: async ({ now }) => {
      const m = monthKey(now);
      const o = need(await getFinanceOverview(m, m));
      return [{ label: { es: 'Por cobrar', en: 'To collect' }, value: money(o.pending_total) }, { label: { es: 'Vencido', en: 'Overdue' }, value: money(o.overdue_total) }, { label: { es: 'Mensualidades (MRR)', en: 'Monthly fees (MRR)' }, value: money(o.mrr) }];
    },
  },
  {
    id: 'credits', title: { es: 'Créditos', en: 'Credits' }, route: '/credits', roles: ['admin'],
    load: async () => {
      const o = need(await getCreditsOverview());
      return [{ label: { es: 'Proyectos con créditos', en: 'Projects with credits' }, value: String(o.rows.length) }, { label: { es: 'Solicitudes', en: 'Requests' }, value: String(o.requests.length) }];
    },
  },
  {
    id: 'approvals', title: { es: 'Aprobaciones', en: 'Approvals' }, route: '/approvals', roles: ['admin'],
    load: async () => [{ label: { es: 'Solicitudes pendientes', en: 'Pending requests' }, value: String((await AdminService.getPendingUsers()).length) }],
  },
  {
    id: 'analyst', title: { es: 'Analista', en: 'Analyst' }, route: '/analyst', roles: ['admin'],
    load: async () => {
      const reports = need(await getAnalystReports());
      const last = reports[0];
      return [{ label: { es: 'Último reporte', en: 'Last report' }, value: last ? last.created_at.slice(0, 10) : '—' }, { label: { es: 'Hallazgos', en: 'Findings' }, value: String(last?.findings.length ?? 0) }];
    },
  },
  {
    id: 'forge', title: { es: 'Forge', en: 'Forge' }, route: '/forge', roles: ['admin', 'dev'],
    load: async () => [{ label: { es: 'Proyectos recientes', en: 'Recent projects' }, value: String((await getRecentProjects()).length) }],
  },
  {
    id: 'myprojects', title: { es: 'Mis proyectos', en: 'My projects' }, route: '/my-projects', roles: ['dev'],
    load: async () => [{ label: { es: 'Proyectos', en: 'Projects' }, value: String(need(await getMyGroups()).filter((g) => g.kind === 'project').length) }],
  },
  {
    id: 'content', title: { es: 'Contenido', en: 'Content' }, route: '/content', roles: ['admin', 'marketing', 'disenadora'],
    load: async () => [{ label: { es: 'Piezas', en: 'Items' }, value: String(need(await getContentItems()).length) }],
  },
  {
    id: 'tasks', title: { es: 'Tareas', en: 'Tasks' }, route: '/tasks', roles: TEAM,
    load: async ({ userId, now }) => {
      const open = need(await getTasks(userId)).filter((t) => t.status === 'pendiente' || t.status === 'en_curso');
      return [{ label: { es: 'Pendientes', en: 'Open' }, value: String(open.length) }, { label: { es: 'Vencidas', en: 'Overdue' }, value: String(open.filter((t) => (daysLeft(t.due_date, now) ?? 0) < 0).length) }];
    },
  },
  {
    id: 'office', title: { es: 'Oficina virtual', en: 'Virtual office' }, route: '/office', roles: TEAM,
    load: async () => [{ label: { es: 'Conectados ahora', en: 'Online now' }, value: String(need(await getOfficeNow()).length) }],
  },
  {
    id: 'notifications', title: { es: 'Notificaciones', en: 'Notifications' }, route: '/notifications', roles: TEAM,
    load: async ({ unread }) => [{ label: { es: 'Sin leer', en: 'Unread' }, value: String(unread) }],
  },
];

/** Las tarjetas que ve un rol, en orden: sólo las de su rol cuya pantalla completa también puede abrir. */
export const cardsFor = (role: string | null | undefined): ResumenCardDef[] =>
  RESUMEN_CARDS.filter((c) => !!role && c.roles.includes(role) && canAccess(role, c.route));
