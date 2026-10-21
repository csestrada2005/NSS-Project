/** Type surface for src/utils/valueContract.js (plain JS so node tests import it). 2026-10-21. */
export interface ValueMismatch {
  path: string;
  line: number;
  fn: string;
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
export function findValueMismatches(files: Map<string, string>, onlyPaths?: Iterable<string>): ValueMismatch[];
export function applyValueFixes(files: Map<string, string>, mismatches: ValueMismatch[]): Map<string, string>;
export function valueMismatchMessage(m: ValueMismatch): string;
