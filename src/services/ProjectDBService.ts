/**
 * ProjectDBService — service for per-project Supabase database operations.
 * Routes calls through /api/db/:projectId/* instead of the main Supabase client.
 */

import { SupabaseService } from './SupabaseService';

interface DBCredentials {
  projectUrl: string | null;
  anonKey: string | null;
}

interface ProvisionResult {
  projectUrl: string;
  anonKey: string;
  provisioned: boolean;
}

class ProjectDBService {
  private async getHeaders(): Promise<HeadersInit> {
    const { Authorization } = await SupabaseService.getInstance().getAuthHeader();
    return { 'Content-Type': 'application/json', Authorization };
  }

  /** Provision a new Supabase project for the given forge project. */
  async provision(projectId: string): Promise<ProvisionResult> {
    const headers = await this.getHeaders();
    const response = await fetch(`/api/db/provision/${projectId}`, {
      method: 'POST',
      headers,
    });
    return response.json();
  }

  /**
   * Crea la base si falta y espera a que esté lista (1–3 min). Nunca lanza:
   * `ok: false` con el motivo. El servidor no crea dos a la vez por proyecto.
   */
  async ensureDatabase(projectId: string): Promise<{ ok: true; created: boolean } | { ok: false; reason: string }> {
    try {
      const before = await this.getCredentials(projectId);
      if (before.projectUrl) return { ok: true, created: false };
      const headers = await this.getHeaders();
      const response = await fetch(`/api/db/provision/${projectId}`, { method: 'POST', headers });
      const body = await response.json().catch(() => ({}));
      if (response.ok && body?.provisioned) return { ok: true, created: true };
      return { ok: false, reason: String(body?.error ?? `HTTP ${response.status}`) };
    } catch (e) {
      return { ok: false, reason: e instanceof Error ? e.message : String(e) };
    }
  }

  /**
   * Reinstala el contrato SQL de una base que existe pero quedó a medias
   * (2026-10-12). No crea otra base. Tarda hasta ~2 min si Supabase tarda.
   */
  async repairDatabase(projectId: string): Promise<{ ok: boolean }> {
    try {
      const headers = await this.getHeaders();
      const response = await fetch(`/api/db/repair/${projectId}`, { method: 'POST', headers });
      return { ok: response.ok };
    } catch {
      return { ok: false };
    }
  }

  /** Borra el proyecto y, si tiene, su base de Supabase (primero la base). */
  async deleteProject(projectId: string): Promise<{ ok: boolean; error?: string }> {
    const headers = await this.getHeaders();
    const response = await fetch(`/api/projects/${projectId}`, { method: 'DELETE', headers });
    const body = await response.json().catch(() => ({}));
    return response.ok ? { ok: true } : { ok: false, error: String(body?.error ?? response.status) };
  }

  /** Get the project's Supabase URL and anon key for client-side use. */
  async getCredentials(projectId: string): Promise<DBCredentials> {
    const headers = await this.getHeaders();
    const response = await fetch(`/api/db/${projectId}/credentials`, { headers });
    return response.json();
  }

  /** Execute a SQL query against the project's Supabase instance. */
  async query(projectId: string, sql: string): Promise<{ data: unknown; error: unknown }> {
    const headers = await this.getHeaders();
    const response = await fetch(`/api/db/${projectId}/query`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ sql }),
    });
    return response.json();
  }

  /** Get the schema for the project's Supabase instance. */
  async getSchema(projectId: string): Promise<{ data: unknown; error: unknown }> {
    const headers = await this.getHeaders();
    const response = await fetch(`/api/db/${projectId}/schema`, { headers });
    return response.json();
  }

  /** Resumen de la base DEL PROYECTO (tablas, personas registradas, latencia). */
  async getOverview(projectId: string): Promise<ProjectDBOverview> {
    const headers = await this.getHeaders();
    const response = await fetch(`/api/db/${projectId}/overview`, { headers });
    if (!response.ok) return { provisioned: true, connected: false, latencyMs: null, tables: null, users: null };
    return response.json();
  }
}

export type ProjectDBOverview =
  | { provisioned: false }
  | { provisioned: true; connected: boolean; latencyMs: number | null; tables: number | null; users: number | null };

export const projectDBService = new ProjectDBService();
