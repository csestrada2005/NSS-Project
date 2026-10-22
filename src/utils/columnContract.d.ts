/** Type surface for src/utils/columnContract.js (plain JS so node tests import it). 2026-10-13. */

export interface ColumnMismatch {
  /** column/table: tablas; param/function: llamadas .rpc() a funciones de la base. */
  kind: 'column' | 'table' | 'param' | 'function' | 'recovery' | 'fallback' | 'fixedfield' | 'readback' | 'value';
  path: string;
  line: number;
  table: string;
  column: string | null;
  migration: string;
  known: string[];
}

export function tableColumnsFromMigrations(
  files: Iterable<[string, string]>,
): Map<string, { columns: Set<string>; migration: string }>;

export function sqlFunctionsFromMigrations(
  files: Iterable<[string, string]>,
): Map<string, { params: Set<string>; migration: string }>;

export function rpcCallsInCode(content: string): { fn: string; args: string[]; line: number }[];

export function columnUsesInCode(content: string): { table: string; column: string; line: number }[];

export function writesInCode(
  content: string,
): { table: string; op: string; line: number; keys: string[] | null; spread: boolean }[];

export function findColumnMismatches(
  files: Iterable<[string, string]>,
  opts?: { onlyPaths?: Iterable<string>; checkUnknownTables?: boolean },
): ColumnMismatch[];

/** Login (signInWithPassword) sin resetPasswordForEmail en todo src/. 2026-10-14. */
export function findMissingPasswordRecovery(files: Iterable<[string, string]>): ColumnMismatch[];

export function contractErrorMessage(m: ColumnMismatch): string;

export function contractTelemetry(before: number, after: number): string;

export function dynamicFromCalls(content: string): { line: number; chain: string }[];

export function objectParts(text: string, openBrace: number): string[] | null;
export function splitTop(body: string): string[];
export function lineOf(text: string, index: number): number;
