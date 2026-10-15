/** Type surface for src/utils/jsxInTs.js (2026-10-16). */
export function hasJsx(content: string): boolean;
export function renameJsxTsFiles(
  files: Map<string, string>,
  originalFiles: Map<string, string>,
  opts?: { errorFile?: string | null; errorMessage?: string },
): { files: Map<string, string>; renamed: [string, string][] };
