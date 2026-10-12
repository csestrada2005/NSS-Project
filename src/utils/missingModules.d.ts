/**
 * Type surface for the plain-JS missing-modules check (src/utils/missingModules.js).
 * Hand-written, mismo arreglo que planGuard.d.ts y orphanDetect.d.ts.
 */

export const MISSING_MODULES_MAX_ROUNDS: number;
export const MISSING_MODULES_MAX_FILES: number;

export interface MissingModule {
  path: string;
  importer: string;
  spec: string;
  importLine: string;
  usage: string[];
}

export function targetPathFor(spec: string, importer: string): string | null;

export function findMissingModules(
  files: Map<string, string> | Record<string, string>,
  original: Map<string, string> | Record<string, string>
): MissingModule[];

export function stepForMissing(
  missing: Pick<MissingModule, 'path' | 'importer' | 'importLine' | 'usage'>,
  order: number
): {
  order: number;
  description: string;
  file_path: string;
  action: 'create';
  requires_steps: number[];
  summary: string;
};

export function missingBuiltTelemetry(paths: Iterable<string>): string;
