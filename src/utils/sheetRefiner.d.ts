/** Type surface for src/utils/sheetRefiner.js (6D-P/P2b, 2026-10-29). */
export type SheetOrigin = 'cliente' | 'propuesta' | `archivo:${string}`;
export interface SheetLine { t: string; o: SheetOrigin | string }
export interface ClientSheet {
  what: SheetLine[];
  facts: SheetLine[];
  rules: SheetLine[];
  exact: SheetLine[];
  structure: { section: string; lines: SheetLine[] }[];
  invented: SheetLine[];
  never: SheetLine[];
  pending: { t: string }[];
}
export interface SheetInput { prompt?: string; answers?: { question: string; answer: string }[]; material?: string }
export interface SheetReport {
  removed: { rule: number; line: string; why: string }[];
  restored: number;
  pendingAdded: number;
  proposed: number;
}
export function sheetSystem(): string;
export function sheetUser(input: SheetInput): string;
export function parseSheet(raw: string | undefined): ClientSheet | null;
export function canon(s: string): string;
export function enforceSheet(sheet: ClientSheet, input: SheetInput): { sheet: ClientSheet; report: SheetReport };
export function sheetMarkdown(sheet: ClientSheet): string;
export function proposedCount(sheet: ClientSheet): number;
