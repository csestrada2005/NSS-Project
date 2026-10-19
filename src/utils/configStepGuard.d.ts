/** Type surface for src/utils/configStepGuard.js (plain JS so node tests import it). */
export function dropConfigSteps<T extends { order: number; file_path: string; requires_steps: number[] }>(
  steps: T[],
  userRequest?: string,
  opts?: { siteData?: boolean; wyrdApp?: boolean },
): { steps: T[]; dropped: string[] };
