/** Type surface for src/utils/moduleMaterialize.js (plain JS so node tests import it). 2026-10-20. */
import type { InfraModule } from '../services/modules/catalog';

export interface ModuleManifest {
  version: number;
  /** `sql`: 'pending' = código instalado pero la migración aún no se aplicó; 'applied' = ya está en la base. */
  modules: Record<string, { version: string; hash: string; sql?: 'pending' | 'applied' }>;
  /** Ruta que declaró el plan para cada página. */
  routes?: Record<string, string>;
}
export function readModuleManifest(files: Map<string, string> | undefined, manifestPath: string): ModuleManifest | null;
export function installedKinds(manifest: ModuleManifest | null, catalog: InfraModule[], opts?: { includePending?: boolean }): Set<string>;
export function pendingModules(manifest: ModuleManifest | null, catalog: InfraModule[]): InfraModule[];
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
export function markSqlApplied(manifestText: string | undefined, appliedPaths: Iterable<string>, catalog: InfraModule[]): string | null;
export function declaredRoutesOf(manifest: ModuleManifest | null): Record<string, string>;
export function withDeclaredRoutes(manifestText: string | undefined, routes: Record<string, string>): string | null;
