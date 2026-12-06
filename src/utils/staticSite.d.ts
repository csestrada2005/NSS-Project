export const STATIC_LIMITS: {
  totalBytes: number;
  files: number;
  fileBytes: number;
  textBytes: number;
  htmlBytes: number;
  rawEntries: number;
  dailyImports: number;
};

export function normalizePath(raw: unknown): { path: string; error?: undefined } | { error: string; path?: undefined };
export function classifyPath(path: string): { action: 'silent' | 'reject' } | { action: 'warn'; reason: string } | { action: 'ok'; type: 'text' | 'binary' };
export function isReservedPath(path: string): boolean;
export function isPublishable(path: string): boolean;
export function contentTypeFor(path: string): string;
export function chooseStore(path: string, size: number, opts?: { utf8?: boolean }): 'files' | 'bucket';

export interface ZipEntryInfo { name: string; dir: boolean; size: number }
export type ZipPlan =
  | { ok: true; files: { path: string; zipName: string; size: number }[]; discarded: { path: string; reason: string }[]; totalBytes: number }
  | { ok: false; error: string };
export function planZip(entries: ZipEntryInfo[]): ZipPlan;
export function planAddZip(entries: ZipEntryInfo[]): ZipPlan;
