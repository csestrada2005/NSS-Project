/** Type surface for src/utils/visualMeasure.js (revisión visual, 2026-10-15). */
export const MEASURE_VIEWPORTS: Record<'laptop' | 'mobile', { width: number; height: number; label: string; mobile: boolean }>;
export const REPAIRABLE: string[];
export function measureHead(vp: 'laptop' | 'mobile', id: string, route?: string | null): string;
export function injectMeasure(html: string, vp: 'laptop' | 'mobile', id: string, route?: string | null): string;
export function locate(oid: string | null | undefined, oidMap: Record<string, string>, oidLines: Record<string, (number | null)[]>): { path: string; line: number | null } | null;
export interface MeasuredFinding { kind: string; vp?: string; owner: string | null; oid?: string | null; other?: string | null; kit?: string | null; text?: string; detail?: Record<string, unknown> }
export function isSevere(f: MeasuredFinding): boolean;
export function kitMetricKey(f: MeasuredFinding, manifest: { pieces?: Record<string, { status: string; version?: string }> } | null): string | null;
export function compareMeasurements(
  before: MeasuredFinding[], after: MeasuredFinding[],
  locateBefore: (f: MeasuredFinding) => { path: string } | null, locateAfter: (f: MeasuredFinding) => { path: string } | null,
): { improved: boolean; worse: string[]; before: number; after: number };
export function describeFinding(f: MeasuredFinding): { en: string; es: string };
export function findingsToRepairs(
  findings: MeasuredFinding[],
  oidMap: Record<string, string>,
  oidLines: Record<string, (number | null)[]>,
  opts?: { onlyPaths?: string[] | null; files?: Map<string, string> | null },
): { message: string; file: string; line: number | null; lineText: string | null }[];
export function sameCode(snapshot: Map<string, string>, current: Map<string, string>): boolean;
export function codeHash(files: Map<string, string>): string;
export function judgeRepairsByFile(
  before: MeasuredFinding[], after: MeasuredFinding[],
  locateBefore: (f: MeasuredFinding) => { path: string } | null,
  locateAfter: (f: MeasuredFinding) => { path: string } | null,
  repairedPaths: string[],
): { keep: string[]; revert: string[]; reason: string; measureAgain: boolean };
export function findingCounts(findings: MeasuredFinding[]): Record<string, number>;
export function visualTelemetry(report: { found: Record<string, number>; remaining: Record<string, number>; skipped?: string; deferred?: boolean } | null): string;
export function componentChain(stack: string | null | undefined): string[];
export function crashLocation(f: MeasuredFinding, files: Map<string, string> | null | undefined): { path: string; line: number | null } | null;
export const MAX_EXTRA_ROUTES: number;
export function measureRoutes(files: Map<string, string>): {
  routes: string[];
  skipped: { path: string; reason: 'protegida' | 'sin valor real' | 'tope' }[];
};
