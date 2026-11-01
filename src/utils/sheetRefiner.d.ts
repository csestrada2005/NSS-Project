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
export interface SheetInput { /** El nombre del proyecto: sin él no se juzgan los contactos de terceros. */ projectName?: string; prompt?: string; answers?: { question: string; answer: string }[]; material?: string; /** A4: los archivos subidos (nombre, papel, medidas). */ uploads?: { name: string; roles?: string[]; width?: number | null; height?: number | null }[] }
export interface SheetReport {
  removed: { rule: number; line: string; why: string }[];
  /** Líneas «cliente»/«archivo» con un dato sin fuente que pasaron a «propuesta» (la regla 3 las quita si traen datos). */
  demoted: { line: string; why: string }[];
  /** Z7: líneas a las que se les quitó HTML o una URL de asset. */
  cleaned: number;
  /** Z7: reglas «archivo:» que el material no dice y pasaron a «cliente» o «propuesta». */
  relabeled: number;
  restored: number;
  pendingAdded: number;
  proposed: number;
}
export function unlabel(t: string): string | null;
export function sheetSystem(): string;
export function sheetUser(input: SheetInput): string;
/** A1+A8: el valor genérico concreto de una línea «por definir» de lo que la experiencia necesita, o null. */
/** A4: corrige la extensión de un nombre de archivo subido (.png → .webp) cuando solo eso cambia. */
export function fixAssetNames(text: string, uploads?: { name: string }[]): string;
export function concreteDefault(line: string): string | null;
export function isInternalNote(text: string): boolean;
export function parseSheet(raw: string | undefined): ClientSheet | null;
export function canon(s: string): string;
export function cleanAssetMarkup(t: string): string;
export function enforceSheet(sheet: ClientSheet, input: SheetInput): { sheet: ClientSheet; report: SheetReport };
export function sheetMarkdown(sheet: ClientSheet): string;
export function proposedCount(sheet: ClientSheet): number;
export function sheetSections(sheet: ClientSheet | undefined | null): string[];
export function approveSheet(draft: ClientSheet, answers?: string[]): ClientSheet;
