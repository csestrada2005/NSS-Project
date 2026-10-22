/** Type surface for src/utils/valueContract.js (plain JS so node tests import it). 2026-10-21/22. */
export interface ValueMismatch {
  path: string;
  line: number;
  /** rpc: la función llamada; insert: el insert directo a una tabla. */
  via: 'rpc' | 'insert';
  /** La función (rpc) o la tabla (insert). */
  fn: string;
  /** El parámetro (rpc) o la columna (insert). */
  param: string;
  field: string;
  arrayName: string;
  itemVar: string;
  valueKey: string;
  fixKey: string | null;
  closed: string[];
  valueAt: number;
  reason?: string;
}
export function closedListsOfFunctions(files: Map<string, string>): Map<string, Map<string, string[]>>;
export function closedListsOfTables(files: Map<string, string>): Map<string, Map<string, string[]>>;
export function findValueMismatches(files: Map<string, string>, onlyPaths?: Iterable<string>): ValueMismatch[];
export function applyValueFixes(files: Map<string, string>, mismatches: ValueMismatch[]): Map<string, string>;
export function valueMismatchMessage(m: ValueMismatch): string;
