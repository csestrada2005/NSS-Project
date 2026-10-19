/** Type surface for src/utils/moduleMaterialize.js (plain JS so node tests import it). 2026-10-20. */
import type { InfraModule } from '../services/modules/catalog';

export interface ModuleManifest {
  version: number;
  modules: Record<string, { version: string; hash: string }>;
}
export function readModuleManifest(files: Map<string, string> | undefined, manifestPath: string): ModuleManifest | null;
export function installedKinds(manifest: ModuleManifest | null, catalog: InfraModule[]): Set<string>;
export function modulesToInstall(
  files: Map<string, string>,
  catalog: InfraModule[],
  manifestPath: string,
  opts: { allowed: Set<string>; init?: boolean },
): InfraModule[];
export function materializeModules(
  files: Map<string, string>,
  catalog: InfraModule[],
  manifestPath: string,
  opts: { allowed: Set<string>; init?: boolean },
): { files: Map<string, string>; installed: string[]; restored: string[]; written: string[]; manifestChanged: boolean };
