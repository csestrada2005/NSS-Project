/** Type surface for src/utils/sheetRefiner.js (6D-P/P2b, 2026-10-29). */
export type SheetOrigin = 'cliente' | 'propuesta' | `archivo:${string}`;
export interface SheetLine { t: string; o: SheetOrigin | string; /** La pantalla marca la línea que el dueño editó o confirmó. */ r?: boolean }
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
export interface SheetInput { /** El nombre del proyecto: sin él no se juzgan los contactos de terceros. */ projectName?: string; prompt?: string; answers?: { question: string; answer: string }[]; material?: string }
export interface SheetReport {
  removed: { rule: number; line: string; why: string }[];
  /** Líneas «cliente»/«archivo» con un dato sin fuente que pasaron a «propuesta» (la regla 3 las quita si traen datos). */
  demoted: { line: string; why: string }[];
  restored: number;
  pendingAdded: number;
  proposed: number;
}
export function unlabel(t: string): string | null;
export function sheetSystem(): string;
export function sheetUser(input: SheetInput): string;
export function parseSheet(raw: string | undefined): ClientSheet | null;
export function canon(s: string): string;
export function enforceSheet(sheet: ClientSheet, input: SheetInput): { sheet: ClientSheet; report: SheetReport };
export function sheetMarkdown(sheet: ClientSheet): string;
export function proposedCount(sheet: ClientSheet): number;
export function sheetSections(sheet: ClientSheet | undefined | null): string[];
export function approveSheet(draft: ClientSheet, answers?: string[]): ClientSheet;
