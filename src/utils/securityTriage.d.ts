/** Type surface for src/utils/securityTriage.js (plain JS so node tests import it). 2026-10-14. */
import type { SecurityFinding } from '../services/PlatformService';

export const NEVER_IGNORE: readonly string[];
export function findingKey(f: Partial<SecurityFinding>): string;
export function triageContextFiles(findings: SecurityFinding[], files: Map<string, string>): { path: string; content: string }[];
export const TRIAGE_SYSTEM: string;
export function buildTriageMessage(
  findings: SecurityFinding[],
  files: Map<string, string>,
  describe: (f: SecurityFinding) => string,
  lang: string,
): string;
export interface TriageDecision {
  fix: { finding: SecurityFinding; note: string }[];
  ignore: { finding: SecurityFinding; reason: string }[];
  ask: { finding: SecurityFinding; reason: string }[];
}
export function decideTriage(text: string, findings: SecurityFinding[]): TriageDecision;
