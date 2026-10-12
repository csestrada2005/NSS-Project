export function escapeApostrophesInLine(line: string): string | null;
export function planApostropheFix(
  batch: { errors: { message?: string | null; file?: string | null; line?: number | null }[] },
  files: Map<string, string>,
  protectedPaths?: Iterable<string>
): { files: Map<string, string>; fixes: string[] } | null;
