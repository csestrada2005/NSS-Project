/** Type surface for src/utils/repeatedBlocks.js (6E · E-C). */
export interface BlockField { key: string; label: string; kind: 'head' | 'label' | 'detail'; highlight?: boolean; long?: boolean }
export interface RepeatedBlock { name: string; slug: string; source: string; fields: BlockField[]; items: Record<string, string>[]; size?: number; /** A5: campos extra por elemento que no se pintan como texto (hoy: interes). */ extra?: { key: string; label: string }[] }
export const MIN_ITEMS: number;
export const LONG_WORDS: number;
export function normalizeForBlocks(text: string): string;
export function detectRepeatedBlocks(docs: { name: string; text: string }[]): RepeatedBlock[];
export function imageForItem(titulo: string, uploads: { name: string; url: string; roles?: string[] }[]): string | null;
export function blocksTs(block: RepeatedBlock, uploads?: { name: string; url: string; roles?: string[] }[]): { path: string; content: string };
/** A6: mayúscula inicial y punto final de una etiqueta corta. */
export function tidyLabelValue(v: string): string;
/** A5: las opciones del selector del formulario, de la línea de la ficha. [] si no hay. */
export function formOptions(sheet: { structure?: { lines?: { t: string }[] }[] } | undefined | null): string[];
/** A5: la opción del formulario que le corresponde a un título, o null. */
export function interestFor(titulo: string, options: string[]): string | null;
/** A5: el bloque con el campo `interes` por elemento (solo donde hay opción clara). */
export function withInterests(block: RepeatedBlock, options: string[]): RepeatedBlock;
export function blocksMarkdown(blocks: RepeatedBlock[]): string;
export function parseBlocks(designMd: string): { name: string; slug: string; exportName: string; count: number; fields: string[] }[];
export function blockViolations(files: Map<string, string>, designMd: string): { rule: string; path: string; text: string }[];
