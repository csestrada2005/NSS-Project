/**
 * Type surface for the plain-JS RLS policy guard (src/utils/rlsPolicyGuard.js).
 * Hand-written so the browser build stays typed while the implementation
 * remains node-test-importable JavaScript — same arrangement as
 * migrationGate.d.ts, migrationPath.d.ts and planGuard.d.ts.
 */

/** Closed, frozen set of column names that mark a table as role/permission-bearing. */
export const ROLE_COLUMN_NAMES: readonly string[];

/**
 * The (normalized) tables this SQL declares with a role/permission column,
 * via `CREATE TABLE (...)` or `ALTER TABLE ... ADD COLUMN`. Exported (G-6,
 * clientCodeGuard) so the client-code guard can reuse the same "role table"
 * source of truth against the same migration batch instead of
 * reimplementing this detection — purely additive, no behavior change to
 * this module's own exports.
 */
export function tablesWithRoleColumnInSql(sql: string): Set<string>;

/** Why a finding was raised. `'missing-rls'` is BLOQUE 1-TER. */
export type RlsFindingReason = 'public-write-policy' | 'client-write-policy' | 'role-column' | 'missing-rls' | 'unparseable';

/**
 * Any RLS command this guard's parser recognizes other than `SELECT` — the
 * one operation on the allow-list (BLOQUE 1-BIS). Anything not `SELECT`
 * (`DELETE` included) is disallowed when public and the table is
 * role-bearing; this is a closed enumeration only because the underlying
 * `FOR` clause parser only recognizes these five keywords, not because the
 * guard enumerates dangers itself.
 */
export type RlsDangerousCommand = 'INSERT' | 'UPDATE' | 'DELETE' | 'ALL';

/** One migration's SQL content, as the caller has it in memory. */
export interface RlsMigrationInput {
  path: string;
  sql: unknown;
}

/**
 * One offending policy, one table missing `ENABLE ROW LEVEL SECURITY`, or one
 * unreadable file. `table`/`policy`/`command`/`statement` are all `null`
 * when `reason` is `'unparseable'` — nothing legible was found to name.
 * `policy`/`command` stay `null` and `insertAt` is set when `reason` is
 * `'missing-rls'` — there is no policy or command to report, only where to
 * splice the `ENABLE ROW LEVEL SECURITY` statement in `statement`.
 */
export interface RlsFinding {
  path: string;
  table: string | null;
  policy: string | null;
  command: RlsDangerousCommand | null;
  statement: string | null;
  reason: RlsFindingReason;
  /** Only set when `reason` is `'missing-rls'`: offset in that file's SQL to splice `statement` after. */
  insertAt?: number;
  /**
   * Only set when `reason` is `'missing-rls'` (G-5): whether this table also
   * has a role/permission column. `'missing-rls'` fires for any `CREATE
   * TABLE` in the batch since G-5, not just role-bearing ones — this flag is
   * what `rlsPolicyWarnings` reads to decide whether the warning can name the
   * server-function escape hatch (only true for role tables).
   */
  roleTable?: boolean;
}

export interface RlsVerdict {
  dangerous: boolean;
  findings: RlsFinding[];
}

/**
 * Evaluates a batch of migrations (the same batch an intent proposes
 * together) for TWO independent conditions: public-write RLS policies over
 * role-bearing tables (`'public-write-policy'`, BLOQUE 1-BIS, unchanged —
 * still scoped to tables with a role/permission column) and tables left
 * without `ENABLE ROW LEVEL SECURITY` in the same batch (`'missing-rls'`,
 * BLOQUE 1-TER). Since G-5, `'missing-rls'` fires for ANY table this batch
 * creates with `CREATE TABLE`, not just role-bearing ones — see `RlsFinding.
 * roleTable`. Fail-closed: unreadable SQL content produces a `dangerous:
 * true` verdict.
 */
export function evaluateRlsPolicies(migrations: Iterable<RlsMigrationInput>): RlsVerdict;

/**
 * The SQL of one file with the given findings' offending `CREATE POLICY`
 * statements removed, along with any `--` comment block glued directly above
 * each one (no blank line in between) — collapsing at most one blank line at
 * the seam. Idempotent; only acts on `reason: 'public-write-policy'` findings.
 */
export function removeDangerousPolicies(
  sql: string,
  findings: Iterable<Pick<RlsFinding, 'reason' | 'statement'>>
): string;

/**
 * The SQL of one file with the given findings' `ENABLE ROW LEVEL SECURITY`
 * statements spliced in at their `insertAt` anchor (right after the owning
 * `CREATE TABLE` or `ALTER TABLE`, before any policy). Idempotent; only acts
 * on `reason: 'missing-rls'` findings, applied from the highest `insertAt`
 * down so earlier anchors in the same text stay valid.
 */
export function addMissingRls(
  sql: string,
  findings: Iterable<Pick<RlsFinding, 'reason' | 'statement' | 'insertAt'>>
): string;

/**
 * ` [RLS_POLICY_BLOCKED:table:policy,...]` suffix for forge_intent_log; ''
 * when empty. Only `reason: 'public-write-policy'` findings feed this mark.
 */
/** Hidden instruction for the "Arreglarlo" button, or null when nothing to fix. 2026-10-13. */
export function rlsFixPrompt(
  findings: Iterable<{ table: string | null; command: string | null; reason: string }>,
  lang?: 'es' | 'en',
): string | null;

/** ` [CLIENT_WRITE_BLOCKED:tabla:política,…]` or ''. 2026-10-13. */
export function clientWritePolicyTelemetry(
  findings: Iterable<{ table: string | null; policy: string | null; reason: string }>,
): string;

export function rlsPolicyBlockedTelemetry(
  findings: Iterable<Pick<RlsFinding, 'table' | 'policy' | 'reason'>>
): string;

/**
 * ` [RLS_ENABLED:table,...]` suffix for forge_intent_log (BLOQUE 1-TER); ''
 * when empty. Sorted and deduplicated, log-only — never the user prompt.
 * Only `reason: 'missing-rls'` findings feed this mark; coexists with
 * `rlsPolicyBlockedTelemetry` when both conditions fire in the same run.
 */
export function rlsEnabledTelemetry(
  findings: Iterable<Pick<RlsFinding, 'table' | 'reason'>>
): string;

/**
 * ` [RLS_UNREADABLE:path,...]` suffix for forge_intent_log (BRIEF G-3); ''
 * when empty. Sorted and deduplicated by `path` (not `table` — an unreadable
 * file has none), log-only. Only `reason: 'unparseable'` findings feed this
 * mark; coexists with the other two marks in the same run.
 */
export function rlsUnreadableTelemetry(
  findings: Iterable<Pick<RlsFinding, 'path' | 'reason'>>
): string;

/**
 * The user-facing warning strings, covering all three reasons: distinct
 * affected tables for `'public-write-policy'` (names the operations removed)
 * and `'missing-rls'` (names that RLS was enabled and warns of the
 * functional consequence) — combined into one message per table when both
 * fire on it — plus one message per distinct unreadable `path` for
 * `'unparseable'`, telling the user to review that migration themselves
 * before applying it. Since G-5, a `'missing-rls'` finding's `roleTable`
 * flag decides whether the message can mention the server-function escape
 * hatch (only for role tables) or stays generic (any other table).
 */
export function rlsPolicyWarnings(
  findings: Iterable<Pick<RlsFinding, 'table' | 'command' | 'path' | 'reason' | 'roleTable'>>,
  /** Message language; defaults to 'es'. */
  lang?: 'es' | 'en'
): string[];

/** Admin-panel table guard (2026-10-21). 'admin-table-grant' only adds the admin policy; it never warns. */
export interface AdminTableFinding {
  path: string;
  table: string;
  policy: string | null;
  command: string;
  statement: string | null;
  reason: 'admin-table-open' | 'admin-table-shared' | 'admin-table-grant' | 'admin-table-unverifiable';
  detail?: string;
  panel?: 'cliente' | 'admin';
  fixable?: boolean;
  addAdminPolicy?: boolean;
}

export function evaluateAdminTables(
  migrations: Iterable<RlsMigrationInput>,
  files: Iterable<[string, string]>,
  opts?: { hasRole?: boolean; clientWrite?: { path: string; table: string | null }[] }
): { findings: AdminTableFinding[] };

export function fixAdminTables(
  sql: string,
  findings: Iterable<Pick<AdminTableFinding, 'table' | 'statement' | 'fixable' | 'addAdminPolicy' | 'panel'>>
): string;

export function adminTableWarnings(findings: Iterable<Partial<AdminTableFinding>>, lang?: 'es' | 'en'): string[];

export interface ClientTableFinding {
  path: string;
  table: string;
  policy: string;
  command: string;
  statement: string | null;
  reason: 'client-table-open' | 'client-table-shared' | 'client-table-owner-unknown' | 'client-table-unverifiable' | 'client-table-owner-no-fk';
  panel?: 'cliente';
  detail?: string;
  fixable?: boolean;
  addAdminPolicy?: boolean;
  needsOwnPolicy?: boolean;
}

export function evaluateClientTables(
  migrations: Iterable<RlsMigrationInput>,
  files: Iterable<[string, string]>,
  opts?: { hasRole?: boolean }
): { findings: ClientTableFinding[] };

export function hasOwnRowsPolicy(sql: string, table: string, schemas?: Map<string, unknown> | null, fnDefs?: Map<string, { params: string[]; body: string; sql: boolean }> | null): boolean;
export function removeOwnRowPolicies(sql: string, coveredTables: Set<string>, schemas: Map<string, unknown> | null, fnDefs?: Map<string, { params: string[]; body: string; sql: boolean }> | null): { sql: string; removed: { table: string; policy: string }[] };
export function functionDefsOf(files: Iterable<[string, string]>, migrations: Iterable<RlsMigrationInput>): Map<string, { params: string[]; body: string; sql: boolean }>;
export function ownerCheck(statement: string, table: string, schemas: Map<string, unknown> | null, notes?: { table: string; column: string }[] | null, fnDefs?: Map<string, { params: string[]; body: string; sql: boolean }> | null): 'none' | 'wrong' | 'unknown' | 'ok';
export function schemasOf(files: Iterable<[string, string]>, migrations: Iterable<RlsMigrationInput>): Map<string, unknown>;
export function liveTablesWithOwnRows(policies: { table: string; cmd?: string; roles?: unknown; qual?: string | null }[]): Set<string>;

export function clientTableWarnings(findings: Iterable<Partial<ClientTableFinding>>, lang?: 'es' | 'en', ownMissing?: string[]): string[];

export function isWyrdMigration(path: string): boolean;
export interface UnknownRoleFinding {
  path: string;
  table: string;
  policy: string;
  command: string;
  statement: string;
  role: string;
  reason: 'unknown-role';
}
export function evaluateUnknownRoles(migrations: Iterable<RlsMigrationInput>, known: Set<string>): { findings: UnknownRoleFinding[] };
export function fixUnknownRoles(sql: string, findings: Iterable<Pick<UnknownRoleFinding, 'statement'>>): string;
export function unknownRoleWarnings(findings: Iterable<Pick<UnknownRoleFinding, 'table' | 'role'>>, lang?: 'es' | 'en'): string[];
