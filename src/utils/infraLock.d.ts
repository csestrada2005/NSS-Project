/** Type surface for src/utils/infraLock.js (2026-10-16). */
export const INFRA_KINDS: string[];
export const PATTERN_KIND: Record<string, string>;
export const INFRA_CUES: Record<string, RegExp>;
export const ADMIN_ONLY: string;
export const KIND_LABEL: { es: Record<string, string>; en: Record<string, string> };
export function quotedIn(quote: string, text: string): boolean;
export function existingInfra(files: Map<string, string> | undefined): Set<string>;
export function allowedInfra(input: {
  claims?: { kind: string; quote: string }[];
  request: string;
  files?: Map<string, string>;
}): {
  allowed: Set<string>;
  quoted: { kind: string; quote: string }[];
  rejected: { kind: string; quote: string; reason: 'not-in-request' | 'no-cue' | 'whatsapp' }[];
  existing: Set<string>;
  /** Modalidad del módulo de cuentas: 'admin' (sólo el dueño), 'clientes' o null si no hay cuentas. */
  accountsMode: 'admin' | 'clientes' | null;
};
export function filterPatterns(ids: string[], allowed: Set<string>): { kept: string[]; removed: { id: string; kind: string }[] };
export function planInfraPaths(steps: { file_path?: string }[]): string[];
export function unrequestedInfraNote(paths: string[]): string;
export function infraUnrequestedTelemetry(paths: string[]): string;
export function dropPoliciesWithUndefinedRoleFns(sql: string, allSql: string[]): { sql: string; removed: string[] };
