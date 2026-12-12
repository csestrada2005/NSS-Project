import { SupabaseService } from './SupabaseService';

// Aprobación de roles de la plataforma: SIEMPRE por el servidor. La base
// rechaza cualquier cambio de `role`/`role_approved` hecho desde el navegador
// (candado protect_profile_privileges), y además un admin sólo puede leer su
// propia fila de `profiles` — la lista de pendientes también viene de aquí.

export interface PendingProfile {
  id: string;
  full_name: string | null;
  email: string | null;
  pending_role: 'admin' | 'dev' | 'cliente' | null;
  avatar_url: string | null;
}

export interface TeamProfile {
  id: string;
  full_name: string | null;
  email: string | null;
  role: string | null;
  pending_role: string | null;
  last_seen: string | null;
  avatar_url: string | null;
}

async function authHeaders() {
  const { Authorization } = await SupabaseService.getInstance().getAuthHeader();
  return { 'Content-Type': 'application/json', Authorization };
}

export interface ErrorGroup {
  ids: string[];
  area: 'wyrd' | 'crm' | 'sitio' | 'navegador';
  route: string | null;
  status: number | null;
  message: string;
  count: number;
  first_at: string;
  last_at: string;
  users: string[];
  resolved: boolean;
}

export const AdminService = {
  async getErrors(): Promise<ErrorGroup[]> {
    const response = await fetch('/api/admin/errors', { headers: await authHeaders() });
    if (!response.ok) throw new Error(`errors ${response.status}`);
    const data = await response.json();
    return Array.isArray(data?.groups) ? data.groups : [];
  },

  async resolveErrors(ids: string[]): Promise<void> {
    const response = await fetch('/api/admin/errors/resolve', { method: 'POST', headers: await authHeaders(), body: JSON.stringify({ ids }) });
    if (!response.ok) throw new Error(`resolve ${response.status}`);
  },

  async getPendingUsers(): Promise<PendingProfile[]> {
    const response = await fetch('/api/admin/pending-users', { headers: await authHeaders() });
    if (!response.ok) throw new Error(`pending-users ${response.status}`);
    const data = await response.json();
    return Array.isArray(data?.users) ? data.users : [];
  },

  async getTeam(): Promise<TeamProfile[]> {
    const response = await fetch('/api/admin/team', { headers: await authHeaders() });
    if (!response.ok) throw new Error(`team ${response.status}`);
    const data = await response.json();
    return Array.isArray(data?.users) ? data.users : [];
  },

  async grantRole(userId: string, role: string): Promise<void> {
    const response = await fetch(`/api/admin/users/${encodeURIComponent(userId)}/role`, {
      method: 'POST',
      headers: await authHeaders(),
      body: JSON.stringify({ role }),
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data?.error || `role ${response.status}`);
    }
  },

  async revokeRole(userId: string): Promise<void> {
    const response = await fetch(`/api/admin/users/${encodeURIComponent(userId)}/revoke`, { method: 'POST', headers: await authHeaders() });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data?.error || `revoke ${response.status}`);
    }
  },

  /** Elimina a una persona (definitivo). Si el servidor lo rechaza, el error trae `code` (has_projects, has_activity, is_admin, self…). */
  async deleteUser(userId: string): Promise<void> {
    const response = await fetch(`/api/admin/users/${encodeURIComponent(userId)}`, { method: 'DELETE', headers: await authHeaders() });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw Object.assign(new Error(data?.error || `delete ${response.status}`), { code: data?.code as string | undefined });
    }
  },

  /** `dealId` = un deal ganado (pestaña «Clientes»); `projectId` = proyecto de la tabla vieja. */
  /** Quita a un socio del panel de un deal: deja de ver el proyecto. */
  async removePartner(dealId: string, profileId: string): Promise<void> {
    const response = await fetch('/api/admin/clients/partner/remove', { method: 'POST', headers: await authHeaders(), body: JSON.stringify({ dealId, profileId }) });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data?.error || `remove ${response.status}`);
    }
  },

  /** `partner: true` = otra persona en el panel de un deal que ya tiene cliente (socio). */
  async inviteClient(input: { email: string; fullName: string; dealId?: string; projectId?: string; partner?: boolean }): Promise<void> {
    const response = await fetch('/api/admin/clients/invite', { method: 'POST', headers: await authHeaders(), body: JSON.stringify(input) });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data?.error || `invite ${response.status}`);
    }
  },

  async reassign(kind: 'lead' | 'deal', id: string, toUserId: string, reason?: string): Promise<void> {
    const response = await fetch('/api/admin/reassign', {
      method: 'POST',
      headers: await authHeaders(),
      body: JSON.stringify({ kind, id, toUserId, reason: reason?.trim() || undefined }),
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data?.error || `reassign ${response.status}`);
    }
  },

  async decideRole(userId: string, decision: 'approve' | 'reject'): Promise<void> {
    const response = await fetch(`/api/admin/users/${encodeURIComponent(userId)}/role-decision`, {
      method: 'POST',
      headers: await authHeaders(),
      body: JSON.stringify({ decision }),
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data?.error || `role-decision ${response.status}`);
    }
  },
};
