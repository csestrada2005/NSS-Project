/** Type surface for src/utils/securityFix.js (node-test-importable JS). */
export const NEVER_IGNORE: readonly string[];
export const SECURITY_STORAGE_PREFIX: string;
export function markSecurityStale(projectId: string): void;
export const CHAT_FIX_KINDS: readonly string[];
export function chatFixMessage(
  findings: { kind: string; path?: string; table?: string; identifier?: string | null; detail?: string; policy?: string; columns?: string[] }[],
  t: (key: string, params?: Record<string, string>) => string
): string;
export function findingKey(f: { kind?: string; table?: string | null; policy?: string | null; path?: string | null; identifier?: string | null }): string;
export function isSecurityFixRequest(prompt: unknown): boolean;
export function findingInstruction(finding: {
  kind: string;
  table?: string;
  policy?: string;
  cmd?: string;
  columns?: string[];
  path?: string;
  identifier?: string | null;
  detail?: string;
}): string;
export function buildSecurityFixPrompt(
  findings: { kind: string }[],
  t: (key: string, params: Record<string, string>) => string
): string;
export function filesFingerprint(files: Map<string, string> | Iterable<[string, string]>): string;
