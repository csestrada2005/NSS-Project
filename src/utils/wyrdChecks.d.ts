export interface CheckFinding {
  level: 'ERROR' | 'AVISO';
  rule: string;
  file: string;
  line: number;
  msg: string;
  /** asset-sin-usar: el nombre del archivo subido, sin el prefijo del almacenamiento. */
  name?: string;
}

export function checkProject(
  input: Map<string, string> | Record<string, string>,
  opts?: { allowStock?: boolean },
): CheckFinding[];
export function errorsOf(findings: CheckFinding[]): CheckFinding[];
export function findingKey(x: CheckFinding): string;
export function newErrors(before: CheckFinding[], after: CheckFinding[]): CheckFinding[];
/** Los archivos subidos que el sitio no usa (avisos `asset-sin-usar`), por nombre. */
export function unusedAssets(findings: CheckFinding[]): string[];
export function errorRules(findings: CheckFinding[]): string[];
