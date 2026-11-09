/** Type surface for src/utils/privacyNotice.js (2026-11-09). */
type Files = Map<string, string> | Record<string, string>;
export function ownPrivacyTarget(files: Files): string | null;
export function effectivePrivacyUrl(privacyUrl: string | null | undefined, files: Files): string | null;
export function withPrivacyFixes<T extends Record<string, string>>(files: T, now?: Date): T;
