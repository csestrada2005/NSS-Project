/** Type surface for src/utils/publicFormGuard.js (plain JS so node tests import it). 2026-10-21. */

export interface PublicFormIssue {
  kind: 'must-be-function' | 'public-mutation' | 'fake-fallback' | 'send-fixed-field' | 'insert-read-back' | 'status-no-default' | 'send-server-default' | 'unverifiable';
  path: string;
  line: number;
  table: string;
  detail: string;
}

export function tableSchemas(files: Iterable<[string, string]>): Map<string, any>;

export function findPublicFormIssues(
  files: Iterable<[string, string]>,
  opts?: { onlyPaths?: Iterable<string> },
): PublicFormIssue[];

export function fakeFallbackMessage(i: Pick<PublicFormIssue, 'path' | 'line' | 'detail'>): string;

export function fixedFieldMessage(i: Pick<PublicFormIssue, 'path' | 'line' | 'table' | 'detail'>): string;
export function looksLikeStates(values: string[]): boolean;
export function insertReadBackMessage(i: Pick<PublicFormIssue, 'path' | 'line' | 'table'>): string;
