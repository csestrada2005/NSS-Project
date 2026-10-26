/** Type surface for src/utils/roleRequest.js (plain JS so node tests import it). 2026-10-26. */
import type { RoleSpec } from './roleSpec.js';

export function schemaForPrompt(schemas: Map<string, any> | null | undefined): string;
export function roleSystemPrompt(schemas: Map<string, any> | null | undefined): string;
export function parseRoleAnswer(text: string):
  | { kind: 'spec'; spec: RoleSpec; uncovered: string[] }
  | { kind: 'ask'; question: string }
  | { kind: 'other' }
  | { kind: 'bad' };
export type RolePlan =
  | { ok: true; spec: RoleSpec; path: string; sql: string; route: string; writes: Map<string, string>; policies: string[]; actions: string[] }
  | { ok: false; errors: { code: string; detail?: string }[]; ask: { table: string; level: string }[] };
export function planRole(spec: unknown, files: Iterable<[string, string]>, now?: number): RolePlan;
type T = (key: string, params?: Record<string, string | number>) => string;
export function describeRole(plan: Extract<RolePlan, { ok: true }>, uncovered: string[], t: T): string;
export function explainRoleErrors(errors: { code: string; detail?: string }[], t: T): string;
export type RoleZone =
  | { kind: 'none' }
  | { kind: 'waiting'; nombre: string; route: string }
  | { kind: 'error'; code: string; route: string }
  | { kind: 'ok'; nombre: string; route: string; writes: Map<string, string> };
export function applyRoleZone(rol: string, files: Map<string, string>, unapplied?: string[]): RoleZone;
