import { SupabaseService } from './SupabaseService';
import type { AccountEmailDesign } from '@/utils/accountEmailDesign.js';

export type AccountEmailState = 'active' | 'inactive' | 'none' | 'unknown';
export type AccountEmailKind = 'confirmation' | 'recovery';
/** design = los campos del diseño simple; null = el HTML ya es propio (sólo modo avanzado). */
export type AccountEmailTexts = Record<AccountEmailKind, { subject: string; html: string; design: AccountEmailDesign | null }>;
export interface AccountEmailDetails {
  state: AccountEmailState;
  /** Dominio desde el que salen hoy los correos. */
  domain: string | null;
  /** Dominio propio ya verificado en Resend y distinto del actual: se ofrece «Usar este dominio». */
  verifiedDomain: string | null;
  /** Dominios propios conectados al sitio y su estado para enviar correos. */
  candidates: { domain: string; state: 'none' | 'pending' | 'failed' | 'verified' }[];
  /** Fecha de creación de la llave del proyecto (nunca la llave). */
  keyCreated: string | null;
}

async function headers() {
  const { Authorization } = await SupabaseService.getInstance().getAuthHeader();
  return { 'Content-Type': 'application/json', Authorization };
}

const base = (projectId: string) => `/api/projects/${projectId}/email`;

/** Correos de cuenta del sitio (confirmar, recuperar contraseña). Nunca lanza. */
export const AccountEmailService = {
  async details(projectId: string): Promise<AccountEmailDetails> {
    try {
      const r = await fetch(`${base(projectId)}/account-status`, { headers: await headers() });
      if (!r.ok) return { state: 'unknown', domain: null, verifiedDomain: null, candidates: [], keyCreated: null };
      const b = await r.json();
      return { state: b.state, domain: b.domain ?? null, verifiedDomain: b.verifiedDomain ?? null, candidates: b.candidates ?? [], keyCreated: b.keyCreated ?? null };
    } catch {
      return { state: 'unknown', domain: null, verifiedDomain: null, candidates: [], keyCreated: null };
    }
  },

  async status(projectId: string): Promise<AccountEmailState> {
    return (await this.details(projectId)).state;
  },

  /** Crea la llave del proyecto y configura SMTP + plantillas (también rota la llave y cambia de dominio). true = quedó activo. */
  async activate(projectId: string, domain?: string): Promise<boolean> {
    try {
      const r = await fetch(`${base(projectId)}/account-setup`, { method: 'POST', headers: await headers(), body: JSON.stringify(domain ? { domain } : {}) });
      return r.ok;
    } catch {
      return false;
    }
  },

  /** Registra el dominio en Resend y escribe sus registros en Cloudflare ('prepare'), o revisa si ya verificó ('check'). */
  async domain(projectId: string, action: 'prepare' | 'check', domain: string): Promise<{ state: string } | { error: string }> {
    try {
      const r = await fetch(`${base(projectId)}/domain/${action}`, { method: 'POST', headers: await headers(), body: JSON.stringify({ domain }) });
      const b = await r.json().catch(() => ({}));
      if (!r.ok) {
        const clash = Array.isArray(b.conflicts) && b.conflicts.length ? ` (${b.conflicts.map((c: { type: string; name: string; content: string }) => `${c.type} ${c.name} → ${c.content}`).join('; ')})` : '';
        return { error: `${b.error ?? b.code ?? 'error'}${b.detail ? `: ${b.detail}` : ''}${clash}` };
      }
      return { state: String(b.state) };
    } catch {
      return { error: 'error' };
    }
  },

  async texts(projectId: string): Promise<AccountEmailTexts | null> {
    try {
      const r = await fetch(`${base(projectId)}/account-templates`, { headers: await headers() });
      return r.ok ? ((await r.json()) as AccountEmailTexts) : null;
    } catch {
      return null;
    }
  },

  /** null = guardado; si no, el código del motivo (MISSING_LINK, UNKNOWN_VARIABLE, SUBJECT, SCRIPT, HTML, SAVE_FAILED…). */
  async saveText(projectId: string, kind: AccountEmailKind, subject: string, body: { html: string } | { design: AccountEmailDesign }): Promise<string | null> {
    try {
      const r = await fetch(`${base(projectId)}/account-templates`, { method: 'PUT', headers: await headers(), body: JSON.stringify({ kind, subject, ...body }) });
      return r.ok ? null : String((await r.json().catch(() => ({}))).code ?? 'SAVE_FAILED');
    } catch {
      return 'SAVE_FAILED';
    }
  },

  /** Espera hasta ~60 s a que Auth coincida y manda la prueba a quien tiene la sesión. */
  async sendTest(projectId: string, kind: AccountEmailKind): Promise<'sent' | 'not_active' | 'failed'> {
    try {
      const r = await fetch(`${base(projectId)}/account-test`, { method: 'POST', headers: await headers(), body: JSON.stringify({ kind }) });
      if (!r.ok) return 'failed';
      return (await r.json()).sent ? 'sent' : 'not_active';
    } catch {
      return 'failed';
    }
  },
};
