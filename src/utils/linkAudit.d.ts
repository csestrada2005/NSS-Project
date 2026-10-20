/** Type surface for src/utils/linkAudit.js (plain JS so node tests import it). 2026-10-20. */
export interface TableRoute { route: string; file: string; access?: string }
export interface LinkRef { file: string; line: number; start: number; body: string; target: string; path: string; dynamic: boolean }
export function matchRoute(pattern: string, path: string): boolean;
export function collectLinks(file: string, src: string): LinkRef[];
export function auditLinks(files: Map<string, string>, routes: TableRoute[]): {
  problems: LinkRef[];
  linkFixes: { file: string; start: number; body: string; to: string; why: string }[];
  tableFixes: { file: string; from: string; to: string }[];
  needsAi: { file: string; line: number; target: string; path: string }[];
};
export function applyLinkFixes(files: Map<string, string>, linkFixes: { file: string; start: number; body: string; to: string }[]): Map<string, string>;
export function linkRepairMessage(problem: { target: string }, routes: TableRoute[]): string;
