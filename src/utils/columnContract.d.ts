/** Type surface for src/utils/columnContract.js (plain JS so node tests import it). 2026-10-13. */

export interface ColumnMismatch {
  kind: 'column' | 'table';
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

export function columnUsesInCode(content: string): { table: string; column: string; line: number }[];

export function findColumnMismatches(
  files: Iterable<[string, string]>,
  opts?: { onlyPaths?: Iterable<string>; checkUnknownTables?: boolean },
): ColumnMismatch[];

export function contractErrorMessage(m: ColumnMismatch): string;

export function contractTelemetry(before: number, after: number): string;
