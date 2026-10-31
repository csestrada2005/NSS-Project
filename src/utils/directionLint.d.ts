/** Type surface for src/utils/directionLint.js (2c, 2026-10-15). */
export interface LintViolation {
  rule: string;
  path: string;
  line: number;
  text: string;
  fix?: 'auto';
  warn?: boolean;
  icon?: boolean;
  component?: boolean;
}
export function scanTags(src: string): { name: string; start: number; end: number; attrs: string; selfClosing: boolean }[];
export function lintFiles(files: Map<string, string>, opts?: { onlyPaths?: string[] }): { direction: string | null; violations: LintViolation[] };
export function lintCounts(violations: LintViolation[]): Record<string, number>;
export function autoFixButtons(files: Map<string, string>, onlyPaths?: string[]): { files: Map<string, string>; fixed: number };
export function autoFixFadedPhotos(files: Map<string, string>, onlyPaths?: string[]): { files: Map<string, string>; fixed: number };
export function autoFixDraftCatalog(files: Map<string, string>, onlyPaths?: string[]): { files: Map<string, string>; fixed: number };
export function autoFixDuplicateCity(files: Map<string, string>, onlyPaths?: string[]): { files: Map<string, string>; fixed: number };
export function autoFixOmittedSections(files: Map<string, string>, onlyPaths?: string[]): { files: Map<string, string>; fixed: number };
export function lintRepairMessage(v: LintViolation): string;
export function directionTelemetry(report: { found: Record<string, number>; remaining: Record<string, number> } | null): string;
export function autoFixMapBlock(files: Map<string, string>, onlyPaths?: string[]): { files: Map<string, string>; fixed: number };
export function autoFixPalette(files: Map<string, string>, onlyPaths?: string[] | null): { files: Map<string, string>; fixed: number; paths: string[] };
export function autoFixGridLayout(files: Map<string, string>, onlyPaths?: string[]): { files: Map<string, string>; fixed: number };
export const MAX_DARK_BLOCKS: number;
export function darkBlocks(files: Map<string, string>, designMd: string): { path: string; src: string; index: number }[];
