/** Type surface for src/utils/publicFunctionGuard.js (plain JS so node tests import it). 2026-10-21. */

export interface SqlFunction {
  path: string;
  name: string;
  statement: string;
  header: string;
  body: string;
  tag: string;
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
    | 'fn-grant-to-anon';
  fn: string;
  path: string;
  fixable?: boolean;
  detail?: string;
}

export function functionsInSql(sql: unknown, path?: string): SqlFunction[];
export function anonInsertTablesInSql(sql: unknown): Set<string>;
export function evaluatePublicFunctions(
  fns: SqlFunction[],
  opts?: { anonInsertTables?: Set<string>; grantsSql?: string },
): PublicFunctionFinding[];
export function fixFunctionSearchPath(sql: string, fnNames: Set<string>): string;
