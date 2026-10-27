/** Type surface for src/utils/publicFunctionGuard.js (plain JS so node tests import it). 2026-10-21. */

export interface SqlFunction {
  path: string;
  name: string;
  statement: string;
  header: string;
  body: string;
  tag: string;
  /** Cuerpo que el guard no sabe leer (`as '…'`, `begin atomic`): nunca se ignora en silencio. */
  unreadable?: boolean;
}

export interface PublicFunctionFinding {
  kind:
    | 'fn-search-path'
    | 'fn-dynamic-sql'
    | 'fn-forbidden-write'
    | 'fn-not-insert-only'
    | 'fn-returns-rows'
    | 'fn-no-validation'
    | 'fn-destination-open'
    | 'fn-grant-to-anon'
    | 'fn-unreadable'
    | 'fn-module-modified'
    | 'fn-no-ficha';
  fn: string;
  path: string;
  fixable?: boolean;
  /** Se puede quitar de la migración propuesta sin IA (función de módulo redefinida). */
  removable?: boolean;
  /** Se intenta reparar, pero si no se logra NO se quita la función (fn-no-ficha): se avisa. */
  soft?: boolean;
  detail?: string;
}

export function functionsInSql(sql: unknown, path?: string): SqlFunction[];
export function anonInsertTablesInSql(sql: unknown): Set<string>;
export const normalizeBody: (body: unknown) => string;
export function moduleFunctionFingerprints(sqlTexts: Iterable<string>): Map<string, Set<string>>;
export function evaluatePublicFunctions(
  fns: SqlFunction[],
  opts?: { anonInsertTables?: Set<string>; grantsSql?: string; moduleFns?: Map<string, Set<string>> },
): PublicFunctionFinding[];
export function fixFunctionSearchPath(sql: string, fnNames: Set<string>): string;
export function removeFunctionsFromSql(sql: string, fnNames: Iterable<string>): string;
export function removeAnonGrants(sql: string): string;
export function guardFunctionsInMigration(
  sql: string,
  deps: {
    evaluate: (sql: string) => PublicFunctionFinding[];
    repair: (sql: string, findings: PublicFunctionFinding[]) => Promise<string | null>;
  },
): Promise<{ sql: string; outcome: 'clean' | 'fixed' | 'repaired' | 'fallback'; removed: string[]; fixed: string[]; soft: string[] }>;
export function fichaGaps(fn: { body: string; unreadable?: boolean }): string[];
