export interface CheckFinding {
  level: 'ERROR' | 'AVISO';
  rule: string;
  file: string;
  line: number;
  msg: string;
}

export function checkProject(
  input: Map<string, string> | Record<string, string>,
  opts?: { allowStock?: boolean },
): CheckFinding[];
export function errorsOf(findings: CheckFinding[]): CheckFinding[];
export function findingKey(x: CheckFinding): string;
export function newErrors(before: CheckFinding[], after: CheckFinding[]): CheckFinding[];
export function errorRules(findings: CheckFinding[]): string[];
