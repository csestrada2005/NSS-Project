
export interface Item {
  id: string;
  name: string;
  description: string;
  created_at: string;
}

export interface Profile {
  id: string;
  full_name: string | null;
  role: 'admin' | 'dev' | 'vendedor' | 'cliente' | 'marketing' | 'disenadora' | 'finanzas' | 'socio' | null;
  email: string | null;
  avatar_url: string | null;
  last_seen: string | null;
  created_at: string;
  email_alerts?: boolean;
  push_notifications?: boolean;
  pending_role?: 'dev' | 'vendedor' | 'marketing' | 'disenadora' | 'finanzas' | null;
  role_approved?: boolean | null;
}

export interface DataInterface {
  fetchItems: () => Promise<Item[]>;
  fetchProfile: (id: string) => Promise<Profile | null>;
}

export interface Project {
  id: string;
  user_id: string;
  client_profile_id: string | null;
  title: string;
  description: string | null;
  status: 'active' | 'completed' | 'paused' | 'cancelled';
  created_at: string;
}

export interface Payment {
  id: string;
  user_id: string;
  project_id: string | null;
  amount: number;
  status: 'pending' | 'paid' | 'overdue';
  description: string | null;
  invoice_number: string | null;
  due_date?: string | null;
  created_at: string;
}

export interface Contact {
  id: string;
  user_id: string;
  name: string;
  email: string | null;
  phone: string | null;
  type: 'lead' | 'client' | 'partner';
  status: string | null;
  created_at: string;
  // Bloque 2a (leads): vacíos en bases sin la migración 20240116.
  company?: string | null;
  project_summary?: string | null;
  source?: string | null;
  in_pool?: boolean;
  owner_id?: string | null;
  claimed_at?: string | null;
}

export interface DashboardKPIs {
  activeProjects: number;
  monthlyRevenue: number;
  pendingPayments: number;
  pipelineLeads: number;
}

export interface AdminKPIs {
  totalUsers: number;
  activeProjects: number;
  monthlyRevenue: number;
  pendingPayments: number;
}

export interface Report {
  id: string;
  user_id: string;
  title: string;
  prompt: string;
  content: string | null;
  status: 'pending' | 'generating' | 'done' | 'error';
  error_msg: string | null;
  created_at: string;
}

export type DealStatus = 'draft' | 'sent_to_client' | 'client_revised' | 'developer_reviewing' | 'accepted' | 'closed_won';

export interface Deal {
  id: string;
  user_id: string;
  contact_id: string | null;
  client_profile_id: string | null;
  title: string;
  value: number;
  stage: 'prospecting' | 'qualification' | 'proposal' | 'negotiation' | 'closed_won' | 'closed_lost';
  status: DealStatus | null;
  probability: number;
  expected_close: string | null;
  scope_description: string | null;
  timeline: string | null;
  deposit_paid: boolean | null;
  forge_project_id: string | null;
  stripe_checkout_session_id: string | null;
  deposit_invoice_id: string | null;
  created_at: string;
  // Bloque 2b-2 (migración 20240117): vacíos en bases sin ella.
  monthly_amount?: number | null;
  deadline?: string | null;
  closed_at?: string | null;
  lost_reason?: string | null;
  // Migración 20240155: «Otros servicios» (informativo; no entra a la mensualidad ni a la comisión).
  other_services?: string | null;
  other_quoted?: number | null;
  other_monthly?: number | null;
}

export interface DealStageChange {
  id: string;
  from_stage: string | null;
  to_stage: string;
  changed_by: string | null;
  created_at: string;
}
