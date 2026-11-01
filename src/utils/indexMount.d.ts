/** Type surface for src/utils/indexMount.js (plain JS so node tests import it). */
export const INDEX_PATH: string;
export function mountOrphanSections(input: {
  steps: { order: number; action?: string; file_path: string }[];
  files: Map<string, string>;
}): { files: Map<string, string>; mounted: string[] } | null;
