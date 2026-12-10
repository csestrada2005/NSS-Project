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
export interface PerfIgnored { id: string; title: string; items: string[]; reason: string; by: 'ai' | 'wyrd' | 'user'; at: string }
export function perfIgnoreEntry(issue: PerfIssue, reason: string, at?: Date, by?: PerfIgnored['by']): PerfIgnored | null;
export function splitPerfIgnored(issues: PerfIssue[], ignored: PerfIgnored[] | null | undefined): { active: PerfIssue[]; hidden: (PerfIssue & { ignored: PerfIgnored })[] };
export function withPerfIgnored(list: PerfIgnored[] | null | undefined, entries: PerfIgnored[]): PerfIgnored[];
