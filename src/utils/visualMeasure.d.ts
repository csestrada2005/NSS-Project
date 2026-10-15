/** Type surface for src/utils/visualMeasure.js (revisión visual, 2026-10-15). */
export const MEASURE_VIEWPORTS: Record<'laptop' | 'mobile', { width: number; height: number; label: string; mobile: boolean }>;
export const REPAIRABLE: string[];
export function measureHead(vp: 'laptop' | 'mobile', id: string): string;
export function injectMeasure(html: string, vp: 'laptop' | 'mobile', id: string): string;
export function locate(oid: string | null | undefined, oidMap: Record<string, string>, oidLines: Record<string, (number | null)[]>): { path: string; line: number | null } | null;
export interface MeasuredFinding { kind: string; vp?: string; owner: string | null; oid?: string | null; other?: string | null; text?: string; detail?: Record<string, unknown> }
export function describeFinding(f: MeasuredFinding): { en: string; es: string };
export function findingsToRepairs(
  findings: MeasuredFinding[],
  oidMap: Record<string, string>,
  oidLines: Record<string, (number | null)[]>,
  opts?: { onlyPaths?: string[] | null; files?: Map<string, string> | null },
): { message: string; file: string; line: number | null; lineText: string | null }[];
export function findingCounts(findings: MeasuredFinding[]): Record<string, number>;
export function visualTelemetry(report: { found: Record<string, number>; remaining: Record<string, number>; skipped?: string } | null): string;
