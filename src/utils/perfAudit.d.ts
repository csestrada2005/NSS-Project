/** Type surface for src/utils/perfAudit.js (node-test-importable JS). */
export interface PerfItem { url?: string; selector?: string; snippet?: string; wasted?: number }
export interface PerfIssue { id: string; cat: 'performance' | 'accessibility' | 'best-practices'; title: string; display: string | null; items: PerfItem[] }
export const PERF_FIX_REQUEST: RegExp;
export const PERF_WARN_ONLY: readonly string[];
export function isPhotoAudit(id: string): boolean;
export function psiIssues(data: unknown): PerfIssue[];
export function mergeIssues(...lists: PerfIssue[][]): PerfIssue[];
export function sitePath(url: string, base: string): string | null;
export const SCENE3D_FIX_REQUEST: RegExp;
export function has3d(files: Map<string, string> | Record<string, string>): boolean;
