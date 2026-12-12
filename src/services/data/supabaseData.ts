import { SupabaseService } from '../SupabaseService';
import type { CostRow, ProjectRow } from '@/utils/finance';
import type { HourRow } from '@/utils/office';
import type { AnalystFinding } from '@/utils/analyst';
import type { AuditEntry } from '@/utils/auditFormat';
import type { Profile, Project, Payment, DashboardKPIs, AdminKPIs, Contact, Deal, DealStageChange } from '../../types';
import { ownFileUrl } from '../../utils/fileUrl.js';   // enlaces de archivos con nuestro dominio, no supabase.co
import type { SellerRaw } from '../../utils/sellerDashboard';
import type { TeamBusiness } from '../../utils/teamStats';
import type { CrmTask } from '../../utils/tasks';

const supabase = SupabaseService.getInstance().client;

export const getRecentProjects = async (): Promise<Project[]> => {
  const { data: { user } } = await supabase.auth.getUser();
  const { data, error } = await supabase
    .from('projects')
    .select('*')
    .eq('user_id', user?.id ?? '')
    .order('created_at', { ascending: false })
    .limit(5);

  if (error) {
    console.error('Error fetching recent projects:', error);
    return [];
  }
  return (data ?? []) as Project[];
};

export const getDashboardKPIs = async (): Promise<DashboardKPIs> => {
  try {
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
    const startOfNextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1).toISOString();

    const { data: { user } } = await supabase.auth.getUser();
    const userId = user?.id ?? '';

    const [activeProjectsRes, monthlyRevenueRes, pendingPaymentsRes, pipelineLeadsRes] =
      await Promise.all([
        supabase
          .from('projects')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'active')
          .eq('user_id', userId),

        supabase
          .from('payments')
          .select('amount')
          .eq('status', 'paid')
          .eq('user_id', userId)
          .gte('created_at', startOfMonth)
          .lt('created_at', startOfNextMonth),

        supabase
          .from('payments')
          .select('amount')
          .eq('status', 'pending')
          .eq('user_id', userId),

        supabase
          .from('contacts')
          .select('id', { count: 'exact', head: true })
          .eq('type', 'lead')
          .eq('user_id', userId),
      ]);

    if (activeProjectsRes.error) console.error('Error fetching active projects count:', activeProjectsRes.error);
    if (monthlyRevenueRes.error) console.error('Error fetching monthly revenue:', monthlyRevenueRes.error);
    if (pendingPaymentsRes.error) console.error('Error fetching pending payments:', pendingPaymentsRes.error);
    if (pipelineLeadsRes.error) console.error('Error fetching pipeline leads count:', pipelineLeadsRes.error);

    const monthlyRevenue = (monthlyRevenueRes.data ?? []).reduce(
      (sum: number, row: { amount: number }) => sum + (row.amount ?? 0),
      0
    );

    const pendingPayments = (pendingPaymentsRes.data ?? []).reduce(
      (sum: number, row: { amount: number }) => sum + (row.amount ?? 0),
      0
    );

    return {
      activeProjects: activeProjectsRes.count ?? 0,
      monthlyRevenue,
      pendingPayments,
      pipelineLeads: pipelineLeadsRes.count ?? 0,
    };
  } catch (err) {
    console.error('getDashboardKPIs failed:', err);
    return { activeProjects: 0, monthlyRevenue: 0, pendingPayments: 0, pipelineLeads: 0 };
  }
};

// Admin only — fetches platform-wide data, protected by RLS admin role check.
export const getAdminKPIs = async (): Promise<AdminKPIs> => {
  try {
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
    const startOfNextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1).toISOString();

    const [totalUsersRes, activeProjectsRes, monthlyRevenueRes, pendingPaymentsRes] =
      await Promise.all([
        supabase
          .from('profiles')
          .select('id', { count: 'exact', head: true }),

        supabase
          .from('projects')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'active'),

        supabase
          .from('payments')
          .select('amount')
          .eq('status', 'paid')
          .gte('created_at', startOfMonth)
          .lt('created_at', startOfNextMonth),

        supabase
          .from('payments')
          .select('amount')
          .eq('status', 'pending'),
      ]);

    if (totalUsersRes.error) console.error('Error fetching total users:', totalUsersRes.error);
    if (activeProjectsRes.error) console.error('Error fetching active projects:', activeProjectsRes.error);
    if (monthlyRevenueRes.error) console.error('Error fetching monthly revenue:', monthlyRevenueRes.error);
    if (pendingPaymentsRes.error) console.error('Error fetching pending payments:', pendingPaymentsRes.error);

    const monthlyRevenue = (monthlyRevenueRes.data ?? []).reduce(
      (sum: number, row: { amount: number }) => sum + (row.amount ?? 0),
      0
    );

    const pendingPayments = (pendingPaymentsRes.data ?? []).reduce(
      (sum: number, row: { amount: number }) => sum + (row.amount ?? 0),
      0
    );

    return {
      totalUsers: totalUsersRes.count ?? 0,
      activeProjects: activeProjectsRes.count ?? 0,
      monthlyRevenue,
      pendingPayments,
    };
  } catch (err) {
    console.error('getAdminKPIs failed:', err);
    return { totalUsers: 0, activeProjects: 0, monthlyRevenue: 0, pendingPayments: 0 };
  }
};

export const getRecentSignups = async (): Promise<Profile[]> => {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(5);

  if (error) {
    console.error('Error fetching recent signups:', error);
    return [];
  }
  return (data ?? []) as Profile[];
};

export const getActiveProjects = async (): Promise<Project[]> => {
  const { data, error } = await supabase
    .from('projects')
    .select('*')
    .eq('status', 'active')
    .order('created_at', { ascending: false })
    .limit(5);

  if (error) {
    console.error('Error fetching active projects:', error);
    return [];
  }
  return (data ?? []) as Project[];
};

export const getClientProjects = async (): Promise<Project[]> => {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return [];

  const { data, error } = await supabase
    .from('projects')
    .select('*')
    .eq('client_profile_id', user.id)
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Error fetching client projects:', error);
    return [];
  }
  return (data ?? []) as Project[];
};

export const getClientPayments = async (projectIds: string[]): Promise<Payment[]> => {
  if (projectIds.length === 0) return [];

  const { data, error } = await supabase
    .from('payments')
    .select('*')
    .in('project_id', projectIds)
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Error fetching client payments:', error);
    return [];
  }
  return (data ?? []) as Payment[];
};

// Scoped to current user via RLS policy. No explicit filter needed.
export const getContacts = async (
  page: number = 1,
  pageSize: number = 20,
  search: string = ''
): Promise<{ data: Contact[]; count: number }> => {
  const offset = (page - 1) * pageSize;
  let query = supabase
    .from('contacts')
    .select('*', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range(offset, offset + pageSize - 1);

  if (search) {
    query = query.or(`name.ilike.%${search}%,email.ilike.%${search}%`);
  }

  const { data, error, count } = await query;

  if (error) {
    console.error('Error fetching contacts:', error);
    return { data: [], count: 0 };
  }
  return { data: (data ?? []) as Contact[], count: count ?? 0 };
};

export const createContact = async (data: {
  name: string;
  email?: string;
  phone?: string;
  type: 'lead' | 'client' | 'partner';
  status?: string;
}): Promise<Contact | null> => {
  const { data: { user } } = await supabase.auth.getUser();

  const { data: created, error } = await supabase
    .from('contacts')
    .insert({ ...data, user_id: user?.id })
    .select()
    .single();

  if (error) {
    console.error('Error creating contact:', error);
    return null;
  }
  return created as Contact;
};

export const updateContact = async (
  id: string,
  data: Partial<Pick<Contact, 'name' | 'email' | 'phone' | 'type' | 'status'>>
): Promise<Contact | null> => {
  const { data: updated, error } = await supabase
    .from('contacts')
    .update(data)
    .eq('id', id)
    .select()
    .single();

  if (error) {
    console.error('Error updating contact:', error);
    return null;
  }
  return updated as Contact;
};

export const deleteContact = async (id: string): Promise<boolean> => {
  const { error } = await supabase
    .from('contacts')
    .delete()
    .eq('id', id);

  if (error) {
    console.error('Error deleting contact:', error);
    return false;
  }
  return true;
};

// Used internally by project queries
type ProjectWithClient = Project & { contacts: { name: string } | null };

// Scoped to current user via RLS policy. No explicit filter needed.
export const getProjects = async (
  page: number = 1,
  pageSize: number = 20,
  search: string = ''
): Promise<{ data: ProjectWithClient[]; count: number }> => {
  const offset = (page - 1) * pageSize;
  let query = supabase
    .from('projects')
    .select('*, contacts(name)', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range(offset, offset + pageSize - 1);

  if (search) {
    query = query.ilike('title', `%${search}%`);
  }

  const { data, error, count } = await query;

  if (error) {
    console.error('Error fetching projects:', error);
    return { data: [], count: 0 };
  }
  return { data: (data ?? []) as ProjectWithClient[], count: count ?? 0 };
};

export const getContactsForDropdown = async (): Promise<{ id: string; name: string }[]> => {
  const { data, error } = await supabase
    .from('contacts')
    .select('id, name')
    .order('name', { ascending: true });

  if (error) {
    console.error('Error fetching contacts for dropdown:', error);
    return [];
  }
  return (data ?? []) as { id: string; name: string }[];
};

export const createProject = async (data: {
  title: string;
  description?: string;
  status: Project['status'];
  client_id?: string | null;
}): Promise<ProjectWithClient | null> => {
  const { data: { user } } = await supabase.auth.getUser();

  const { data: created, error } = await supabase
    .from('projects')
    .insert({ ...data, user_id: user?.id })
    .select('*, contacts(name)')
    .single();

  if (error) {
    console.error('Error creating project:', error);
    return null;
  }
  return created as ProjectWithClient;
};

// ─── Finance / Payments ───────────────────────────────────────────────────────

type PaymentWithProject = Payment & { projects: { title: string } | null };

// Scoped to current user via RLS policy. No explicit filter needed.
export const getPayments = async (
  page: number = 1,
  pageSize: number = 20,
  search: string = ''
): Promise<{ data: PaymentWithProject[]; count: number }> => {
  const offset = (page - 1) * pageSize;
  let query = supabase
    .from('payments')
    .select('*, projects(title)', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range(offset, offset + pageSize - 1);

  if (search) {
    query = query.or(`invoice_number.ilike.%${search}%,description.ilike.%${search}%`);
  }

  const { data, error, count } = await query;

  if (error) {
    console.error('Error fetching payments:', error);
    return { data: [], count: 0 };
  }
  return { data: (data ?? []) as PaymentWithProject[], count: count ?? 0 };
};

export const getPaymentsForClient = async (): Promise<PaymentWithProject[]> => {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return [];

  const { data: projectData, error: projectError } = await supabase
    .from('projects')
    .select('id')
    .eq('client_profile_id', user.id);

  if (projectError) {
    console.error('Error fetching client projects for payments:', projectError);
    return [];
  }

  const projectIds = (projectData ?? []).map((p: { id: string }) => p.id);
  if (projectIds.length === 0) return [];

  const { data, error } = await supabase
    .from('payments')
    .select('*, projects(title)')
    .in('project_id', projectIds)
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Error fetching client payments:', error);
    return [];
  }
  return (data ?? []) as PaymentWithProject[];
};

export const getProjectsForPaymentDropdown = async (): Promise<{ id: string; title: string }[]> => {
  const { data, error } = await supabase
    .from('projects')
    .select('id, title')
    .order('title', { ascending: true });

  if (error) {
    console.error('Error fetching projects for payment dropdown:', error);
    return [];
  }
  return (data ?? []) as { id: string; title: string }[];
};

export const getStaffFinanceKPIs = async (): Promise<{
  totalCollected: number;
  pending: number;
  overdue: number;
  monthlyRevenue: number;
}> => {
  const now = new Date();
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();

  const [collectedRes, pendingRes, overdueRes, monthlyRes] = await Promise.all([
    supabase.from('payments').select('amount').eq('status', 'paid'),
    supabase.from('payments').select('amount').eq('status', 'pending'),
    supabase.from('payments').select('amount').eq('status', 'overdue'),
    supabase.from('payments').select('amount').eq('status', 'paid').gte('created_at', startOfMonth),
  ]);

  if (collectedRes.error) console.error('Error fetching total collected:', collectedRes.error);
  if (pendingRes.error) console.error('Error fetching pending total:', pendingRes.error);
  if (overdueRes.error) console.error('Error fetching overdue total:', overdueRes.error);
  if (monthlyRes.error) console.error('Error fetching monthly revenue:', monthlyRes.error);

  const sum = (rows: { amount: number }[] | null) =>
    (rows ?? []).reduce((acc, r) => acc + (r.amount ?? 0), 0);

  return {
    totalCollected: sum(collectedRes.data),
    pending: sum(pendingRes.data),
    overdue: sum(overdueRes.data),
    monthlyRevenue: sum(monthlyRes.data),
  };
};

export const getClientFinanceKPIs = async (
  projectIds: string[]
): Promise<{ totalBilled: number; paid: number; pending: number }> => {
  if (projectIds.length === 0) return { totalBilled: 0, paid: 0, pending: 0 };

  const [billedRes, paidRes, pendingRes] = await Promise.all([
    supabase.from('payments').select('amount').in('project_id', projectIds),
    supabase.from('payments').select('amount').in('project_id', projectIds).eq('status', 'paid'),
    supabase.from('payments').select('amount').in('project_id', projectIds).eq('status', 'pending'),
  ]);

  if (billedRes.error) console.error('Error fetching total billed:', billedRes.error);
  if (paidRes.error) console.error('Error fetching paid total:', paidRes.error);
  if (pendingRes.error) console.error('Error fetching pending total:', pendingRes.error);

  const sum = (rows: { amount: number }[] | null) =>
    (rows ?? []).reduce((acc, r) => acc + (r.amount ?? 0), 0);

  return {
    totalBilled: sum(billedRes.data),
    paid: sum(paidRes.data),
    pending: sum(pendingRes.data),
  };
};

export const createPayment = async (data: {
  invoice_number?: string;
  description?: string;
  amount: number;
  status: Payment['status'];
  due_date?: string | null;
  project_id?: string | null;
  recipient_profile_id?: string | null;
}): Promise<PaymentWithProject | null> => {
  const { data: { user } } = await supabase.auth.getUser();

  const { data: created, error } = await supabase
    .from('payments')
    .insert({ ...data, user_id: user?.id })
    .select('*, projects(title)')
    .single();

  if (error) {
    console.error('Error creating payment:', error);
    return null;
  }
  return created as PaymentWithProject;
};

export const updatePayment = async (
  id: string,
  data: Partial<Pick<Payment, 'invoice_number' | 'description' | 'amount' | 'status' | 'due_date'> & { project_id?: string | null }>
): Promise<PaymentWithProject | null> => {
  const { data: updated, error } = await supabase
    .from('payments')
    .update(data)
    .eq('id', id)
    .select('*, projects(title)')
    .single();

  if (error) {
    console.error('Error updating payment:', error);
    return null;
  }
  return updated as PaymentWithProject;
};

export const deletePayment = async (id: string): Promise<boolean> => {
  const { error } = await supabase
    .from('payments')
    .delete()
    .eq('id', id);

  if (error) {
    console.error('Error deleting payment:', error);
    return false;
  }
  return true;
};

// ─── Deals ────────────────────────────────────────────────────────────────────

type DealWithContact = Deal & { contacts: { name: string } | null };

export const getDeals = async (
  page: number = 1,
  pageSize: number = 20,
  search: string = ''
): Promise<{ data: DealWithContact[]; count: number }> => {
  const offset = (page - 1) * pageSize;
  let query = supabase
    .from('deals')
    .select('*, contacts(name), status, scope_description, timeline, client_profile_id, deposit_paid, forge_project_id', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range(offset, offset + pageSize - 1);

  if (search) {
    query = query.ilike('title', `%${search}%`);
  }

  const { data, error, count } = await query;
  if (error) { console.error('Error fetching deals:', error); return { data: [], count: 0 }; }
  return { data: (data ?? []) as DealWithContact[], count: count ?? 0 };
};

export const createDeal = async (data: {
  title: string;
  value: number;
  stage: Deal['stage'];
  probability: number;
  expected_close: string | null;
  contact_id: string | null;
  client_profile_id?: string | null;
  scope_description?: string | null;
  timeline?: string | null;
}): Promise<DealWithContact | null> => {
  const { data: { user } } = await supabase.auth.getUser();
  const { data: created, error } = await supabase
    .from('deals')
    .insert({ ...data, user_id: user?.id })
    .select('*, contacts(name)')
    .single();
  if (error) { console.error('Error creating deal:', error); return null; }
  return created as DealWithContact;
};

export const updateDeal = async (
  id: string,
  data: Partial<Pick<Deal, 'title' | 'value' | 'stage' | 'probability' | 'expected_close'> & { contact_id?: string | null; client_profile_id?: string | null; scope_description?: string | null; timeline?: string | null; }>
): Promise<DealWithContact | null> => {
  const { data: updated, error } = await supabase
    .from('deals')
    .update(data)
    .eq('id', id)
    .select('*, contacts(name)')
    .single();
  if (error) { console.error('Error updating deal:', error); return null; }
  return updated as DealWithContact;
};

export const deleteDeal = async (id: string): Promise<boolean> => {
  const { data, error } = await supabase.from('deals').delete().eq('id', id).select('id');
  if (error) { console.error('Error deleting deal:', error); return false; }
  return (data?.length ?? 0) > 0;     // 0 filas = la base no lo permitió
};

export const getDealRevisions = async (dealId: string) => {
  const { data } = await supabase
    .from('deal_revisions')
    .select('*, profiles!submitted_by(full_name, role)')
    .eq('deal_id', dealId)
    .order('revision_number', { ascending: false });
  return data ?? [];
};

// ── Leads (CRM bloque 2b-1) ────────────────────────────────────────────────────────────────────────────────────
// Un lead es un contacto en el Pool (sin dueño). Tomarlo y soltarlo pasan por funciones de la base (atómicas).
export type LeadResult<T> = { ok: true; data: T } | { ok: false; reason: 'taken' | 'missing_migration' | 'forbidden' | 'error' };

const leadFail = (error: { code?: string; message?: string }): { ok: false; reason: 'taken' | 'missing_migration' | 'forbidden' | 'error' } => {
  const msg = error.message ?? '';
  // 42883/PGRST202: la función no existe · 42703: la columna no existe (falta aplicar 20240116)
  if (['42883', 'PGRST202', '42703'].includes(error.code ?? '') || /claim_lead|release_lead|in_pool|owner_id/.test(msg) && /does not exist|schema cache|Could not find/.test(msg)) {
    return { ok: false, reason: 'missing_migration' };
  }
  if (/lead_not_available|lead_not_releasable/.test(msg)) return { ok: false, reason: 'taken' };
  if (error.code === '42501') return { ok: false, reason: 'forbidden' };
  console.error('Error en leads:', error);
  return { ok: false, reason: 'error' };
};

export const LEADS_PAGE_SIZE = 25;
// Lo que pintan las tarjetas y el formulario de editar (sin claimed_at: nadie lo muestra).
const LEAD_LIST_COLS = 'id,user_id,name,email,phone,type,status,created_at,company,project_summary,source,in_pool,owner_id';
export interface LeadsPage { rows: Contact[]; total: number }
export interface LeadsQuery { page: number; search?: string }

// Quita lo que rompería el filtro `or` de PostgREST: comas, paréntesis, comodines y comillas.
const cleanSearch = (s: string) => s.replace(/[,()*%"\\]/g, ' ').trim();

type LeadFilter = (q: any) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
const poolFilter: LeadFilter = (q) => q.eq('in_pool', true).is('owner_id', null);
const ownedFilter = (ownerId?: string): LeadFilter => (q) => {
  const f = q.eq('type', 'lead').eq('in_pool', false).not('owner_id', 'is', null);
  return ownerId ? f.eq('owner_id', ownerId) : f;
};

const pageOf = async (filter: LeadFilter, { page, search }: LeadsQuery): Promise<LeadResult<LeadsPage>> => {
  const from = (Math.max(1, page) - 1) * LEADS_PAGE_SIZE;
  let q = filter(supabase.from('contacts').select(LEAD_LIST_COLS, { count: 'exact' }));
  const term = cleanSearch(search ?? '');
  if (term) q = q.or(['name', 'company', 'phone', 'email'].map((c) => `${c}.ilike.*${term}*`).join(','));
  const { data, error, count } = await q.order('created_at', { ascending: false }).order('id').range(from, from + LEADS_PAGE_SIZE - 1);
  if (error) return leadFail(error);
  return { ok: true, data: { rows: (data ?? []) as Contact[], total: count ?? 0 } };
};

const countOf = async (filter: LeadFilter): Promise<LeadResult<number>> => {
  const { count, error } = await filter(supabase.from('contacts').select('id', { count: 'exact', head: true }));
  if (error) return leadFail(error);
  return { ok: true, data: count ?? 0 };
};

export const getPoolLeadsPage = (q: LeadsQuery) => pageOf(poolFilter, q);
/** Leads con dueño. Sin `ownerId` (admin) trae los de todos; la base ya limita lo que cada rol puede ver. */
export const getOwnedLeadsPage = (q: LeadsQuery, ownerId?: string) => pageOf(ownedFilter(ownerId), q);
/** Solo cuentan: el Resumen no necesita las filas. */
export const countPoolLeads = () => countOf(poolFilter);
export const countOwnedLeads = (ownerId?: string) => countOf(ownedFilter(ownerId));

export const claimLead = async (id: string): Promise<LeadResult<Contact>> => {
  const { data, error } = await supabase.rpc('claim_lead', { p_id: id });
  if (error) return leadFail(error);
  return { ok: true, data: data as Contact };
};

export const releaseLead = async (id: string): Promise<LeadResult<Contact>> => {
  const { data, error } = await supabase.rpc('release_lead', { p_id: id });
  if (error) return leadFail(error);
  return { ok: true, data: data as Contact };
};

export const createLead = async (
  lead: { name: string; company?: string; email?: string; phone?: string; project_summary?: string; source?: string },
  toPool: boolean
): Promise<LeadResult<Contact>> => {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, reason: 'forbidden' };
  const clean = Object.fromEntries(Object.entries(lead).map(([k, v]) => [k, typeof v === 'string' && v.trim() ? v.trim() : null]));
  const { data, error } = await supabase
    .from('contacts')
    .insert({ ...clean, type: 'lead', status: 'new', user_id: user.id, in_pool: toPool })
    .select()
    .single();
  if (error) return leadFail(error);
  return { ok: true, data: data as Contact };
};

export type LeadFieldsInput = { name: string; company?: string; email?: string; phone?: string; project_summary?: string; source?: string };

/** Corrige los datos de un lead (el dueño o el admin; la base lo decide). Un campo vacío se borra. */
export const updateLead = async (id: string, lead: LeadFieldsInput): Promise<LeadResult<Contact>> => {
  const clean = Object.fromEntries(Object.entries(lead).map(([k, v]) => [k, typeof v === 'string' && v.trim() ? v.trim() : null]));
  const { data, error } = await supabase.from('contacts').update(clean).eq('id', id).select().single();
  if (error) return leadFail(error);
  return { ok: true, data: data as Contact };
};

/** Borra un lead. Sin filas borradas = la base no te dejó (no es tuyo). */
export const deleteLead = async (id: string): Promise<'ok' | 'forbidden' | 'error'> => {
  const { data, error } = await supabase.from('contacts').delete().eq('id', id).select('id');
  if (error) { console.error('Error deleting lead:', error); return 'error'; }
  return (data?.length ?? 0) > 0 ? 'ok' : 'forbidden';
};

export const updateLeadStatus = async (id: string, status: string): Promise<LeadResult<Contact>> => {
  const { data, error } = await supabase.from('contacts').update({ status }).eq('id', id).select().single();
  if (error) return leadFail(error);
  return { ok: true, data: data as Contact };
};

// ── Deals (CRM bloque 2b-2) ─────────────────────────────────────────────────────────────────────────────────────
// RLS ya limita: el vendedor ve sus deals; el admin, todos.
export type DealRow = Deal & { contacts: { name: string } | null };

export const getMyDeals = async (): Promise<DealRow[] | null> => {
  const { data, error } = await supabase.from('deals').select('*, contacts(name)').order('created_at', { ascending: false });
  if (error) { console.error('Error fetching deals:', error); return null; }
  return (data ?? []) as DealRow[];
};

/** Deal nuevo desde un lead: hereda nombre, empresa y descripción; el vendedor completa precio y plazos. */
export const createDealFromLead = async (lead: Contact): Promise<Deal | null> => {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data, error } = await supabase
    .from('deals')
    .insert({
      user_id: user.id,
      contact_id: lead.id,
      title: lead.company?.trim() || lead.name,
      value: 0,
      stage: 'proposal',
      probability: 40,
      status: 'draft',
      scope_description: lead.project_summary ?? null,
    })
    .select()
    .single();
  if (error) { console.error('Error creating deal from lead:', error); return null; }
  return data as Deal;
};

// ── Propuesta del Plan NEBU (bloque A) ───────────────────────────────────────────────────────────────────────────
// RLS: la ve y edita el vendedor dueño del deal y el admin. sent_*/valid_until los escribe sólo el servidor.
export interface ProposalFields {
  transcript: string; client_contact: string; client_company: string; client_email: string;
  promo_monthly: number; list_monthly: number; valid_days: number; components: Record<string, boolean>;
  diagnosis_said: string; diagnosis_analysis: string; ads_plan: string; agency_note: string;
}
export interface ProposalRow extends ProposalFields {
  deal_id: string; sent_at: string | null; sent_to: string | null; valid_until: string | null;
  won_scheme: 'tres' | 'dos' | 'contado' | null; won_price: 'promo' | 'lista' | null; won_total: number | null;
}
export interface ProposalDeal { id: string; user_id: string; title: string; stage: string; contacts: { name: string | null; email: string | null; company: string | null; project_summary: string | null } | null }

export const getDealForProposal = async (dealId: string): Promise<ProposalDeal | null> => {
  const { data, error } = await supabase.from('deals').select('id, user_id, title, stage, contacts(name, email, company, project_summary)').eq('id', dealId).maybeSingle();
  if (error) { console.error('Error fetching deal for proposal:', error); return null; }
  return (data as unknown as ProposalDeal | null) ?? null;
};

export const getProposal = async (dealId: string): Promise<{ ok: true; row: ProposalRow | null } | { ok: false }> => {
  const { data, error } = await supabase.from('crm_proposals').select('*').eq('deal_id', dealId).maybeSingle();
  if (error) { console.error('Error fetching proposal:', error); return { ok: false }; }
  const row = data as (ProposalRow & { promo_monthly: number | string; list_monthly: number | string; won_total: number | string | null }) | null;
  return { ok: true, row: row ? { ...row, promo_monthly: Number(row.promo_monthly), list_monthly: Number(row.list_monthly), won_total: row.won_total == null ? null : Number(row.won_total) } : null };
};

export const saveProposal = async (dealId: string, f: ProposalFields): Promise<boolean> => {
  const { error } = await supabase.from('crm_proposals').upsert({ deal_id: dealId, ...f }, { onConflict: 'deal_id' });
  if (error) console.error('Error saving proposal:', error);
  return !error;
};

/** Pide al servidor enviar la propuesta GUARDADA (el servidor lee la base, no lo que ve la pantalla). */
export const sendProposalRequest = async (dealId: string): Promise<ApiResult<{ sent_to: string; sent_at: string; valid_until: string }>> => {
  try {
    const { status, json } = await postJson(`/api/crm/proposals/${dealId}/send`);
    if (status === 200 && json.ok) return { ok: true, sent_to: String(json.sent_to), sent_at: String(json.sent_at), valid_until: String(json.valid_until) };
    return { ok: false, error: String(json.error ?? 'ERROR'), message: String(json.message ?? 'No se pudo enviar la propuesta.') };
  } catch (err) {
    console.error('Error sending proposal:', err);
    return { ok: false, error: 'NETWORK', message: 'No se pudo enviar la propuesta.' };
  }
};

/** El PDF de la propuesta GUARDADA tal como saldría hoy (para verlo antes de enviar). */
export const fetchProposalPdf = async (dealId: string): Promise<{ ok: true; blob: Blob } | { ok: false; message: string }> => {
  try {
    const { Authorization } = await SupabaseService.getInstance().getAuthHeader();
    const response = await fetch(`/api/crm/proposals/${dealId}/pdf`, { method: 'POST', headers: { Authorization } });
    if (response.ok) return { ok: true, blob: await response.blob() };
    const json = (await response.json().catch(() => ({}))) as { message?: string };
    return { ok: false, message: json.message ?? 'No se pudo armar el PDF.' };
  } catch (err) {
    console.error('Error fetching proposal pdf:', err);
    return { ok: false, message: 'No se pudo armar el PDF.' };
  }
};

export interface ProposalDraft { diagnosis_said: string; diagnosis_analysis: string; ads_plan: string; agency_note: string }

/** Pide a la IA un borrador del diagnóstico a partir del transcript GUARDADO. No guarda nada: la pantalla lo muestra para revisarlo. */
export const draftProposalRequest = async (dealId: string): Promise<ApiResult<{ draft: ProposalDraft }>> => {
  try {
    const { status, json } = await postJson(`/api/crm/proposals/${dealId}/draft`);
    if (status === 200 && json.ok && json.draft) return { ok: true, draft: json.draft as ProposalDraft };
    return { ok: false, error: String(json.error ?? 'ERROR'), message: String(json.message ?? 'No se pudo redactar el borrador.') };
  } catch (err) {
    console.error('Error drafting proposal:', err);
    return { ok: false, error: 'NETWORK', message: 'No se pudo redactar el borrador.' };
  }
};

/** «Ganado» con la forma de pago acordada: guarda la forma de pago y fija el valor del deal (la mensualidad de después se renegocia). */
export const markDealWon = async (dealId: string, won: { scheme: 'tres' | 'dos' | 'contado'; price: 'promo' | 'lista'; total: number }): Promise<boolean> => {
  const { error } = await supabase.from('crm_proposals').update({ won_scheme: won.scheme, won_price: won.price, won_total: won.total }).eq('deal_id', dealId);
  if (error) { console.error('Error saving won payment form:', error); return false; }
  return (await patchDeal(dealId, { stage: 'closed_won', probability: 100, value: won.total, monthly_amount: null })) !== null;
};

export const patchDeal = async (id: string, patch: Partial<Deal>): Promise<Deal | null> => {
  const { data, error } = await supabase.from('deals').update(patch).eq('id', id).select().single();
  if (error) { console.error('Error updating deal:', error); return null; }
  return data as Deal;
};

/** contact_id -> id del deal, para saber qué leads ya tienen deal. */
export const getDealIdsByContact = async (contactIds: string[]): Promise<Record<string, string>> => {
  if (contactIds.length === 0) return {};
  const { data, error } = await supabase.from('deals').select('id, contact_id').in('contact_id', contactIds);
  if (error) { console.error('Error fetching deals by contact:', error); return {}; }
  return Object.fromEntries((data ?? []).map((d: { id: string; contact_id: string }) => [d.contact_id, d.id]));
};

export const getDealStageHistory = async (dealId: string): Promise<DealStageChange[]> => {
  const { data, error } = await supabase.from('deal_stage_history').select('*').eq('deal_id', dealId).order('created_at', { ascending: true });
  if (error) return [];
  return (data ?? []) as DealStageChange[];
};

// ── Historial de cambios (C4): la base decide quién ve qué; null = sin acceso o falló. ──
export const getAuditFor = async (kind: 'lead' | 'deal', id: string): Promise<AuditEntry[] | null> => {
  const { data, error } = await supabase.rpc('crm_audit_for', { p_type: kind, p_id: id });
  if (error || !Array.isArray(data)) return null;
  return data as AuditEntry[];
};
export const getAuditList = async (f: { person?: string; from?: string; to?: string } = {}): Promise<AuditEntry[] | null> => {
  const { data, error } = await supabase.rpc('crm_audit_list', { p_person: f.person || null, p_from: f.from || null, p_to: f.to || null, p_limit: 200 });
  if (error || !Array.isArray(data)) return null;
  return data as AuditEntry[];
};

// ── Dashboard del vendedor (CRM bloque 2b-3) ────────────────────────────────────────────────────────────────────
// Todo se pide con la sesión del vendedor: la base ya le entrega solo lo suyo. Si una parte falla, esa parte queda vacía.
export const getSellerRaw = async (userId: string, now: Date = new Date()): Promise<SellerRaw> => {
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
  const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1).toISOString();
  const [leads, deals, paid, tasks, target] = await Promise.all([
    supabase.from('contacts').select('id, name, status, created_at').eq('type', 'lead').eq('in_pool', false).eq('owner_id', userId),
    supabase.from('deals').select('id, title, value, stage, monthly_amount, deadline, closed_at').eq('user_id', userId),
    supabase.from('payments').select('amount').eq('user_id', userId).eq('status', 'paid').gte('created_at', monthStart).lt('created_at', nextMonth),
    supabase.from('crm_tasks').select('id, title, due_date').eq('assigned_to', userId).in('status', ['pendiente', 'en_curso']),
    supabase.from('revenue_targets').select('target').eq('user_id', userId).eq('year', now.getFullYear()).eq('month', now.getMonth() + 1).limit(1),
  ]);
  return {
    leads: leads.data ?? [],
    deals: (deals.data ?? []) as SellerRaw['deals'],
    paidThisMonth: (paid.data ?? []).reduce((s: number, p: { amount: number }) => s + Number(p.amount || 0), 0),
    tasks: tasks.data ?? [],
    target: target.data?.[0]?.target != null ? Number(target.data[0].target) : null,
  };
};

// ── Equipo (CRM bloque 2c-1) ────────────────────────────────────────────────────────────────────────────────────
// Sólo el admin puede leer lo de todos (RLS); para cualquier otro rol esto vuelve vacío.
export const getTeamBusiness = async (now: Date = new Date()): Promise<TeamBusiness> => {
  const [leads, deals, targets] = await Promise.all([
    supabase.from('contacts').select('owner_id, status').eq('type', 'lead').eq('in_pool', false).not('owner_id', 'is', null),
    supabase.from('deals').select('user_id, stage, value, closed_at'),
    supabase.from('revenue_targets').select('user_id, target').eq('year', now.getFullYear()).eq('month', now.getMonth() + 1),
  ]);
  return {
    leads: (leads.data ?? []) as TeamBusiness['leads'],
    deals: (deals.data ?? []) as TeamBusiness['deals'],
    targets: (targets.data ?? []).map((t: { user_id: string; target: number }) => ({ user_id: t.user_id, target: Number(t.target) })),
  };
};

/** Fija la meta del mes de un vendedor (actualiza la que hay o crea una). Sólo admin (RLS). */
export const setMonthlyTarget = async (userId: string, target: number, now: Date = new Date()): Promise<boolean> => {
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const { data: found, error: readErr } = await supabase.from('revenue_targets').select('id').eq('user_id', userId).eq('year', year).eq('month', month).limit(1);
  if (readErr) { console.error('Error reading target:', readErr); return false; }
  const { error } = found?.[0]
    ? await supabase.from('revenue_targets').update({ target }).eq('id', found[0].id)
    : await supabase.from('revenue_targets').insert({ user_id: userId, year, month, target });
  if (error) { console.error('Error saving target:', error); return false; }
  return true;
};

// ── Pendientes (CRM bloque 2c-3) ────────────────────────────────────────────────────────────────────────────────
// RLS: cada quien ve las suyas (asignadas a él o creadas por él); el admin ve todas.
export const TASKS_PAGE_SIZE = 25;
export interface TasksPage { rows: CrmTask[]; total: number }

/** Una página de pendientes, ya en el orden de `sortTasks`: abiertas primero (done_at vacío; fecha más próxima arriba), luego hechas (la más reciente arriba). */
export const getTasksPage = async ({ page, search, assignedTo }: { page: number; search?: string; assignedTo?: string }): Promise<TasksPage | null> => {
  const from = (Math.max(1, page) - 1) * TASKS_PAGE_SIZE;
  let query = supabase.from('crm_tasks').select('*', { count: 'exact' }).neq('status', 'cancelada');
  if (assignedTo) query = query.eq('assigned_to', assignedTo);
  const term = cleanSearch(search ?? '');
  if (term) query = query.or(`title.ilike.*${term}*,detail.ilike.*${term}*`);
  const { data, error, count } = await query
    .order('done_at', { ascending: false, nullsFirst: true })
    .order('due_date', { ascending: true, nullsFirst: false })
    .order('created_at', { ascending: true })
    .order('id')
    .range(from, from + TASKS_PAGE_SIZE - 1);
  if (error) { console.error('Error fetching tasks:', error); return null; }
  return { rows: (data ?? []) as CrmTask[], total: count ?? 0 };
};

/** Para el Resumen: solo cuenta las abiertas y las vencidas (`today` = AAAA-MM-DD local). */
export const getOpenTaskCounts = async (assignedTo: string, today: string): Promise<{ open: number; overdue: number } | null> => {
  const base = () => supabase.from('crm_tasks').select('id', { count: 'exact', head: true }).eq('assigned_to', assignedTo).in('status', ['pendiente', 'en_curso']);
  const [open, overdue] = await Promise.all([base(), base().lt('due_date', today)]);
  if (open.error || overdue.error) { console.error('Error counting tasks:', open.error ?? overdue.error); return null; }
  return { open: open.count ?? 0, overdue: overdue.count ?? 0 };
};

export const createTask = async (task: { title: string; detail: string | null; due_date: string | null; assigned_to: string; created_by: string }): Promise<boolean> => {
  const { error } = await supabase.from('crm_tasks').insert(task);
  if (error) console.error('Error creating task:', error);
  return !error;
};

export const updateTask = async (id: string, patch: { status: string; done_at: string | null }): Promise<boolean> => {
  const { error } = await supabase.from('crm_tasks').update(patch).eq('id', id);
  if (error) console.error('Error updating task:', error);
  return !error;
};

export const deleteTask = async (id: string): Promise<boolean> => {
  const { data, error } = await supabase.from('crm_tasks').delete().eq('id', id).select('id');
  if (error) console.error('Error deleting task:', error);
  return !error && (data?.length ?? 0) > 0;
};

// ── Grupos y chat (CRM bloque 3b) ───────────────────────────────────────────────────────────────────────────────
// RLS: cada quien ve sólo sus grupos (el admin, todos). Los nombres vienen de crm_group_people (un vendedor no lee perfiles).
export interface CrmGroup { id: string; name: string; kind: 'project' | 'team'; deal_id: string | null; created_by: string; created_at: string }
export interface GroupMessage { id: string; group_id: string; author_id: string | null; kind: 'user' | 'system'; body: string; created_at: string; deleted_at?: string | null; file_path?: string | null; file_name?: string | null; file_type?: string | null }
export interface GroupPerson { profile_id: string; full_name: string | null; email: string | null; role: string | null }

export const getMyGroups = async (): Promise<CrmGroup[] | null> => {
  const { data, error } = await supabase.from('crm_groups').select('id, name, kind, deal_id, created_by, created_at').order('created_at', { ascending: false });
  if (error) { console.error('Error fetching groups:', error); return null; }
  return (data ?? []) as CrmGroup[];
};

/** Brief del deal para el dev (sin dinero). forge_project_id null = «Por iniciar». null = sin acceso o falló. */
export interface GroupBrief { company: string | null; scope: string | null; timeline: string | null; deadline: string | null; forge_project_id: string | null }
export const getGroupBrief = async (groupId: string): Promise<GroupBrief | null> => {
  const { data, error } = await supabase.rpc('crm_group_brief', { gid: groupId });
  if (error) { console.error('Error fetching group brief:', error); return null; }
  return (data as GroupBrief | null) ?? null;
};

/** Crea el proyecto de Wyrd desde la tarjeta del cliente (nace del dev, ya ligado al grupo). Devuelve el id o el código del error. */
export const createForgeProjectFromGroup = async (groupId: string, name: string, prompt: string): Promise<{ id: string } | { error: string }> => {
  const { data, error } = await supabase.rpc('crm_create_forge_project', { gid: groupId, p_name: name, p_prompt: prompt });
  if (error || !data) { console.error('Error creating forge project from group:', error); return { error: error?.message ?? 'UNKNOWN' }; }
  return { id: data as string };
};

/** Los archivos (no los enlaces) que subió el cliente, ya bajados como File para adjuntarlos como material. Los que no se pueden bajar se omiten. */
export const getClientFilesAsFiles = async (groupId: string): Promise<File[]> => {
  const rows = (await getClientFiles(groupId)) ?? [];
  const out: File[] = [];
  for (const f of rows) {
    if (f.kind !== 'file' || !f.path) continue;
    try {
      const url = await getClientFileUrl(f.path);
      const res = url ? await fetch(url) : null;
      if (!res?.ok) continue;
      const blob = await res.blob();
      out.push(new File([blob], f.name, { type: blob.type }));
    } catch (e) { console.error('Error downloading client file:', e); }
  }
  return out;
};

// ── Plan del cliente (un panel por proyecto: web, sistema, anuncios, mejoras, capacitación) ─────────────────────────────────────
// Todo pasa por funciones de la base que deciden por rol; el CLIENTE sólo recibe lo que se le vendió y nada interno.
export type PlanComponent = 'web' | 'sistema' | 'anuncios' | 'mejoras' | 'capacitacion';
export type PlanStatus = 'pendiente' | 'en_curso' | 'listo';
export interface PlanItem { component: PlanComponent; included: boolean; status: PlanStatus; detail: string | null; state: string; provider?: string | null }
export interface PlanEntry { id?: string; component: 'mejoras' | 'capacitacion' | 'reporte'; on_date: string; hours?: number | null; note?: string | null; mine?: boolean }
export interface PlanView {
  access: 'admin' | 'dev' | 'vendedor' | 'client'; start_date: string; month: number; hours_month: number; hours_bag: number;
  forge_project_id: string | null; items: PlanItem[]; entries: PlanEntry[];
}
export interface PlanSummary { group_id: string; name: string; month: number; items: { component: PlanComponent; included: boolean; state: string }[] }

/** null = sin acceso, o falló. */
export const getPlan = async (groupId: string): Promise<PlanView | null> => {
  const { data, error } = await supabase.rpc('crm_plan_get', { gid: groupId });
  if (error) { console.error('Error fetching plan:', error); return null; }
  return (data as PlanView | null) ?? null;
};

export const getPlanSummaries = async (): Promise<PlanSummary[] | null> => {
  const { data, error } = await supabase.rpc('crm_plan_summaries');
  if (error || !Array.isArray(data)) { console.error('Error fetching plan summaries:', error); return null; }
  return data as PlanSummary[];
};

export const setPlanItem = async (groupId: string, component: PlanComponent, v: { included: boolean; status: PlanStatus; provider: string; detail: string }): Promise<boolean> => {
  const { error } = await supabase.rpc('crm_plan_set_item', { gid: groupId, p_component: component, p_included: v.included, p_status: v.status, p_provider: v.provider, p_detail: v.detail });
  if (error) console.error('Error saving plan item:', error);
  return !error;
};

export const setPlanStart = async (groupId: string, date: string): Promise<boolean> => {
  const { error } = await supabase.rpc('crm_plan_set_start', { gid: groupId, p_start: date });
  if (error) console.error('Error saving plan start:', error);
  return !error;
};

export const addPlanEntry = async (groupId: string, component: PlanEntry['component'], onDate: string, hours: number | null, note: string): Promise<boolean> => {
  const { error } = await supabase.rpc('crm_plan_add_entry', { gid: groupId, p_component: component, p_on_date: onDate, p_hours: hours, p_note: note });
  if (error) console.error('Error adding plan entry:', error);
  return !error;
};

export const deletePlanEntry = async (id: string): Promise<boolean> => {
  const { error } = await supabase.rpc('crm_plan_delete_entry', { p_id: id });
  if (error) console.error('Error deleting plan entry:', error);
  return !error;
};

export const GROUP_PAGE = 50;

/** Los 200 más recientes (carga inicial y refresco). */
export const getGroupMessages = async (groupId: string): Promise<GroupMessage[] | null> => {
  const { data, error } = await supabase.from('crm_group_messages').select('*').eq('group_id', groupId).order('created_at', { ascending: false }).limit(200);
  if (error) { console.error('Error fetching messages:', error); return null; }
  return ((data ?? []) as GroupMessage[]).reverse();
};

/** «Ver anteriores»: hasta 50 con fecha igual o anterior a `before` (el borde se repite a propósito: el chat quita duplicados por id). */
export const getOlderGroupMessages = async (groupId: string, before: string, limit = GROUP_PAGE): Promise<GroupMessage[] | null> => {
  const { data, error } = await supabase.from('crm_group_messages').select('*').eq('group_id', groupId).lte('created_at', before).order('created_at', { ascending: false }).limit(limit + 1);
  if (error) { console.error('Error fetching older messages:', error); return null; }
  return ((data ?? []) as GroupMessage[]).reverse();
};

/** Salto desde la búsqueda: todo lo que hay entre `from` y `before` (lo ya cargado), para que no queden huecos. Tope 1000. */
export const getGroupMessagesBetween = async (groupId: string, from: string, before: string): Promise<GroupMessage[] | null> => {
  const { data, error } = await supabase.from('crm_group_messages').select('*').eq('group_id', groupId).gte('created_at', from).lte('created_at', before).order('created_at', { ascending: true }).limit(1000);
  if (error) { console.error('Error fetching messages range:', error); return null; }
  return (data ?? []) as GroupMessage[];
};

export const getGroupMessageById = async (id: string): Promise<GroupMessage | null> => {
  const { data, error } = await supabase.from('crm_group_messages').select('*').eq('id', id).maybeSingle();
  if (error) console.error('Error fetching message:', error);
  return (data as GroupMessage | null) ?? null;
};

export interface GroupSearchHit { id: string; author_id: string | null; body: string; created_at: string }
export const searchGroupMessages = async (groupId: string, q: string): Promise<GroupSearchHit[] | null> => {
  const { data, error } = await supabase.rpc('crm_group_search', { p_group: groupId, p_q: q });
  if (error) { console.error('Error searching messages:', error); return null; }
  return (data ?? []) as GroupSearchHit[];
};

export const GROUP_FILE_MAX_BYTES = 10 * 1024 * 1024;
export const GROUP_FILE_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif', 'text/plain'];   // los mismos del panel del cliente

/** Sube un archivo al almacén del chat (sólo miembros). Devuelve su ruta, o null si pesa de más, es de otro tipo o falló. */
export const uploadGroupChatFile = async (groupId: string, file: File): Promise<string | null> => {
  if (file.size > GROUP_FILE_MAX_BYTES || !GROUP_FILE_TYPES.includes(file.type)) return null;
  const path = `${groupId}/${Date.now()}-${file.name.replace(/[^\w.\-]+/g, '_').slice(-120)}`;
  const up = await supabase.storage.from('group-chat-files').upload(path, file, { contentType: file.type });
  if (up.error) { console.error('Error uploading chat file:', up.error); return null; }
  return path;
};

export const getGroupChatFileUrl = async (path: string): Promise<string | null> => {
  const { data, error } = await supabase.storage.from('group-chat-files').createSignedUrl(path, 300);
  if (error) console.error('Error signing chat file url:', error);
  return data?.signedUrl ? ownFileUrl(data.signedUrl, window.location.origin) : null;
};

/** Borra un mensaje propio (el admin, cualquiera): queda «eliminado», sin su texto. */
export const deleteGroupMessage = async (id: string): Promise<boolean> => {
  const { error } = await supabase.rpc('crm_message_delete', { p_id: id });
  if (error) console.error('Error deleting message:', error);
  return !error;
};

export interface GroupSendExtra { mentions?: string[]; file?: { path: string; name: string; type: string } }
/** Sin adjunto ni menciones: el insert de siempre. Con alguno de los dos va por la función de la base (ella avisa sólo a miembros). */
export const sendGroupMessage = async (groupId: string, authorId: string, body: string, extra?: GroupSendExtra): Promise<boolean> => {
  const { error } = extra
    ? await supabase.rpc('crm_group_send', { p_group: groupId, p_body: body, p_mentions: extra.mentions ?? [], p_file_path: extra.file?.path ?? null, p_file_name: extra.file?.name ?? null, p_file_type: extra.file?.type ?? null })
    : await supabase.from('crm_group_messages').insert({ group_id: groupId, author_id: authorId, body });
  if (error) console.error('Error sending message:', error);
  return !error;
};

export const getGroupPeople = async (groupId: string): Promise<GroupPerson[]> => {
  const { data, error } = await supabase.rpc('crm_group_people', { gid: groupId });
  if (error) { console.error('Error fetching group people:', error); return []; }
  return (data ?? []) as GroupPerson[];
};

// ── Updates de proyecto (CRM bloque 5) ──────────────────────────────────────────────────────────────────────────
// RLS: los lee quien está en el grupo (o el admin); los escribe sólo un dev del grupo o el admin.
export interface ProjectUpdate { id: string; group_id: string; author_id: string; body: string; created_at: string; edited_at?: string | null }

export const getProjectUpdates = async (groupId: string): Promise<ProjectUpdate[] | null> => {
  const { data, error } = await supabase.from('crm_project_updates').select('*').eq('group_id', groupId).order('created_at', { ascending: false }).limit(50);
  if (error) { console.error('Error fetching updates:', error); return null; }
  return (data ?? []) as ProjectUpdate[];
};

export const addProjectUpdate = async (groupId: string, authorId: string, body: string): Promise<boolean> => {
  const { error } = await supabase.from('crm_project_updates').insert({ group_id: groupId, author_id: authorId, body });
  if (error) console.error('Error adding update:', error);
  return !error;
};

// ── Panel del cliente (CRM bloque 6a) ───────────────────────────────────────────────────────────────────────────
// RLS: el cliente lee sólo lo de los deals donde él es client_profile_id; nunca el chat ni los miembros.
// WN6 M4: el equipo marca cada cambio (nuevo → en_curso → hecho); el cliente lo ve. Sin la migración 20240169 no llega `status`.
export type ChangeStatus = 'nuevo' | 'en_curso' | 'hecho';
export const CHANGE_STATUS: Record<ChangeStatus, { en: string; es: string }> = { nuevo: { en: 'New', es: 'Nuevo' }, en_curso: { en: 'In progress', es: 'En curso' }, hecho: { en: 'Done', es: 'Hecho' } };
export interface ChangeRequest { id: string; group_id: string; author_id: string; body: string; created_at: string; edited_at?: string | null; status?: ChangeStatus }
export interface ClientFile { id: string; group_id: string; uploader_id: string; kind: 'file' | 'link'; name: string; path: string | null; url: string | null; created_at: string }

export const CLIENT_FILE_MAX_BYTES = 10 * 1024 * 1024;
export const CLIENT_FILE_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif', 'text/plain'];

/** Publica (o republica) la foto del proyecto para el cliente. Una sola fila por grupo. */
export const publishClientPreview = async (groupId: string, forgeProjectId: string, userId: string, html: string, siteToken?: string | null): Promise<boolean> => {
  // site_token solo viaja cuando se manda (CL-1): sin la bandera la fila lleva las mismas columnas de siempre. Sitio importado: html = '' y el token.
  const { error } = await supabase.from('crm_client_previews')
    .upsert({ group_id: groupId, forge_project_id: forgeProjectId, html, published_by: userId, published_at: new Date().toISOString(), ...(siteToken !== undefined ? { site_token: siteToken } : {}) }, { onConflict: 'group_id' });
  if (error) console.error('Error publishing preview:', error);
  return !error;
};

/** ¿A qué grupo del CRM pertenece este proyecto de Wyrd? Cuenta la liga de «Crear en Forge» y la de una publicación anterior. null = suelto, sin acceso o no se pudo leer. */
export const getPreviewGroupForProject = async (forgeProjectId: string): Promise<{ group_id: string } | null> => {
  const { data, error } = await supabase.rpc('crm_project_group', { p_project: forgeProjectId });
  if (error) console.error('Error reading project group:', error);
  return typeof data === 'string' ? { group_id: data } : null;
};

export const getClientPreview = async (groupId: string): Promise<{ html: string; published_at: string; site_token?: string | null } | null> => {
  // select('*'): así sigue leyendo aunque la columna site_token (migración 20240153) aún no exista.
  const { data, error } = await supabase.from('crm_client_previews').select('*').eq('group_id', groupId).maybeSingle();
  if (error) console.error('Error reading client preview:', error);
  return data ? { html: data.html, published_at: data.published_at, site_token: data.site_token ?? null } : null;
};

/** Corrige o borra un avance (el autor o el admin; la base decide). 0 filas = no se pudo. */
export const updateProjectUpdate = async (id: string, body: string): Promise<boolean> => {
  const { data, error } = await supabase.from('crm_project_updates').update({ body }).eq('id', id).select('id');
  if (error) console.error('Error updating project update:', error);
  return !error && (data?.length ?? 0) > 0;
};

export const deleteProjectUpdate = async (id: string): Promise<boolean> => {
  const { data, error } = await supabase.from('crm_project_updates').delete().eq('id', id).select('id');
  if (error) console.error('Error deleting project update:', error);
  return !error && (data?.length ?? 0) > 0;
};

export const getChangeRequests = async (groupId: string): Promise<ChangeRequest[] | null> => {
  const { data, error } = await supabase.from('crm_change_requests').select('*').eq('group_id', groupId).order('created_at', { ascending: false }).limit(50);
  if (error) { console.error('Error fetching change requests:', error); return null; }
  return (data ?? []) as ChangeRequest[];
};

export const addChangeRequest = async (groupId: string, authorId: string, body: string): Promise<boolean> => {
  const { error } = await supabase.from('crm_change_requests').insert({ group_id: groupId, author_id: authorId, body });
  if (error) console.error('Error adding change request:', error);
  return !error;
};

/** El autor corrige el texto de su petición (la base sólo lo deja si nadie publicó un avance después). 0 filas = ya la atendieron. */
/** El equipo cambia el estado. La base solo lo deja al equipo del proyecto; si no aplica, vuelve el estado viejo y esto da false. */
export const setChangeRequestStatus = async (id: string, status: ChangeStatus): Promise<boolean> => {
  const { data, error } = await supabase.from('crm_change_requests').update({ status }).eq('id', id).select('status');
  if (error) console.error('Error updating change request status:', error);
  return !error && data?.[0]?.status === status;
};

export const updateChangeRequest = async (id: string, body: string): Promise<boolean> => {
  const { data, error } = await supabase.from('crm_change_requests').update({ body }).eq('id', id).select('id');
  if (error) console.error('Error updating change request:', error);
  return !error && (data?.length ?? 0) > 0;
};

export const deleteChangeRequest = async (id: string): Promise<boolean> => {
  const { data, error } = await supabase.from('crm_change_requests').delete().eq('id', id).select('id');
  if (error) console.error('Error deleting change request:', error);
  return !error && (data?.length ?? 0) > 0;
};

/** Quita un archivo o enlace del cliente: primero el registro (la base decide quién), luego el archivo del bucket. */
export const deleteClientFile = async (f: ClientFile): Promise<boolean> => {
  const { data, error } = await supabase.from('crm_client_files').delete().eq('id', f.id).select('id');
  if (error || (data?.length ?? 0) === 0) { console.error('Error deleting client file:', error); return false; }
  if (f.kind === 'file' && f.path) {
    const r = await supabase.storage.from('client-files').remove([f.path]);
    if (r.error) console.error('Error removing file from bucket:', r.error);
  }
  return true;
};

export const getClientFiles = async (groupId: string): Promise<ClientFile[] | null> => {
  const { data, error } = await supabase.from('crm_client_files').select('*').eq('group_id', groupId).order('created_at', { ascending: false }).limit(100);
  if (error) { console.error('Error fetching client files:', error); return null; }
  return (data ?? []) as ClientFile[];
};

export const addClientLink = async (groupId: string, uploaderId: string, name: string, url: string): Promise<boolean> => {
  const { error } = await supabase.from('crm_client_files').insert({ group_id: groupId, uploader_id: uploaderId, kind: 'link', name, url });
  if (error) console.error('Error adding link:', error);
  return !error;
};

export const uploadClientFile = async (groupId: string, uploaderId: string, file: File): Promise<boolean> => {
  const safe = file.name.replace(/[^\w.\-]+/g, '_').slice(-120);
  const path = `${groupId}/${Date.now()}-${safe}`;
  const up = await supabase.storage.from('client-files').upload(path, file, { contentType: file.type });
  if (up.error) { console.error('Error uploading file:', up.error); return false; }
  const { error } = await supabase.from('crm_client_files').insert({ group_id: groupId, uploader_id: uploaderId, kind: 'file', name: file.name.slice(0, 200), path });
  if (error) { console.error('Error saving file record:', error); await supabase.storage.from('client-files').remove([path]); }
  return !error;
};

export const getClientFileUrl = async (path: string): Promise<string | null> => {
  const { data, error } = await supabase.storage.from('client-files').createSignedUrl(path, 300);
  if (error) console.error('Error signing file url:', error);
  return data?.signedUrl ? ownFileUrl(data.signedUrl, window.location.origin) : null;
};

// ── Contenido de Marketing + Diseñadora (CRM bloque 7a) ─────────────────────────────────────────────────────────
// RLS: leen admin, marketing y diseñadora; la diseñadora sólo crea «idea»; cada quien borra lo suyo (el admin todo).
export type ContentKind = 'carrusel' | 'plan' | 'idea' | 'publicado';
export interface ContentItem { id: string; kind: ContentKind; title: string; body: string | null; link: string | null; images: string[]; metrics: string | null; created_by: string; created_at: string }
export const CONTENT_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
export const CONTENT_MAX_IMAGES = 10;

export const getContentItems = async (): Promise<ContentItem[] | null> => {
  const { data, error } = await supabase.from('crm_content_items').select('*').order('created_at', { ascending: false }).limit(200);
  if (error) { console.error('Error fetching content:', error); return null; }
  return (data ?? []) as ContentItem[];
};

/** Sube las imágenes (ruta <userId>/…) y crea la entrada; si la fila falla, borra lo subido. */
export const createContentItem = async (
  userId: string,
  item: { kind: ContentKind; title: string; body: string | null; link: string | null; metrics: string | null },
  files: File[],
): Promise<boolean> => {
  const paths: string[] = [];
  for (const f of files) {
    const path = `${userId}/${Date.now()}-${paths.length}-${f.name.replace(/[^\w.\-]+/g, '_').slice(-100)}`;
    const up = await supabase.storage.from('content-files').upload(path, f, { contentType: f.type });
    if (up.error) { console.error('Error uploading content image:', up.error); if (paths.length) await supabase.storage.from('content-files').remove(paths); return false; }
    paths.push(path);
  }
  const { error } = await supabase.from('crm_content_items').insert({ ...item, images: paths, created_by: userId });
  if (error) { console.error('Error creating content:', error); if (paths.length) await supabase.storage.from('content-files').remove(paths); }
  return !error;
};

// ── Finanzas (CRM bloque 7c-F1) ─────────────────────────────────────────────────────────────────────────────────
// RLS: sólo admin y finanzas. Los pagos y deals se leen por una función de la base (no se abren al rol finanzas). Todo en pesos.
export interface FinanceReceivable { id: string; amount: number; status: 'pending' | 'overdue'; due_date: string | null; description: string | null; invoice_number: string | null }
export interface FinanceOverview { income_by_month: { month: string; paid: number }[]; pending_total: number; overdue_total: number; receivables: FinanceReceivable[]; mrr: number }

export const getFinanceOverview = async (fromMonth: string, toMonth: string): Promise<FinanceOverview | null> => {
  const { data, error } = await supabase.rpc('crm_finance_overview', { p_from: fromMonth, p_to: toMonth });
  if (error || !data) { console.error('Error fetching finance overview:', error); return null; }
  const o = data as FinanceOverview;
  return { ...o, pending_total: Number(o.pending_total), overdue_total: Number(o.overdue_total), mrr: Number(o.mrr),
    income_by_month: o.income_by_month.map((r) => ({ month: r.month, paid: Number(r.paid) })),
    receivables: o.receivables.map((r) => ({ ...r, amount: Number(r.amount) })) };
};

export const getCosts = async (): Promise<CostRow[] | null> => {
  const { data, error } = await supabase.from('crm_costs').select('id, kind, name, amount, start_month, end_month, source').order('created_at', { ascending: false });
  if (error) { console.error('Error fetching costs:', error); return null; }
  return (data ?? []).map((c: CostRow) => ({ ...c, amount: Number(c.amount) }));
};

export const addCost = async (cost: { kind: 'fijo' | 'variable'; name: string; amount: number; start_month: string }): Promise<boolean> => {
  const { error } = await supabase.from('crm_costs').insert(cost);
  if (error) console.error('Error adding cost:', error);
  return !error;
};

/** Termina un fijo: deja de contar a partir del mes siguiente a `lastMonth`. */
export const endCost = async (id: string, lastMonth: string): Promise<boolean> => {
  const { data, error } = await supabase.from('crm_costs').update({ end_month: lastMonth }).eq('id', id).select('id');
  if (error) console.error('Error ending cost:', error);
  return !error && (data?.length ?? 0) > 0;
};

export const deleteCost = async (id: string): Promise<boolean> => {
  const { data, error } = await supabase.from('crm_costs').delete().eq('id', id).select('id');
  if (error) console.error('Error deleting cost:', error);
  return !error && (data?.length ?? 0) > 0;
};

// ── Finanzas F2: rentabilidad por proyecto ─────────────────────────────────────────────────────────────────────
export interface FinanceSettings { usd_mxn: number; alert_pct: number }
export interface ProjectCostRow { id: string; group_id: string; concept: string; amount: number }
export interface UnlinkedPayment { id: string; amount: number; description: string | null; invoice_number: string | null; created_at: string }

const num = (v: unknown) => Number(v ?? 0);

export const getFinanceProjects = async (): Promise<ProjectRow[] | null> => {
  const { data, error } = await supabase.rpc('crm_finance_projects');
  if (error || !Array.isArray(data)) { console.error('Error fetching finance projects:', error); return null; }
  return (data as ProjectRow[]).map((p) => ({ ...p, deal_value: num(p.deal_value), monthly_amount: num(p.monthly_amount), collected: num(p.collected), credits_usd: num(p.credits_usd), credits_units: num(p.credits_units), extras: num(p.extras) }));
};

export const getUnlinkedPayments = async (): Promise<UnlinkedPayment[] | null> => {
  const { data, error } = await supabase.rpc('crm_finance_unlinked_payments');
  if (error || !Array.isArray(data)) { console.error('Error fetching unlinked payments:', error); return null; }
  return (data as UnlinkedPayment[]).map((p) => ({ ...p, amount: num(p.amount) }));
};

export const getForgeProjectsToLink = async (): Promise<{ id: string; name: string }[]> => {
  const { data, error } = await supabase.rpc('crm_finance_forge_projects');
  if (error || !Array.isArray(data)) { console.error('Error fetching forge projects:', error); return []; }
  return data as { id: string; name: string }[];
};

export const getFinanceSettings = async (): Promise<FinanceSettings | null> => {
  const { data, error } = await supabase.from('crm_finance_settings').select('usd_mxn, alert_pct').maybeSingle();
  if (error || !data) { console.error('Error fetching finance settings:', error); return null; }
  return { usd_mxn: num(data.usd_mxn), alert_pct: num(data.alert_pct) };
};

export const saveFinanceSettings = async (s: FinanceSettings): Promise<boolean> => {
  const { error } = await supabase.from('crm_finance_settings').update({ usd_mxn: s.usd_mxn, alert_pct: s.alert_pct, updated_at: new Date().toISOString() }).eq('id', true);
  if (error) console.error('Error saving finance settings:', error);
  return !error;
};

export const linkForgeProject = async (groupId: string, forgeProjectId: string): Promise<boolean> => {
  const { error } = await supabase.from('crm_project_links').upsert({ group_id: groupId, forge_project_id: forgeProjectId }, { onConflict: 'group_id' });
  if (error) console.error('Error linking forge project:', error);
  return !error;
};

export const assignPayment = async (paymentId: string, groupId: string): Promise<boolean> => {
  const { error } = await supabase.from('crm_payment_links').insert({ payment_id: paymentId, group_id: groupId });
  if (error) console.error('Error assigning payment:', error);
  return !error;
};

export const getProjectCosts = async (): Promise<ProjectCostRow[] | null> => {
  const { data, error } = await supabase.from('crm_project_costs').select('id, group_id, concept, amount').order('created_at', { ascending: false });
  if (error) { console.error('Error fetching project costs:', error); return null; }
  return (data ?? []).map((c: ProjectCostRow) => ({ ...c, amount: num(c.amount) }));
};

export const addProjectCost = async (groupId: string, concept: string, amount: number): Promise<boolean> => {
  const { error } = await supabase.from('crm_project_costs').insert({ group_id: groupId, concept, amount });
  if (error) console.error('Error adding project cost:', error);
  return !error;
};

export const deleteProjectCost = async (id: string): Promise<boolean> => {
  const { data, error } = await supabase.from('crm_project_costs').delete().eq('id', id).select('id');
  if (error) console.error('Error deleting project cost:', error);
  return !error && (data?.length ?? 0) > 0;
};

// ── Créditos por proyecto (pestaña «Créditos» del admin y saldo del desarrollador) ───────────────────────────────
// Unidades internas (la pantalla divide entre 100). Sólo las funciones de la base escriben.
export interface CreditRow { project_id: string; project_name: string; developer_id: string; developer_name: string | null; granted: number; balance: number; used: number }
export interface CreditRequest { id: string; project_id: string; project_name: string; developer_id: string; developer_name: string | null; note: string | null; created_at: string }
export interface CreditsOverview { rows: CreditRow[]; requests: CreditRequest[]; developers: { id: string; name: string | null }[]; projects: { id: string; name: string }[] }

export const getCreditsOverview = async (): Promise<CreditsOverview | null> => {
  const { data, error } = await supabase.rpc('crm_credits_overview');
  if (error || !data) { console.error('Error fetching credits overview:', error); return null; }
  return data as CreditsOverview;
};

export const grantProjectCredits = async (projectId: string, developerId: string, deltaUnits: number): Promise<boolean> => {
  const { error } = await supabase.rpc('crm_grant_project_credits', { p_project: projectId, p_person: developerId, p_delta: deltaUnits });
  if (error) console.error('Error granting project credits:', error);
  return !error;
};

/** Saldo del desarrollador en UN proyecto (null si no tiene fila o no se pudo leer). */
export const getMyProjectCredit = async (projectId: string, userId: string): Promise<{ granted: number; balance: number } | null> => {
  const { data, error } = await supabase.from('crm_project_credits').select('granted, balance').eq('project_id', projectId).eq('developer_id', userId).maybeSingle();
  if (error) console.error('Error reading project credit:', error);
  return data ? { granted: Number(data.granted), balance: Number(data.balance) } : null;
};

export const requestProjectCredits = async (projectId: string, note?: string): Promise<boolean> => {
  const { error } = await supabase.rpc('crm_request_project_credits', { p_project: projectId, p_note: note ?? null });
  if (error) console.error('Error requesting project credits:', error);
  return !error;
};

// ── Transcripts de videollamadas (CRM) ──────────────────────────────────────────────────────────────────────────
// RLS: el equipo del proyecto ve todos; el cliente ve los que subió y los marcados «compartir con el cliente».
export interface Transcript { id: string; group_id: string; title: string; call_date: string; body: string | null; file_path: string | null; file_name: string | null; shared_with_client: boolean; uploaded_by: string; created_at: string }
export interface TranscriptFields { title: string; call_date: string; body: string | null; shared: boolean }

export const getTranscripts = async (groupId: string): Promise<Transcript[] | null> => {
  const { data, error } = await supabase.from('crm_transcripts').select('*').eq('group_id', groupId).order('call_date', { ascending: false }).order('created_at', { ascending: false }).limit(100);
  if (error) { console.error('Error fetching transcripts:', error); return null; }
  return (data ?? []) as Transcript[];
};

/** Sube el archivo (si hay) y crea el registro; si el registro falla, borra el archivo para no dejarlo huérfano. */
export const createTranscript = async (groupId: string, userId: string, f: TranscriptFields, file: { file: File; mime: string } | null): Promise<boolean> => {
  let path: string | null = null;
  if (file) {
    path = `${groupId}/${Date.now()}-${file.file.name.replace(/[^\w.\-]+/g, '_').slice(-100)}`;
    const up = await supabase.storage.from('transcripts').upload(path, file.file, { contentType: file.mime });
    if (up.error) { console.error('Error uploading transcript:', up.error); return false; }
  }
  const { error } = await supabase.from('crm_transcripts').insert({
    group_id: groupId, uploaded_by: userId, title: f.title, call_date: f.call_date, body: f.body, shared_with_client: f.shared,
    file_path: path, file_name: file ? file.file.name.slice(0, 200) : null,
  });
  if (error) { console.error('Error saving transcript:', error); if (path) await supabase.storage.from('transcripts').remove([path]); }
  return !error;
};

export const updateTranscript = async (id: string, f: TranscriptFields): Promise<boolean> => {
  const { data, error } = await supabase.from('crm_transcripts').update({ title: f.title, call_date: f.call_date, body: f.body, shared_with_client: f.shared }).eq('id', id).select('id');
  if (error) console.error('Error updating transcript:', error);
  return !error && (data?.length ?? 0) > 0;
};

export const deleteTranscript = async (t: Transcript): Promise<boolean> => {
  const { data, error } = await supabase.from('crm_transcripts').delete().eq('id', t.id).select('id');
  if (error) { console.error('Error deleting transcript:', error); return false; }
  if ((data?.length ?? 0) === 0) return false;
  if (t.file_path) await supabase.storage.from('transcripts').remove([t.file_path]);
  return true;
};

export const getTranscriptFileUrl = async (path: string): Promise<string | null> => {
  const { data, error } = await supabase.storage.from('transcripts').createSignedUrl(path, 300);
  if (error) console.error('Error signing transcript url:', error);
  return data?.signedUrl ? ownFileUrl(data.signedUrl, window.location.origin) : null;
};

// ── Oficina virtual (CRM) ───────────────────────────────────────────────────────────────────────────────────────
// Sólo funciones de la base: el equipo ve quién está y dónde; las horas, cada quien las suyas (el admin todas).
export interface OfficePresence { user_id: string; name: string | null; role: string | null; kind: 'studio' | 'crm'; project_id: string | null; project_name: string | null; section: string | null; since: string; last_ping: string }

/** «Sigo aquí». Nunca lanza: si falla, ese minuto simplemente no cuenta. */
export const pingWork = async (ctx: { kind: 'studio'; projectId: string } | { kind: 'crm'; section: string }): Promise<void> => {
  try {
    await supabase.rpc('crm_ping', { p_kind: ctx.kind, p_project: ctx.kind === 'studio' ? ctx.projectId : null, p_section: ctx.kind === 'crm' ? ctx.section : null });
  } catch { /* medir no debe romper nada */ }
};

export const getOfficeNow = async (): Promise<OfficePresence[] | null> => {
  const { data, error } = await supabase.rpc('crm_office_now');
  if (error || !Array.isArray(data)) { console.error('Error fetching office presence:', error); return null; }
  return data as OfficePresence[];
};

export const getOfficeHours = async (from: string, to: string, tz: string): Promise<HourRow[] | null> => {
  const { data, error } = await supabase.rpc('crm_office_hours', { p_from: from, p_to: to, p_tz: tz });
  if (error || !Array.isArray(data)) { console.error('Error fetching office hours:', error); return null; }
  return (data as HourRow[]).map((r) => ({ ...r, seconds: Number(r.seconds) }));
};

/** Pasa a totales por día lo de más de 90 días (sólo admin; se llama al abrir la Oficina, sin esperar el resultado). */
export const runWorkRollup = async (): Promise<void> => {
  const { error } = await supabase.rpc('crm_work_rollup');
  if (error) console.error('Error running work rollup:', error);
};

// ── Agente analista (sólo admin) ────────────────────────────────────────────────────────────────────────────────
// Los reportes los crea el servidor; aquí sólo se leen, se marcan hallazgos como atendidos y se pide una corrida.
export interface AnalystReport { id: string; created_at: string; findings: AnalystFinding[]; summary: string | null; ai_status: 'ok' | 'failed'; cost_usd: number }

export const getAnalystReports = async (): Promise<AnalystReport[] | null> => {
  const { data, error } = await supabase.from('crm_analyst_reports').select('id, created_at, findings, summary, ai_status, cost_usd').order('created_at', { ascending: false }).limit(20);
  if (error) { console.error('Error fetching analyst reports:', error); return null; }
  return (data ?? []).map((r: AnalystReport) => ({ ...r, cost_usd: Number(r.cost_usd) }));
};

export const getDismissedFindings = async (): Promise<string[] | null> => {
  const { data, error } = await supabase.from('crm_analyst_dismissed').select('key');
  if (error) { console.error('Error fetching dismissed findings:', error); return null; }
  return (data ?? []).map((d: { key: string }) => d.key);
};

export const dismissFinding = async (key: string): Promise<boolean> => {
  const { error } = await supabase.from('crm_analyst_dismissed').insert({ key });
  if (error && error.code !== '23505') console.error('Error dismissing finding:', error);
  return !error || error.code === '23505';
};

export const reopenFinding = async (key: string): Promise<boolean> => {
  const { error } = await supabase.from('crm_analyst_dismissed').delete().eq('key', key);
  if (error) console.error('Error reopening finding:', error);
  return !error;
};

export type AnalystRunResult = { ok: true; report: AnalystReport } | { ok: false; reason: 'limit' | 'error'; nextAt?: string | null };

export const runAnalystRequest = async (): Promise<AnalystRunResult> => {
  try {
    const { Authorization } = await SupabaseService.getInstance().getAuthHeader();
    const response = await fetch('/api/admin/analyst/run', { method: 'POST', headers: { Authorization, 'Content-Type': 'application/json' } });
    const body = await response.json().catch(() => ({}));
    if (response.status === 429) return { ok: false, reason: 'limit', nextAt: body?.nextAt ?? null };
    if (!response.ok || !body?.report) return { ok: false, reason: 'error' };
    return { ok: true, report: { ...body.report, cost_usd: Number(body.report.cost_usd) } };
  } catch (err) {
    console.error('Error running analyst:', err);
    return { ok: false, reason: 'error' };
  }
};

// ── Cobro con Stripe (CRM) ──────────────────────────────────────────────────────────────────────────────────────
// Los cobros los crea y los marca pagados el SERVIDOR; aquí sólo se leen (finanzas/admin todos, el cliente los suyos) y se piden.
export interface ChargeRow { id: string; payment_id: string; group_id: string; kind: 'unico' | 'mensualidad'; period: string | null; concept: string; amount: number; status: 'pending' | 'paid'; due_date: string | null; paid_at: string | null }
export type ChargeInput = { groupId: string; kind: 'unico' | 'mensualidad'; amount: number; concept?: string; period?: string; dueDate?: string };
export type ApiResult<T> = ({ ok: true } & T) | { ok: false; error: string; message: string };

export const getCharges = async (): Promise<ChargeRow[] | null> => {
  const { data, error } = await supabase.from('crm_charges').select('id, payment_id, group_id, kind, period, concept, amount, status, due_date, paid_at').order('created_at', { ascending: false }).limit(300);
  if (error) { console.error('Error fetching charges:', error); return null; }
  return (data ?? []).map((c: ChargeRow) => ({ ...c, amount: Number(c.amount) }));
};

async function postJson(path: string, body?: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
  const { Authorization } = await SupabaseService.getInstance().getAuthHeader();
  const response = await fetch(path, { method: 'POST', headers: { Authorization, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: response.status, json: (await response.json().catch(() => ({}))) as Record<string, unknown> };
}

export const createChargeRequest = async (input: ChargeInput): Promise<ApiResult<{ charge: ChargeRow }>> => {
  try {
    const { status, json } = await postJson('/api/crm/charges', input);
    if (status === 201 && json.charge) return { ok: true, charge: json.charge as ChargeRow };
    return { ok: false, error: String(json.error ?? 'ERROR'), message: String(json.message ?? json.error ?? 'No se pudo crear el cobro.') };
  } catch (err) {
    console.error('Error creating charge:', err);
    return { ok: false, error: 'NETWORK', message: 'No se pudo crear el cobro.' };
  }
};

export const startChargeCheckout = async (paymentId: string): Promise<ApiResult<{ url: string }>> => {
  try {
    const { status, json } = await postJson(`/api/crm/charges/${encodeURIComponent(paymentId)}/checkout`);
    if (status === 200 && typeof json.url === 'string') return { ok: true, url: json.url };
    return { ok: false, error: String(json.error ?? 'ERROR'), message: String(json.message ?? json.error ?? 'No se pudo abrir el pago.') };
  } catch (err) {
    console.error('Error starting checkout:', err);
    return { ok: false, error: 'NETWORK', message: 'No se pudo abrir el pago.' };
  }
};

/** Edita texto, enlace y métricas de una entrada (el tipo y las imágenes no cambian). */
export const updateContentItem = async (id: string, patch: { title: string; body: string | null; link: string | null; metrics: string | null }): Promise<boolean> => {
  const { data, error } = await supabase.from('crm_content_items').update(patch).eq('id', id).select('id');
  if (error) console.error('Error updating content:', error);
  return !error && (data?.length ?? 0) > 0;
};

export const deleteContentItem = async (item: ContentItem): Promise<boolean> => {
  const { data, error } = await supabase.from('crm_content_items').delete().eq('id', item.id).select('id');
  if (error) { console.error('Error deleting content:', error); return false; }
  if ((data?.length ?? 0) === 0) return false;
  if (item.images.length) await supabase.storage.from('content-files').remove(item.images);
  return true;
};

export const getContentImageUrl = async (path: string): Promise<string | null> => {
  const { data, error } = await supabase.storage.from('content-files').createSignedUrl(path, 600);
  if (error) console.error('Error signing content image:', error);
  return data?.signedUrl ? ownFileUrl(data.signedUrl, window.location.origin) : null;
};

export const markGroupRead = async (groupId: string): Promise<void> => {
  const { error } = await supabase.rpc('crm_mark_read', { gid: groupId });
  if (error) console.error('Error marking group read:', error);
};

/** group_id -> mensajes sin leer. Vacío si la base aún no tiene la migración 20240119. */
export const getUnreadCounts = async (): Promise<Record<string, number>> => {
  const { data, error } = await supabase.rpc('crm_unread_counts');
  if (error) return {};
  return Object.fromEntries(((data ?? []) as { group_id: string; unread: number }[]).map((r) => [r.group_id, r.unread]));
};

export const addGroupMember = async (groupId: string, profileId: string, addedBy: string): Promise<boolean> => {
  const { error } = await supabase.from('crm_group_members').insert({ group_id: groupId, profile_id: profileId, added_by: addedBy });
  if (error) console.error('Error adding member:', error);
  return !error;
};

/** Mensajes nuevos de un grupo en tiempo real (Supabase Realtime; RLS decide qué llega). Devuelve la función para dejar de escuchar. */
export const subscribeGroupMessages = (groupId: string, onInsert: (m: GroupMessage) => void): (() => void) => {
  const channel = supabase
    .channel(`crm-group-${groupId}`)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'crm_group_messages', filter: `group_id=eq.${groupId}` }, (payload: { new: unknown }) => onInsert(payload.new as GroupMessage))
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'crm_group_messages', filter: `group_id=eq.${groupId}` }, (payload: { new: unknown }) => onInsert(payload.new as GroupMessage))   // un mensaje borrado llega como UPDATE
    .subscribe();
  return () => { supabase.removeChannel(channel); };
};

/** Alta rápida (admin): un contacto + un deal que nace «Ganado». El trigger de la base crea el grupo del proyecto. Sin deal no se deja contacto suelto. */
export const createDirectClient = async (input: { name: string; wants?: string; phone?: string; otherServices?: string; otherQuoted?: number | null; otherMonthly?: number | null }): Promise<'ok' | 'bad_name' | 'error'> => {
  const name = input.name.trim();
  if (!name) return 'bad_name';
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return 'error';
  const { data: contact, error } = await supabase.from('contacts')
    .insert({ name, phone: input.phone?.trim() || null, project_summary: input.wants?.trim() || null, type: 'client', status: 'active', user_id: user.id, in_pool: false })
    .select('id').single();
  if (error || !contact) { console.error('Error creating direct client contact:', error); return 'error'; }
  const { error: dErr } = await supabase.from('deals').insert({
    user_id: user.id, contact_id: contact.id, title: name, value: 0, stage: 'closed_won', probability: 100, status: 'draft', scope_description: input.wants?.trim() || null,
    ...(input.otherServices?.trim() ? { other_services: input.otherServices.trim(), other_quoted: input.otherQuoted ?? null, other_monthly: input.otherMonthly ?? null } : {}),
  });
  if (dErr) {
    console.error('Error creating direct client deal:', dErr);
    await supabase.from('contacts').delete().eq('id', contact.id);
    return 'error';
  }
  return 'ok';
};

/** Un deal ganado y su cliente (pestaña «Clientes», sólo admin). `client_*` null = aún sin cliente. `contact_*` = de dónde sugerir el correo. */
export interface WonDealClient {
  id: string; title: string; contact_name: string | null; contact_email: string | null; company: string | null;
  client_profile_id: string | null; client_email: string | null; client_name: string | null;
  /** Otras personas en el panel (socios). Sin la migración 20240176: siempre []. */
  partners: { id: string; email: string | null; full_name: string | null }[];
  other_services: string | null; other_quoted: number | null; other_monthly: number | null;
}

export const getWonDealsForClients = async (): Promise<WonDealClient[] | null> => {
  const { data, error } = await supabase.from('deals').select('id, title, client_profile_id, other_services, other_quoted, other_monthly, contacts(name, email, company)').eq('stage', 'closed_won').order('created_at', { ascending: false }).limit(500);
  if (error) { console.error('Error fetching won deals:', error); return null; }
  const rows = (data ?? []) as unknown as { id: string; title: string; client_profile_id: string | null; other_services: string | null; other_quoted: number | null; other_monthly: number | null; contacts: { name: string | null; email: string | null; company: string | null } | null }[];
  const { data: pr, error: prErr } = rows.length ? await supabase.from('crm_deal_partners').select('deal_id, profile_id').in('deal_id', rows.map((r) => r.id)) : { data: [], error: null };
  if (prErr) console.error('Error fetching deal partners:', prErr);
  const partnerRows = (pr ?? []) as { deal_id: string; profile_id: string }[];
  const ids = [...new Set([...rows.map((r) => r.client_profile_id), ...partnerRows.map((p) => p.profile_id)].filter((v): v is string => !!v))];
  const people = new Map<string, { email: string | null; full_name: string | null }>();
  if (ids.length) {
    const { data: ps, error: pErr } = await supabase.from('profiles').select('id, email, full_name').in('id', ids);
    if (pErr) console.error('Error fetching client profiles:', pErr);
    for (const p of (ps ?? []) as { id: string; email: string | null; full_name: string | null }[]) people.set(p.id, p);
  }
  return rows.map((r) => ({
    id: r.id, title: r.title, other_services: r.other_services ?? null, other_quoted: r.other_quoted ?? null, other_monthly: r.other_monthly ?? null, contact_name: r.contacts?.name ?? null, contact_email: r.contacts?.email ?? null, company: r.contacts?.company ?? null,
    client_profile_id: r.client_profile_id, client_email: r.client_profile_id ? people.get(r.client_profile_id)?.email ?? null : null,
    client_name: r.client_profile_id ? people.get(r.client_profile_id)?.full_name ?? null : null,
    partners: partnerRows.filter((p) => p.deal_id === r.id).map((p) => ({ id: p.profile_id, email: people.get(p.profile_id)?.email ?? null, full_name: people.get(p.profile_id)?.full_name ?? null })),
  }));
};

// ── Encuesta y perfiles del equipo (CRM bloque 4) ───────────────────────────────────────────────────────────────
// member_profiles: cada quien lee/escribe el suyo; el admin lee todos (RLS de la 20240116).
export interface MemberProfileRow { profile_id: string; full_name: string | null; age: number | null; personality: unknown; completed_at: string | null }

/** ok:false = la base falló (el que llama decide; la puerta de la encuesta deja pasar). row:null = aún no tiene fila. */
export const getOwnMemberProfile = async (userId: string): Promise<{ ok: true; row: MemberProfileRow | null } | { ok: false }> => {
  const { data, error } = await supabase.from('member_profiles').select('profile_id, full_name, age, personality, completed_at').eq('profile_id', userId).maybeSingle();
  if (error) { console.error('Error fetching member profile:', error); return { ok: false }; }
  return { ok: true, row: (data as MemberProfileRow | null) ?? null };
};

export const saveMemberProfile = async (userId: string, input: { fullName: string; age: number; personality: object }): Promise<boolean> => {
  const now = new Date().toISOString();
  const { error } = await supabase.from('member_profiles').upsert(
    { profile_id: userId, full_name: input.fullName, age: input.age, personality: input.personality, completed_at: now, updated_at: now },
    { onConflict: 'profile_id' },
  );
  if (error) { console.error('Error saving member profile:', error); return false; }
  // El nombre también va a profiles: de ahí lo leen Equipo, Grupos y las reasignaciones.
  const { error: nameError } = await supabase.from('profiles').update({ full_name: input.fullName }).eq('id', userId);
  if (nameError) console.error('Error saving profile name:', nameError);
  return true;
};

export const getAllMemberProfiles = async (): Promise<MemberProfileRow[]> => {
  const { data, error } = await supabase.from('member_profiles').select('profile_id, full_name, age, personality, completed_at');
  if (error) { console.error('Error fetching member profiles:', error); return []; }
  return (data ?? []) as MemberProfileRow[];
};

/** profile_id -> en cuántos grupos de PROYECTO está (la carga de un desarrollador). Sólo tiene sentido para el admin. */
export const getProjectGroupLoad = async (): Promise<Record<string, number>> => {
  const { data: groups, error } = await supabase.from('crm_groups').select('id').eq('kind', 'project');
  if (error || !groups?.length) return {};
  const { data: members } = await supabase.from('crm_group_members').select('profile_id').in('group_id', groups.map((g: { id: string }) => g.id));
  const load: Record<string, number> = {};
  for (const m of (members ?? []) as { profile_id: string }[]) load[m.profile_id] = (load[m.profile_id] ?? 0) + 1;
  return load;
};

// ── Pagos al equipo (a devs y vendedores; cada quien ve sólo lo suyo) ──────────────────────────────────────────
export type TeamPayoutStatus = 'solicitado' | 'por_pagar' | 'pagado';
export interface TeamPayout { id: string; person_id: string; person_name: string; person_role: string; concept: string; amount: number; status: TeamPayoutStatus; paid_at: string | null; created_at: string }

/** null = sin acceso o falló. */
export const getTeamPayouts = async (): Promise<TeamPayout[] | null> => {
  const { data, error } = await supabase.rpc('crm_team_payouts_list');
  if (error || !Array.isArray(data)) { console.error('Error fetching team payouts:', error); return null; }
  return data as TeamPayout[];
};

export const addTeamPayout = async (personId: string, amount: number, concept: string, paid: boolean): Promise<boolean> => {
  const { error } = await supabase.rpc('crm_team_payout_add', { p_person: personId, p_amount: amount, p_concept: concept, p_paid: paid });
  if (error) console.error('Error adding team payout:', error);
  return !error;
};

export const requestTeamPayout = async (amount: number, concept: string): Promise<boolean> => {
  const { error } = await supabase.rpc('crm_team_payout_request', { p_amount: amount, p_concept: concept });
  if (error) console.error('Error requesting team payout:', error);
  return !error;
};

export const setTeamPayoutStatus = async (id: string, status: 'por_pagar' | 'pagado'): Promise<boolean> => {
  const { error } = await supabase.rpc('crm_team_payout_set_status', { p_id: id, p_status: status });
  if (error) console.error('Error setting team payout status:', error);
  return !error;
};

export const deleteTeamPayout = async (id: string): Promise<boolean> => {
  const { error } = await supabase.rpc('crm_team_payout_delete', { p_id: id });
  if (error) console.error('Error deleting team payout:', error);
  return !error;
};

// ── Cobros del plan y transferencias ───────────────────────────────────────────────────────────────────────────────
export interface BankInfo { bank: string; holder: string; account: string; card: string; clabe: string; concept_hint: string }
export type ProofStatus = 'en_revision' | 'confirmado' | 'rechazado';
export interface InvoiceData { rfc: string; razon_social: string; cp: string; regimen: string; uso_cfdi: string; email: string }
export interface TransferProof { id: string; charge_id: string; status: ProofStatus; file_name: string; created_at: string; path: string | null; needs_invoice?: boolean; invoice?: InvoiceData | null }
export const PROOF_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
export const PROOF_MAX_BYTES = 10 * 1024 * 1024;

/** Datos bancarios para recibir transferencias. null = falló o no tienes acceso. */
export const getBankInfo = async (): Promise<BankInfo | null> => {
  const { data, error } = await supabase.from('crm_bank_info').select('bank, holder, account, card, clabe, concept_hint').maybeSingle();
  if (error) { console.error('Error fetching bank info:', error); return null; }
  return (data as BankInfo | null) ?? null;
};

export const setBankInfo = async (b: BankInfo): Promise<boolean> => {
  const { error } = await supabase.rpc('crm_bank_info_set', { p_bank: b.bank, p_holder: b.holder, p_account: b.account, p_card: b.card, p_clabe: b.clabe, p_hint: b.concept_hint });
  if (error) console.error('Error saving bank info:', error);
  return !error;
};

/** Crea (una sola vez) los cobros de la forma de pago ganada. Seguro de repetir. Devuelve cuántos creó, o null si falló. */
export const ensurePlanCharges = async (groupId: string): Promise<number | null> => {
  const { data, error } = await supabase.rpc('crm_charges_ensure', { gid: groupId });
  if (error) { console.error('Error ensuring plan charges:', error); return null; }
  return Number(data ?? 0);
};

/** Resultado de corregir dinero: 'paid' = ya estaba pagado, 'proof' = tiene un comprobante en revisión. */
export type MoneyEdit = 'ok' | 'paid' | 'proof' | 'error';
const moneyResult = (error: { message?: string } | null): MoneyEdit => (!error ? 'ok' : error.message === 'ALREADY_PAID' ? 'paid' : error.message === 'HAS_PROOF' ? 'proof' : 'error');

export const updateCharge = async (chargeId: string, amount: number, concept: string, dueDate: string | null): Promise<MoneyEdit> => {
  const { error } = await supabase.rpc('crm_charge_update', { p_charge: chargeId, p_amount: amount, p_concept: concept, p_due: dueDate });
  if (error) console.error('Error updating charge:', error);
  return moneyResult(error);
};

export const cancelCharge = async (chargeId: string): Promise<MoneyEdit> => {
  const { error } = await supabase.rpc('crm_charge_cancel', { p_charge: chargeId });
  if (error) console.error('Error canceling charge:', error);
  return moneyResult(error);
};

export const updateTeamPayout = async (id: string, amount: number, concept: string): Promise<MoneyEdit> => {
  const { error } = await supabase.rpc('crm_team_payout_update', { p_id: id, p_amount: amount, p_concept: concept });
  if (error) console.error('Error updating team payout:', error);
  return moneyResult(error);
};

export const updatePlanEntry = async (id: string, onDate: string, hours: number | null, note: string): Promise<boolean> => {
  const { error } = await supabase.rpc('crm_plan_update_entry', { p_id: id, p_on_date: onDate, p_hours: hours, p_note: note });
  if (error) console.error('Error updating plan entry:', error);
  return !error;
};

/** Corrige un costo de Finanzas (nombre y monto). Un costo fijo cambia en todos los meses en que aplica. */
export const updateCost = async (id: string, name: string, amount: number): Promise<boolean> => {
  const { data, error } = await supabase.from('crm_costs').update({ name, amount }).eq('id', id).select('id');
  if (error) console.error('Error updating cost:', error);
  return !error && (data?.length ?? 0) > 0;
};

export const updateProjectCost = async (id: string, concept: string, amount: number): Promise<boolean> => {
  const { data, error } = await supabase.from('crm_project_costs').update({ concept, amount }).eq('id', id).select('id');
  if (error) console.error('Error updating project cost:', error);
  return !error && (data?.length ?? 0) > 0;
};

export const getProofs = async (groupId: string): Promise<TransferProof[] | null> => {
  const { data, error } = await supabase.rpc('crm_proofs_list', { gid: groupId });
  if (error || !Array.isArray(data)) { console.error('Error fetching proofs:', error); return null; }
  return data as TransferProof[];
};

/** El cliente sube su comprobante: archivo al bucket privado y luego se anota en el cobro. */
export const uploadTransferProof = async (chargeId: string, groupId: string, file: File, invoice?: InvoiceData): Promise<boolean> => {
  const safe = file.name.replace(/[^\w.\-]+/g, '_').slice(-120);
  const path = `${groupId}/${Date.now()}-${safe}`;
  const up = await supabase.storage.from('payment-proofs').upload(path, file, { contentType: file.type });
  if (up.error) { console.error('Error uploading proof:', up.error); return false; }
  const { error } = await supabase.rpc('crm_proof_add', { p_charge: chargeId, p_path: path, p_name: file.name.slice(0, 200), p_invoice: invoice ?? null });
  if (error) { console.error('Error saving proof:', error); await supabase.storage.from('payment-proofs').remove([path]); }
  return !error;
};

/** El cliente quita su comprobante mientras está en revisión; la base devuelve la ruta y aquí se borra el archivo. */
export const deleteTransferProof = async (proofId: string): Promise<boolean> => {
  const { data, error } = await supabase.rpc('crm_proof_delete', { p_proof: proofId });
  if (error) { console.error('Error deleting proof:', error); return false; }
  if (typeof data === 'string' && data) {
    const r = await supabase.storage.from('payment-proofs').remove([data]);
    if (r.error) console.error('Error removing proof file:', r.error);
  }
  return true;
};

export const getProofUrl = async (path: string): Promise<string | null> => {
  const { data, error } = await supabase.storage.from('payment-proofs').createSignedUrl(path, 300);
  if (error) console.error('Error signing proof url:', error);
  return data?.signedUrl ? ownFileUrl(data.signedUrl, window.location.origin) : null;
};

export const confirmTransfer = async (chargeId: string): Promise<boolean> => {
  const { error } = await supabase.rpc('crm_transfer_confirm', { p_charge: chargeId });
  if (error) console.error('Error confirming transfer:', error);
  return !error;
};

export const rejectProof = async (proofId: string): Promise<boolean> => {
  const { error } = await supabase.rpc('crm_proof_reject', { p_proof: proofId });
  if (error) console.error('Error rejecting proof:', error);
  return !error;
};

/** Anota un pago recibido que no tenía cobro (ya pagado). */
export const recordPaidCharge = async (groupId: string, amount: number, concept: string): Promise<boolean | 'NO_CLIENT'> => {
  const { error } = await supabase.rpc('crm_charge_record_paid', { gid: groupId, p_amount: amount, p_concept: concept });
  if (error) console.error('Error recording paid charge:', error);
  if (error?.message === 'NO_CLIENT') return 'NO_CLIENT';      // el deal aún no tiene cliente invitado
  return !error;
};

// ── CN4: carpetas del admin, «Qué me toca» y Reglas de Wyrd ─────────────────────────────────────────────────────────
// Las tres lecturas pasan por funciones de la base que deciden por rol (admin / desarrollador); la pantalla no filtra nada por su cuenta.
export interface FolderPerson { id: string; name: string | null }
export interface FolderProject {
  group_id: string; name: string; seller: FolderPerson | null; developers: FolderPerson[]; plan_month: number; last_update_at: string | null;
  open_requests: number; pending_charges: number; pending_amount: number | string; credits_units: number | string;
}
export const getAdminFolders = async (): Promise<FolderProject[] | null> => {
  const { data, error } = await supabase.rpc('crm_admin_folders');
  if (error) { console.error('Error fetching folders:', error); return null; }
  return (data ?? []) as FolderProject[];
};

export interface DevTodayProject {
  group_id: string; name: string; open_requests: { id: string; body: string; created_at: string }[]; plan_pending: string[];
  hours_left: number | string; last_update_at: string | null; no_update_7d: boolean;
}
export const getDevToday = async (): Promise<DevTodayProject[] | null> => {
  const { data, error } = await supabase.rpc('crm_dev_today');
  if (error) { console.error('Error fetching dev today:', error); return null; }
  return (data ?? []) as DevTodayProject[];
};

/** null = no se pudo leer (sin permiso o error); '' = el admin aún no escribió nada. */
export const getWyrdRules = async (): Promise<string | null> => {
  const { data, error } = await supabase.from('crm_wyrd_rules').select('body').maybeSingle();
  if (error) { console.error('Error fetching Wyrd rules:', error); return null; }
  return (data as { body: string } | null)?.body ?? null;
};
export const saveWyrdRules = async (body: string): Promise<boolean> => {
  const { error } = await supabase.rpc('crm_wyrd_rules_save', { p_body: body });
  if (error) console.error('Error saving Wyrd rules:', error);
  return !error;
};
