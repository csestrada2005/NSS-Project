/** Type surface for src/utils/repeatedBlocks.js (6E · E-C). */
export interface BlockField { key: string; label: string; kind: 'head' | 'label' | 'detail'; highlight?: boolean; long?: boolean }
export interface RepeatedBlock { name: string; slug: string; source: string; fields: BlockField[]; items: Record<string, string>[]; size?: number }
export const MIN_ITEMS: number;
export const LONG_WORDS: number;
export function normalizeForBlocks(text: string): string;
export function detectRepeatedBlocks(docs: { name: string; text: string }[]): RepeatedBlock[];
export function imageForItem(titulo: string, uploads: { name: string; url: string; roles?: string[] }[]): string | null;
export function blocksTs(block: RepeatedBlock, uploads?: { name: string; url: string; roles?: string[] }[]): { path: string; content: string };
export function blocksMarkdown(blocks: RepeatedBlock[]): string;
export function parseBlocks(designMd: string): { name: string; slug: string; exportName: string; count: number; fields: string[] }[];
export function blockViolations(files: Map<string, string>, designMd: string): { rule: string; path: string; text: string }[];
