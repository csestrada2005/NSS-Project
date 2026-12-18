/**
 * PlatformService — singleton that wraps all /api/* calls, automatically
 * attaching the Supabase auth header to every request.
 */

import { SupabaseService } from './SupabaseService';
import { wyrdToast as toast } from '@/utils/wyrdToast';
import { getForgeLang } from '@/i18n/forge/lang';

/**
 * Structured compile error propagated from esbuild (server/compiler.js) so the
 * Verifier auto-fix can identify the exact offending file/line instead of
 * regex-scraping the flattened error string.
 */
export interface CompileErrorDetail {
  message: string | null;
  file: string | null;
  line: number | null;
  lineText: string | null;
}

/** Un error de la revisión de tipos (server/typecheck.js), como lo imprime tsc. */
/** W3: un hallazgo de la revisión antes de publicar (server/siteAudit.js). */
/** Reemplazar diseño: pending = el último cambio no terminó (sitio quizá incompleto); job = el último aplicar/restaurar del servidor. */
export interface StaticReplaceJob { kind: 'apply' | 'restore'; state: 'running' | 'ok' | 'restored' | 'failed'; done: number; total: number; code?: string; error?: string }
export interface StaticReplaceStatus { backup: { created_at: string; files: number; pending?: boolean } | null; job: StaticReplaceJob | null }
export interface SiteAuditFinding { tipo: string; gravedad: 'antes' | 'espera'; donde: string; detalle: string }
export interface SiteAudit { findings: SiteAuditFinding[]; peso: { total: number; inicio: number } }

export interface TypeIssue {
  file: string | null;
  line: number | null;
  column: number | null;
  code: number;
  message: string;
}

export type TypecheckResult =
  | { available: false; reason: string }
  | {
      available: true;
      errors: TypeIssue[];
      /** Paquetes npm sin tipos en el entorno del servidor: no verificables. */
      unverifiable: TypeIssue[];
      /** Archivos a los que se les borraron imports sin usar (sin modelo). */
      fixedFiles: Record<string, string>;
      autoFixed: number;
      durationMs: number;
    };

/** Un archivo del proyecto (foto o documento) en el almacén de Wyrd. */
/** UX2: ícono del código del sitio: un archivo suyo (missing = la etiqueta apunta a algo que no está) o una dirección de afuera. */
export type SiteIcon = { path: string; missing?: boolean } | { url: string } | { data: string };

export interface ProjectAsset {
  id: string;
  /** 'file' = archivo del sitio subido tal cual (ico, fuente, manifest…), en el almacén privado hasta copiarse al sitio. */
  kind: 'image' | 'document' | 'favicon' | 'file';
  public_url: string;
  mime_type: string;
  size_bytes: number;
  original_size: number | null;
  original_name: string;
  width: number | null;
  height: number | null;
  created_at: string;
  /** Ya hay una lectura guardada (adjuntarlo de nuevo no gasta créditos). */
  has_reading?: boolean;
  /** Solo del estudio (nunca viene del servidor): E2b, captura «solo mostrársela al editor»; no se guarda en el sitio. */
  reference?: boolean;
  /** Solo del estudio: CLIP2, archivo sacado de un zip; entra al sitio en ESTA ruta (reemplaza si ya existe). */
  sitePath?: string;
}

/** Una llave del proyecto (server/projectSecrets.js): sólo nombre y estado. */
export interface ProjectSecret {
  name: string;
  /** missing = una función la pide y el servidor no la tiene; unused = está y nadie la pide. */
  status: 'missing' | 'set' | 'unused';
  usedBy: string[];
}

/** Pestaña "Roles" (server/projectRoles.js). */
export interface ProjectFichaTable {
  table: string;
  linkColumn: string;
  profile: boolean;
  /** Obligatorios que Wyrd no sabe rellenar: el formulario los pregunta. */
  ask: { name: string; type: string }[];
  /** Obligatorios que se rellenan con lo que escribe el dueño: 'name' | 'phone'. */
  needs: ('name' | 'phone')[];
}
export type ProjectRolesState =
  | { status: 'no-db' | 'no-roles' | 'error' }
  | {
      status: 'ready';
      roles: string[];
      /** id → nombre para mostrar (módulo de cuentas 2.0; vacío con el enum de antes). */
      roleNames?: Record<string, string>;
      users: { id: string; email: string; createdAt: string; roles: string[] }[];
      fichas: ProjectFichaTable[];
    };
export interface NewProjectUser {
  email: string;
  password: string;
  role: string;
  name?: string;
  phone?: string;
  fichas: string[];
  extra?: Record<string, Record<string, string>>;
}

export interface ProjectSecretsResult {
  /** ready | none (sin base: no hay servidor) | unavailable | error */
  server: 'ready' | 'none' | 'unavailable' | 'error';
  secrets: ProjectSecret[];
}

/** Un hallazgo del chequeo de seguridad (server/securityCheck.js). */
export interface SecurityFinding {
  severity: 'grave' | 'aviso';
  kind: string;
  table?: string;
  policy?: string;
  cmd?: string;
  columns?: string[];
  path?: string;
  identifier?: string | null;
  /** rpc_*: qué no cuadra con la base (nombres de parámetros o de funciones; nunca valores). */
  detail?: string;
}

/** Hallazgo ignorado (server/securityIgnored.js): por la IA (aviso) o por una persona (grave). */
export interface IgnoredFinding {
  key: string;
  kind: string;
  severity: 'grave' | 'aviso';
  table: string | null;
  policy: string | null;
  path: string | null;
  /** B8a: desde 2026-11-26; las notas anteriores no las traen. */
  columns?: string[];
  identifier?: string | null;
  reason: string;
  by: 'ai' | 'user';
  at: string;
}

export interface SecurityCheckResult {
  /** 'checked' | 'none' (sin base) | 'unavailable' | 'error' */
  database: string;
  findings: SecurityFinding[];
  /** Lo ignorado: ya no cuenta en findings ni bloquea publicar (2026-10-14). */
  ignored?: IgnoredFinding[];
  checkedAt: string;
  /** B8a (sólo «Revisar» de la pestaña): graves que la IA cree a propósito; una persona confirma. */
  suggestions?: { key: string; reason: string }[];
  /** B8a: ok | skipped (nada que revisar) | failed (la IA no contestó). */
  triage?: 'ok' | 'skipped' | 'failed';
}

class PlatformService {
  // ---------------------------------------------------------------------------
  // Intent correlation (CIRUGÍA: cobro dentro del pipeline servido). One user
  // action ("intent") drives many /api/chat-forge calls (classify → plan →
  // implement → verify). The server accumulates tokens per intent and charges
  // server-side, so every forge request in the pipeline must carry the SAME
  // x-forge-intent-id. The browser runs one intent at a time (the run is gated
  // by an AbortController + generation overlay), so a single "current intent"
  // singleton is safe. userId/tokens are NEVER trusted from the client — the
  // server derives the user from auth and reads token usage from the upstream
  // response; this id only correlates the calls.
  // ---------------------------------------------------------------------------
  private currentIntent: { id: string; projectId?: string; intentType?: string } | null = null;

  /** Open a new intent and return its id. Call once, before the first forge call. */
  beginIntent(meta: { projectId?: string } = {}): string {
    const id =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `intent-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    this.currentIntent = { id, projectId: meta.projectId };
    return id;
  }

  /** Headers correlating a forge request to the open intent (empty if none). */
  getForgeIntentHeaders(): Record<string, string> {
    if (!this.currentIntent) return {};
    const h: Record<string, string> = { 'x-forge-intent-id': this.currentIntent.id };
    if (this.currentIntent.projectId) h['x-forge-project-id'] = this.currentIntent.projectId;
    if (this.currentIntent.intentType) h['x-forge-intent-type'] = this.currentIntent.intentType;
    return h;
  }

  /**
   * Close the open intent. This is an ACCELERATOR: it asks the server to charge
   * the accumulated tokens now so the balance chip refreshes promptly. It is not
   * required for correctness — the server sweeps idle intents and charges them
   * with no client trigger. Best-effort: any failure is swallowed (the sweep
   * still charges). Dispatches forge:credits-updated with the server's fresh
   * balance so the UI updates without a separate wallet read.
   */
  async closeIntent(): Promise<void> {
    const intent = this.currentIntent;
    this.currentIntent = null;
    if (!intent) return;
    try {
      const headers = await this.getHeaders();
      const response = await fetch('/api/credits/close', {
        method: 'POST',
        headers,
        body: JSON.stringify({ intentId: intent.id }),
      });
      this.handleAuthError(response);
      let detail: { balance: number | null; deducted: number } | undefined;
      if (response.ok || response.status === 402) {
        detail = await response.json().catch(() => undefined);
      }
      window.dispatchEvent(new CustomEvent('forge:credits-updated', { detail }));
    } catch (err) {
      console.warn('[PlatformService] closeIntent failed (sweep will charge):', err);
      // Still nudge the UI to re-read the wallet via its owner_read path.
      window.dispatchEvent(new CustomEvent('forge:credits-updated'));
    }
  }

  private async getHeaders(): Promise<HeadersInit> {
    const { Authorization } = await SupabaseService.getInstance().getAuthHeader();
    return {
      'Content-Type': 'application/json',
      Authorization,
    };
  }

  private handleAuthError(response: Response): void {
    if (response.status === 401) {
      toast.error('Session expired — please refresh the page.');
    }
  }

  /** Proxy a chat request to /api/chat (Anthropic). */
  async callChat(body: object): Promise<Response> {
    try {
      const baseHeaders = await this.getHeaders();
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { ...baseHeaders, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify(body),
      });
      this.handleAuthError(response);
      return response;
    } catch (err) {
      if (err instanceof Error && err.message.includes('Session expired')) {
        toast.error(err.message);
      }
      throw err;
    }
  }

  /** Check which platform services are configured server-side. */
  async checkPlatformServices(): Promise<Record<string, boolean>> {
    try {
      const headers = await this.getHeaders();
      const response = await fetch('/api/platform-check', {
        method: 'POST',
        headers,
      });
      this.handleAuthError(response);
      if (!response.ok) return {};
      return response.json();
    } catch (err) {
      if (err instanceof Error && err.message.includes('Session expired')) {
        toast.error(err.message);
      }
      return {};
    }
  }

  /** Trigger a managed Vercel deployment for the given project. */
  async deployProject(projectId: string): Promise<{
    url?: string;
    deploymentId?: string;
    error?: string;
    /** Bucket 6: errores de tipos que impedirían el build en Vercel (no se publicó). */
    typeErrors?: TypeIssue[];
    /** Enlace al log de Vercel de esta publicación, cuando falla. */
    inspectorUrl?: string | null;
    /** S3: publicación bloqueada por hallazgos graves de seguridad. */
    findings?: SecurityFinding[];
    database?: string;
    checkedAt?: string;
  }> {
    try {
      const headers = await this.getHeaders();
      const response = await fetch(`/api/deploy/${projectId}`, {
        method: 'POST',
        headers,
        body: '{}',   // el servidor lee los archivos guardados; mandar el sitio aquí rompía con «request entity too large»
      });
      this.handleAuthError(response);
      return response.json();
    } catch (err) {
      if (err instanceof Error && err.message.includes('Session expired')) {
        toast.error(err.message);
        return { error: err.message };
      }
      throw err;
    }
  }

  /**
   * Preflight credit check at the START of an intent. The server is
   * authoritative for admin / unlimited / free-prompt / balance state. A 402
   * means the user is out of credits and the pipeline must not run. Fails open
   * (allowed:true) on any network/parse error so a transient blip never blocks
   * a paying user.
   */
  async checkCredits(projectId?: string | null): Promise<{
    allowed: boolean;
    reason?: string;
    isFreePrompt?: boolean;
    isAdmin?: boolean;
    unlimited?: boolean;
    balance?: number | null;
  }> {
    try {
      const headers = await this.getHeaders();
      const response = await fetch('/api/credits/check', { method: 'POST', headers, body: JSON.stringify({ projectId: projectId ?? null }) });
      this.handleAuthError(response);
      if (response.status === 402) {
        // CAMBIO 2c — carry the server's reason so the UI picks the honest copy
        // (free-build-used vs insufficient-balance). Body parse is best-effort.
        const body = await response.json().catch(() => ({}));
        return { allowed: false, reason: body?.reason, balance: body?.balance ?? 0 };
      }
      if (!response.ok) return { allowed: true };
      return response.json();
    } catch (err) {
      console.warn('[PlatformService] checkCredits failed (failing open):', err);
      return { allowed: true };
    }
  }

  /**
   * Charge the wallet at the CLOSE of an intent. The server re-derives whether
   * to burn the free prompt, log admin usage, or atomically deduct credits, and
   * returns the NEW balance for the credit chip. Best-effort: on any error we
   * return null so the caller simply refreshes from the wallet instead.
   */
  async deductCredits(params: {
    tokensInput?: number;
    tokensOutput?: number;
    intentType?: string;
    projectId?: string;
  }): Promise<{ balance: number | null; deducted: number } | null> {
    try {
      const headers = await this.getHeaders();
      const response = await fetch('/api/credits/deduct', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          tokensInput: params.tokensInput ?? 0,
          tokensOutput: params.tokensOutput ?? 0,
          intentType: params.intentType ?? null,
          projectId: params.projectId ?? null,
        }),
      });
      this.handleAuthError(response);
      if (!response.ok && response.status !== 402) return null;
      return response.json();
    } catch (err) {
      console.warn('[PlatformService] deductCredits failed:', err);
      return null;
    }
  }

  /** Archivos del proyecto (fotos/documentos). Subir no usa IA: no gasta créditos. */
  async listAssets(projectId: string): Promise<ProjectAsset[]> {
    const headers = await this.getHeaders();
    const response = await fetch(`/api/projects/${projectId}/assets`, { headers });
    this.handleAuthError(response);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  }

  async uploadAsset(projectId: string, file: { name: string; type: string; data: string; raw?: boolean }): Promise<ProjectAsset> {
    const headers = await this.getHeaders();
    const response = await fetch(`/api/projects/${projectId}/assets`, { method: 'POST', headers, body: JSON.stringify(file) });
    this.handleAuthError(response);
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body?.error || `HTTP ${response.status}`);
    return body as ProjectAsset;
  }

  /** Dirección de la vista previa de un sitio importado (A2b). `available:false` = el servidor aún no tiene PREVIEW_HOST; lanza si la consulta falla. */
  async staticPreview(projectId: string): Promise<{ available: boolean; url?: string; isolated?: boolean; reason?: string }> {
    const response = await fetch(`/api/projects/${projectId}/static-preview`, { headers: await this.getHeaders() });
    this.handleAuthError(response);
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body?.error || `HTTP ${response.status}`);
    return body;
  }

  /** Páginas (.html) de un sitio importado, para el menú de la vista previa. Si falla, lista vacía (el menú no sale). */
  async staticPages(projectId: string): Promise<string[]> {
    try {
      const response = await fetch(`/api/projects/${projectId}/static-pages`, { headers: await this.getHeaders() });
      if (!response.ok) return [];
      const body = await response.json();
      return Array.isArray(body?.pages) ? body.pages.filter((p: unknown): p is string => typeof p === 'string') : [];
    } catch {
      return [];
    }
  }

  /** WN7: el sitio actual (sin lo de Wyrd) para descargar. ruta '' = el ZIP; '/files' = la lista y CONEXIONES.md. Lanza con el mensaje listo. */
  async staticExport(projectId: string, route: '' | '/files'): Promise<Response> {
    const response = await fetch(`/api/projects/${projectId}/static-export${route}`, { headers: await this.getHeaders() });
    this.handleAuthError(response);
    if (!response.ok) throw new Error((await response.json().catch(() => ({})))?.error || `HTTP ${response.status}`);
    return response;
  }

  /** C2: Reemplazar diseño. Un paso del servidor (start/files/analyze/apply/restore/abort). Lanza con el mensaje ya listo para mostrar. */
  async staticReplaceStep<T = Record<string, unknown>>(projectId: string, step: 'start' | 'files' | 'analyze' | 'apply' | 'restore' | 'abort', payload?: { path: string; data: string }): Promise<T> {
    const response = await fetch(`/api/projects/${projectId}/static-replace/${step}`, {
      method: 'POST',
      headers: await this.getHeaders(),
      body: payload ? JSON.stringify(payload) : undefined,
    });
    this.handleAuthError(response);
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(body?.error || `HTTP ${response.status}`), { status: response.status, code: body?.code as string | undefined });
    return body as T;
  }

  /** C2: el respaldo del diseño anterior y el último aplicar/restaurar (corre en segundo plano). null = no se pudo leer. */
  async staticReplaceStatus(projectId: string): Promise<StaticReplaceStatus | null> {
    try {
      const response = await fetch(`/api/projects/${projectId}/static-replace/status`, { headers: await this.getHeaders() });
      if (!response.ok) return null;
      const body = await response.json();
      return { backup: body?.backup ?? null, job: body?.job ?? null };
    } catch {
      return null;
    }
  }

  /** `step`: 'files' (un archivo: `path` + base64), 'finish' (marca el proyecto como sitio importado) o 'abort' (limpia lo subido). */
  async staticImportStep(projectId: string, step: 'files' | 'finish' | 'abort', payload?: { path: string; data: string }): Promise<void> {
    const response = await fetch(`/api/projects/${projectId}/static-import/${step}`, {
      method: 'POST',
      headers: await this.getHeaders(),
      body: payload ? JSON.stringify(payload) : undefined,
    });
    this.handleAuthError(response);
    if (response.ok) return;
    const body = await response.json().catch(() => ({}));
    // status y code viajan con el error: la subida decide si reintentar (red o 5xx) o si un DUPLICATE tras reintento ya es éxito.
    throw Object.assign(new Error(body?.error || `HTTP ${response.status}`), { status: response.status, code: body?.code as string | undefined });
  }

  /** Un retoque: el servidor lee los archivos, llama al modelo y guarda. Lanza con `.message` ya listo para mostrar al usuario. */
  async staticEdit(projectId: string, message: string, assetIds: string[] = [], diagnostics: string[] = [], currentPage = '', runId = '', targets: object[] = [], refIds: string[] = [], placed: { id: string; path: string }[] = [], docIds: string[] = [], mode: 'auto' | 'chat' = 'auto'): Promise<{ summary: string; changed: string[]; answer?: boolean; aiChanged?: { name: string; action: 'created' | 'updated' | 'deleted' }[]; dbChanged?: { table: string; action: 'created' | 'columns_added' | 'rows_added' }[]; accountsEnabled?: boolean; checks?: { type: string; selector: string; page?: string }[]; test?: string; changes?: { where: string; what: string }[]; notes?: string[]; deleted?: string[] }> {
    const response = await fetch(`/api/projects/${projectId}/static-edit`, {
      method: 'POST',
      headers: { ...(await this.getHeaders()), ...this.getForgeIntentHeaders() },
      body: JSON.stringify({ message, assetIds, ...(diagnostics.length ? { diagnostics } : {}), ...(currentPage ? { currentPage } : {}), ...(runId ? { runId } : {}), ...(targets.length ? { targets } : {}), ...(refIds.length ? { refIds } : {}), ...(placed.length ? { placed } : {}), ...(docIds.length ? { docIds } : {}), ...(mode === 'chat' ? { mode } : {}), lang: getForgeLang() }),
    });
    this.handleAuthError(response);
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body?.error || `HTTP ${response.status}`);
    return body;
  }

  /** D2: las tablas de la base del sitio con su modo de acceso. null = no se pudo leer. */
  async staticDbTables(projectId: string): Promise<{ name: string; access: 'catalog' | 'inbox' | 'private' | 'user' | 'members'; admin?: 'none' | 'read' | 'manage' }[] | null> {
    try {
      const response = await fetch(`/api/projects/${projectId}/static-db/tables`, { headers: await this.getHeaders() });
      if (!response.ok) return null;
      const body = await response.json();
      return Array.isArray(body?.tables) ? body.tables : null;
    } catch {
      return null;
    }
  }

  /** D3: ¿hay cuentas de usuario en el sitio y está abierto el registro? null = no se pudo leer. */
  async staticAuthStatus(projectId: string): Promise<{ enabled: boolean; signupOpen: boolean; confirmEmail: boolean; email: { available: boolean; active: boolean; sender: string | null } } | null> {
    try {
      const response = await fetch(`/api/projects/${projectId}/static-auth/status`, { headers: await this.getHeaders() });
      if (!response.ok) return null;
      const body = await response.json();
      return {
        enabled: body?.enabled === true,
        signupOpen: body?.signupOpen !== false,
        confirmEmail: body?.confirmEmail === true,
        email: { available: body?.email?.available === true, active: body?.email?.active === true, sender: typeof body?.email?.sender === 'string' ? body.email.sender : null },
      };
    } catch {
      return null;
    }
  }

  /** D3: una página de usuarios (solo lectura: correo, registro, último acceso). null = no se pudo leer. */
  async staticAuthUsers(projectId: string, page: number): Promise<{ users: { id?: string | null; admin?: boolean; email: string | null; created_at: string | null; last_sign_in_at: string | null }[]; rolesOn?: boolean; total: number; page: number; perPage: number } | null> {
    try {
      const response = await fetch(`/api/projects/${projectId}/static-auth/users?page=${page}`, { headers: await this.getHeaders() });
      return response.ok ? await response.json() : null;
    } catch {
      return null;
    }
  }

  /** D4: marcar o quitar a un administrador. Devuelve el valor confirmado, o null si no se pudo. */
  async staticAuthSetAdmin(projectId: string, userId: string, on: boolean): Promise<boolean | null> {
    try {
      const response = await fetch(`/api/projects/${projectId}/static-auth/users/${userId}/admin`, { method: 'PUT', headers: await this.getHeaders(), body: JSON.stringify({ on }) });
      if (!response.ok) return null;
      return (await response.json())?.admin === on ? on : null;
    } catch {
      return null;
    }
  }

  /** D4: el dueño le pone contraseña a un administrador. { ok } | { ok: false, code } (NOT_ADMIN, BAD_PASSWORD, WEAK_PASSWORD…). */
  async staticAuthSetAdminPassword(projectId: string, userId: string, password: string): Promise<{ ok: true } | { ok: false; code: string }> {
    try {
      const response = await fetch(`/api/projects/${projectId}/static-auth/users/${userId}/password`, { method: 'PUT', headers: await this.getHeaders(), body: JSON.stringify({ password }) });
      if (response.ok) return { ok: true };
      const body = await response.json().catch(() => ({}));
      return { ok: false, code: typeof body?.code === 'string' ? body.code : `HTTP_${response.status}` };
    } catch {
      return { ok: false, code: 'NETWORK' };
    }
  }

  /** D4: lo que pueden hacer los administradores en una tabla (none | read | manage). Devuelve el nivel confirmado, o null. */
  async staticDbSetAdminAccess(projectId: string, table: string, level: 'none' | 'read' | 'manage'): Promise<'none' | 'read' | 'manage' | null> {
    try {
      const response = await fetch(`/api/projects/${projectId}/static-db/tables/${encodeURIComponent(table)}/admin`, { method: 'PUT', headers: await this.getHeaders(), body: JSON.stringify({ level }) });
      if (!response.ok) return null;
      return (await response.json())?.admin === level ? level : null;
    } catch {
      return null;
    }
  }

  /** D3: «Permitir que cualquiera se registre». Devuelve el valor confirmado, o null si no se pudo cambiar. */
  async staticAuthSetSignup(projectId: string, open: boolean): Promise<boolean | null> {
    try {
      const response = await fetch(`/api/projects/${projectId}/static-auth/signup`, { method: 'PUT', headers: await this.getHeaders(), body: JSON.stringify({ open }) });
      if (!response.ok) return null;
      return (await response.json())?.signupOpen === open ? open : null;
    } catch {
      return null;
    }
  }

  /** D3b: activa el correo de cuentas del sitio (idempotente). true si quedó activo. */
  async staticAuthSetupEmail(projectId: string): Promise<boolean> {
    try {
      const response = await fetch(`/api/projects/${projectId}/static-auth/email/setup`, { method: 'POST', headers: await this.getHeaders() });
      return response.ok && (await response.json())?.active === true;
    } catch {
      return false;
    }
  }

  /** D3b: «Pedir confirmación de correo al registrarse». Devuelve el valor confirmado, o null si no se pudo cambiar. */
  async staticAuthSetConfirmation(projectId: string, on: boolean): Promise<boolean | null> {
    try {
      const response = await fetch(`/api/projects/${projectId}/static-auth/confirmation`, { method: 'PUT', headers: await this.getHeaders(), body: JSON.stringify({ on }) });
      if (!response.ok) return null;
      return (await response.json())?.confirmEmail === on ? on : null;
    } catch {
      return null;
    }
  }

  /** D3c: «Usar el Google de este negocio»: estado, valores para copiar en Google Cloud y condiciones. null si no se pudo leer. */
  async staticGoogleOwn(projectId: string): Promise<{ configured: boolean; clientIdHint: string | null; customDomain: string | null; values: { authorizedDomains: string[]; jsOrigins: string[]; redirectUri: string }; conditions: { confirmEmail: boolean; unverified: number } } | null> {
    try {
      const response = await fetch(`/api/projects/${projectId}/static-auth/google-own`, { headers: await this.getHeaders() });
      return response.ok ? await response.json() : null;
    } catch {
      return null;
    }
  }

  /** El secreto pasa una vez hacia el servidor y de ahí a Supabase; nada se guarda. */
  async staticGoogleOwnSave(projectId: string, clientId: string, clientSecret: string): Promise<boolean> {
    try {
      const response = await fetch(`/api/projects/${projectId}/static-auth/google-own`, { method: 'PUT', headers: await this.getHeaders(), body: JSON.stringify({ clientId, clientSecret }) });
      return response.ok;
    } catch {
      return false;
    }
  }

  /** «Exigirles nueva contraseña». Devuelve cuántos usuarios, o null si no se pudo. */
  async staticGoogleOwnRequireReset(projectId: string): Promise<number | null> {
    try {
      const response = await fetch(`/api/projects/${projectId}/static-auth/google-own/require-reset`, { method: 'POST', headers: await this.getHeaders() });
      return response.ok ? Number((await response.json())?.count ?? 0) : null;
    } catch {
      return null;
    }
  }

  /** «Volver al de Wyrd». */
  async staticGoogleOwnOff(projectId: string): Promise<boolean> {
    try {
      const response = await fetch(`/api/projects/${projectId}/static-auth/google-own`, { method: 'DELETE', headers: await this.getHeaders() });
      return response.ok && (await response.json())?.configured === false;
    } catch {
      return false;
    }
  }

  /** D3: correos de los user_id de una tabla «user» (hasta 50). {} si no se pudo. */
  async staticAuthEmails(projectId: string, ids: string[]): Promise<Record<string, string | null>> {
    try {
      const response = await fetch(`/api/projects/${projectId}/static-auth/emails`, { method: 'POST', headers: await this.getHeaders(), body: JSON.stringify({ ids }) });
      return response.ok ? ((await response.json())?.emails ?? {}) : {};
    } catch {
      return {};
    }
  }

  /** B: el dueño cambia UNA celda de una tabla de su sitio. No lanza: devuelve el código del servidor para avisar con claridad. */
  async staticDbUpdateCell(projectId: string, cell: { table: string; id: string; column: string; value: unknown }): Promise<{ ok: true } | { ok: false; code: string; type?: string }> {
    try {
      const response = await fetch(`/api/projects/${projectId}/static-db/rows`, { method: 'PATCH', headers: await this.getHeaders(), body: JSON.stringify(cell) });
      if (response.ok) return { ok: true };
      const body = await response.json().catch(() => ({}));
      return { ok: false, code: typeof body?.code === 'string' ? body.code : `HTTP_${response.status}`, type: body?.type };
    } catch {
      return { ok: false, code: 'NETWORK' };
    }
  }

  /** D1: estado de la base de datos de un sitio importado. null = no se pudo leer (el panel no adivina). */
  async staticDbStatus(projectId: string): Promise<{ state: 'none' | 'preparing' | 'ready'; connected: boolean } | null> {
    try {
      const response = await fetch(`/api/projects/${projectId}/static-db/status`, { headers: await this.getHeaders() });
      if (!response.ok) return null;
      const body = await response.json();
      return { state: body.state, connected: body.connected === true };
    } catch {
      return null;
    }
  }

  /** D1: activa la base (si falta) y conecta el sitio. `preparing` = Supabase aún la termina (202). Lanza con `.message` listo para mostrar. */
  async staticDbConnect(projectId: string): Promise<{ state: 'preparing' | 'ready'; connected: boolean; tagged?: number }> {
    const response = await fetch(`/api/projects/${projectId}/static-db/connect`, { method: 'POST', headers: await this.getHeaders() });
    this.handleAuthError(response);
    const body = await response.json().catch(() => ({}));
    if (!response.ok && response.status !== 202) throw new Error(body?.error || `HTTP ${response.status}`);
    return { state: body.state === 'ready' ? 'ready' : 'preparing', connected: body.connected === true, tagged: body.tagged };
  }

  /** CL-1: ¿está encendida la copia congelada «para el cliente»? y en qué host se abre (el servidor es la fuente; nada va escrito en el código). */
  async staticClientConfig(): Promise<{ enabled: boolean; previewHost: string | null }> {
    try {
      const response = await fetch('/api/static-client-version/config', { headers: await this.getHeaders() });
      const body = response.ok ? await response.json() : null;
      return { enabled: body?.enabled === true, previewHost: typeof body?.previewHost === 'string' ? body.previewHost : null };
    } catch {
      return { enabled: false, previewHost: null };
    }
  }

  /** CL-1: congela una copia del sitio importado y devuelve su token. Lanza con `.message` listo para mostrar. */
  async freezeClientVersion(projectId: string): Promise<string> {
    const response = await fetch(`/api/projects/${projectId}/client-version`, { method: 'POST', headers: await this.getHeaders() });
    this.handleAuthError(response);
    const body = await response.json().catch(() => ({}));
    if (!response.ok || typeof body?.token !== 'string') throw new Error(body?.error || `HTTP ${response.status}`);
    return body.token;
  }

  /** CL-1: borra una copia congelada (si la fila del cliente no se pudo guardar). No lanza: es limpieza. */
  async deleteClientVersion(projectId: string, token: string): Promise<void> {
    try {
      await fetch(`/api/projects/${projectId}/client-version/${token}`, { method: 'DELETE', headers: await this.getHeaders() });
    } catch { /* limpieza: si falla, la copia queda sin fila que la use */ }
  }

  /** B4: UN paso de la prueba (el ciclo lo lleva el estudio). Lanza con `.message` listo para mostrar. */
  async staticTestStep(projectId: string, body: unknown): Promise<{ action: { kind: string; say?: string } } | { done: true; report: { passed: string[]; failed: string[]; notes: string[] } }> {
    const response = await fetch(`/api/projects/${projectId}/static-test/step`, {
      method: 'POST',
      headers: { ...(await this.getHeaders()), ...this.getForgeIntentHeaders() },
      body: JSON.stringify(body),
    });
    this.handleAuthError(response);
    const out = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(out?.error || `HTTP ${response.status}`);
    return out;
  }

  /** Cuántas funciones de IA tiene el proyecto (0 si la pasarela está apagada o falla). */
  async siteAiCount(projectId: string): Promise<number> {
    try {
      const response = await fetch(`/api/projects/${projectId}/site-ai`, { headers: await this.getHeaders() });
      return response.ok ? ((await response.json())?.functions?.length ?? 0) : 0;
    } catch {
      return 0;
    }
  }

  /** Tras restaurar una versión: el servidor recalcula los tamaños del índice de archivos. */
  /** B5.1: los pasos que el editor lleva hasta ahora (el texto `doing` de cada herramienta). null = no se pudo leer (no pasa nada). */
  async staticEditProgress(projectId: string, runId: string): Promise<{ steps: string[]; kinds?: string[]; done: boolean } | null> {
    try {
      const response = await fetch(`/api/projects/${projectId}/static-edit/progress/${encodeURIComponent(runId)}`, { headers: await this.getHeaders() });
      if (!response.ok) return null;
      const body = await response.json();
      return Array.isArray(body?.steps) ? { steps: body.steps.filter((x: unknown): x is string => typeof x === 'string'), ...(Array.isArray(body?.kinds) ? { kinds: body.kinds.map((k: unknown) => (typeof k === 'string' ? k : '')) } : {}), done: Boolean(body.done) } : null;
    } catch {
      return null;
    }
  }

  async staticEditResync(projectId: string): Promise<void> {
    await fetch(`/api/projects/${projectId}/static-edit/resync`, { method: 'POST', headers: await this.getHeaders() }).catch(() => undefined);
  }

  /** Dirección para abrir un archivo; la de un documento privado caduca en minutos. */
  async getAssetUrl(projectId: string, assetId: string): Promise<string> {
    const headers = await this.getHeaders();
    const response = await fetch(`/api/projects/${projectId}/assets/${assetId}/url`, { headers });
    this.handleAuthError(response);
    const body = await response.json().catch(() => ({}));
    if (!response.ok || typeof body?.url !== 'string') throw new Error(body?.error || `HTTP ${response.status}`);
    return body.url;
  }

  /** Documentos: privado (sólo la IA lo lee) ↔ público (el sitio puede ofrecerlo). */
  async setAssetVisibility(projectId: string, assetId: string, visibility: 'public' | 'private'): Promise<ProjectAsset> {
    const headers = await this.getHeaders();
    const response = await fetch(`/api/projects/${projectId}/assets/${assetId}`, { method: 'PATCH', headers, body: JSON.stringify({ visibility }) });
    this.handleAuthError(response);
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body?.error || `HTTP ${response.status}`);
    return body as ProjectAsset;
  }

  async deleteAsset(projectId: string, assetId: string): Promise<void> {
    const headers = await this.getHeaders();
    const response = await fetch(`/api/projects/${projectId}/assets/${assetId}`, { method: 'DELETE', headers });
    this.handleAuthError(response);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
  }

  /** UX2: el ícono que trae el código de un sitio importado (null = no tiene). */
  async getSiteIcon(projectId: string): Promise<SiteIcon | null> {
    const headers = await this.getHeaders();
    const response = await fetch(`/api/projects/${projectId}/site-icon`, { headers });
    this.handleAuthError(response);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return (await response.json()).icon ?? null;
  }

  /** Miniatura del ícono del sitio (dirección blob: que el que llama debe soltar). */
  async getSiteIconFile(projectId: string): Promise<string | null> {
    const headers = await this.getHeaders();
    const response = await fetch(`/api/projects/${projectId}/site-icon/file`, { headers });
    this.handleAuthError(response);
    return response.ok ? URL.createObjectURL(await response.blob()) : null;
  }

  /** Pone el ícono en el sitio y actualiza todas sus páginas (sin IA). */
  async setSiteIcon(projectId: string, file: { type: string; data: string }): Promise<{ icon: SiteIcon; pages: number; paths?: string[] }> {
    const headers = await this.getHeaders();
    const response = await fetch(`/api/projects/${projectId}/site-icon`, { method: 'PUT', headers, body: JSON.stringify(file) });
    this.handleAuthError(response);
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body?.error || `HTTP ${response.status}`);
    return body;
  }

  /** Favicon propio (bloque 2): uno por proyecto; se aplica al publicar. null = automático. */
  async getFavicon(projectId: string): Promise<ProjectAsset | null> {
    const headers = await this.getHeaders();
    const response = await fetch(`/api/projects/${projectId}/favicon`, { headers });
    this.handleAuthError(response);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  }

  async uploadFavicon(projectId: string, file: { name: string; type: string; data: string }): Promise<ProjectAsset> {
    const headers = await this.getHeaders();
    const response = await fetch(`/api/projects/${projectId}/favicon`, { method: 'PUT', headers, body: JSON.stringify(file) });
    this.handleAuthError(response);
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body?.error || `HTTP ${response.status}`);
    return body as ProjectAsset;
  }

  async deleteFavicon(projectId: string): Promise<void> {
    const headers = await this.getHeaders();
    const response = await fetch(`/api/projects/${projectId}/favicon`, { method: 'DELETE', headers });
    this.handleAuthError(response);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
  }

  /** Llaves del proyecto (2026-10-08): nombres y estado; el valor nunca vuelve. */
  async listProjectSecrets(projectId: string, opts: { missingOnly?: boolean } = {}): Promise<ProjectSecretsResult> {
    const headers = await this.getHeaders();
    const response = await fetch(`/api/projects/${projectId}/secrets${opts.missingOnly ? '?only=missing' : ''}`, { headers });
    this.handleAuthError(response);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  }

  async setProjectSecret(projectId: string, name: string, value: string): Promise<void> {
    const headers = await this.getHeaders();
    const response = await fetch(`/api/projects/${projectId}/secrets`, { method: 'PUT', headers, body: JSON.stringify({ name, value }) });
    this.handleAuthError(response);
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(body?.error || `HTTP ${response.status}`), { code: body?.code });
  }

  async deleteProjectSecret(projectId: string, name: string): Promise<void> {
    const headers = await this.getHeaders();
    const response = await fetch(`/api/projects/${projectId}/secrets/${encodeURIComponent(name)}`, { method: 'DELETE', headers });
    this.handleAuthError(response);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
  }

  /** Pestaña "Roles" (2026-10-14): roles, usuarios y fichas de la base del proyecto. */
  async getProjectRoles(projectId: string): Promise<ProjectRolesState> {
    const headers = await this.getHeaders();
    const response = await fetch(`/api/projects/${projectId}/roles`, { headers });
    this.handleAuthError(response);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  }

  async createProjectUser(projectId: string, input: NewProjectUser): Promise<void> {
    const headers = await this.getHeaders();
    const response = await fetch(`/api/projects/${projectId}/roles/users`, { method: 'POST', headers, body: JSON.stringify(input) });
    this.handleAuthError(response);
    const body = await response.json().catch(() => ({}));
    if (!response.ok || !body?.ok) throw Object.assign(new Error(body?.detail || body?.error || `HTTP ${response.status}`), { code: body?.error });
  }

  async setProjectUserRole(projectId: string, userId: string, role: string, assign: boolean): Promise<void> {
    const headers = await this.getHeaders();
    const response = await fetch(`/api/projects/${projectId}/roles/users/${encodeURIComponent(userId)}`, {
      method: 'PUT', headers, body: JSON.stringify({ role, assign }),
    });
    this.handleAuthError(response);
    const body = await response.json().catch(() => ({}));
    if (!response.ok || !body?.ok) throw Object.assign(new Error(body?.detail || body?.error || `HTTP ${response.status}`), { code: body?.error });
  }

  async deleteProjectUser(projectId: string, userId: string, confirmEmail: string): Promise<void> {
    const headers = await this.getHeaders();
    const response = await fetch(`/api/projects/${projectId}/roles/users/${encodeURIComponent(userId)}`, {
      method: 'DELETE', headers, body: JSON.stringify({ confirmEmail }),
    });
    this.handleAuthError(response);
    const body = await response.json().catch(() => ({}));
    if (!response.ok || !body?.ok) throw Object.assign(new Error(body?.detail || body?.error || `HTTP ${response.status}`), { code: body?.error });
  }

  /** B8a: una persona marca un hallazgo «a propósito» con su nota. */
  async ignoreSecurityFinding(projectId: string, key: string, reason: string): Promise<void> {
    const headers = await this.getHeaders();
    const response = await fetch(`/api/projects/${projectId}/security-ignored`, {
      method: 'POST', headers, body: JSON.stringify({ key, reason, by: 'user' }),
    });
    this.handleAuthError(response);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
  }

  /** B8a: chequeo + revisión con IA (cobrada en el intent abierto). */
  async securityTriage(projectId: string): Promise<SecurityCheckResult> {
    const response = await fetch(`/api/projects/${projectId}/security-triage`, {
      method: 'POST',
      headers: { ...(await this.getHeaders()), ...this.getForgeIntentHeaders() },
      body: JSON.stringify({ lang: getForgeLang() }),
    });
    this.handleAuthError(response);
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body?.error || `HTTP ${response.status}`);
    }
    return response.json();
  }

  async unignoreSecurityFinding(projectId: string, key: string): Promise<void> {
    const headers = await this.getHeaders();
    const response = await fetch(`/api/projects/${projectId}/security-ignored`, {
      method: 'DELETE', headers, body: JSON.stringify({ key }),
    });
    this.handleAuthError(response);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
  }

  /** Agente de seguridad (S1): chequeo con reglas fijas contra la base real y el código. */
  async securityCheck(projectId: string): Promise<SecurityCheckResult> {
    const headers = await this.getHeaders();
    const response = await fetch(`/api/projects/${projectId}/security-check`, { method: 'POST', headers });
    this.handleAuthError(response);
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body?.error || `HTTP ${response.status}`);
    }
    return response.json();
  }

  /** Get deployment status for a project. */
  /** W3: revisión antes de publicar (servidor; no gasta créditos). */
  async auditSite(projectId: string): Promise<SiteAudit> {
    const headers = await this.getHeaders();
    const response = await fetch(`/api/deploy/${projectId}/audit`, { headers });
    this.handleAuthError(response);
    if (!response.ok) throw new Error(`audit ${response.status}`);
    return response.json();
  }

  /** WN9: última revisión del sitio publicado (vigilante diario). */
  async getSiteHealth(projectId: string): Promise<SiteHealth | null> {
    const headers = await this.getHeaders();
    const response = await fetch(`/api/projects/${projectId}/site-health`, { headers });
    this.handleAuthError(response);
    if (!response.ok) throw new Error(`site-health ${response.status}`);
    return (await response.json()).health ?? null;
  }

  /** WN9: «Revisar ahora» (solo este sitio). */
  async runSiteHealth(projectId: string): Promise<SiteHealth> {
    const headers = await this.getHeaders();
    const response = await fetch(`/api/projects/${projectId}/site-health/run`, { method: 'POST', headers });
    this.handleAuthError(response);
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error ?? `site-health ${response.status}`);
    return body.health;
  }

  async getDeploymentStatus(projectId: string): Promise<{ url: string | null; lastDeployedAt: string | null; status: string; connectingDomain?: string | null; needsDomain?: boolean }> {
    try {
      const headers = await this.getHeaders();
      const response = await fetch(`/api/deploy/${projectId}/status`, { headers });
      this.handleAuthError(response);
      return response.json();
    } catch (err) {
      if (err instanceof Error && err.message.includes('Session expired')) {
        toast.error(err.message);
      }
      throw err;
    }
  }
}

export type SiteHealth = { status: 'ok' | 'fail'; checks: { id: string; label: string; ok: boolean; detail?: string }[]; checked_at: string };

export const platformService = new PlatformService();
