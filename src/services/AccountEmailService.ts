import { SupabaseService } from './SupabaseService';

export type AccountEmailState = 'active' | 'inactive' | 'none' | 'unknown';

async function headers() {
  const { Authorization } = await SupabaseService.getInstance().getAuthHeader();
  return { 'Content-Type': 'application/json', Authorization };
}

/** Correos de cuenta del sitio (confirmar, recuperar contraseña). Nunca lanza. */
export const AccountEmailService = {
  async status(projectId: string): Promise<AccountEmailState> {
    try {
      const r = await fetch(`/api/projects/${projectId}/email/account-status`, { headers: await headers() });
      return r.ok ? ((await r.json()).state as AccountEmailState) : 'unknown';
    } catch {
      return 'unknown';
    }
  },

  /** Crea la llave del proyecto y configura SMTP + plantillas. true = quedó activo. */
  async activate(projectId: string): Promise<boolean> {
    try {
      const r = await fetch(`/api/projects/${projectId}/email/account-setup`, { method: 'POST', headers: await headers() });
      return r.ok;
    } catch {
      return false;
    }
  },
};
