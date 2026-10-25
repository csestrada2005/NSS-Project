/** Type surface for src/utils/moduleMaterialize.js (plain JS so node tests import it). 2026-10-20. */
import type { InfraModule } from '../services/modules/catalog';

export interface ModuleManifest {
  version: number;
  /** `sql`: 'pending' = código instalado pero la migración aún no se aplicó; 'applied' = ya está en la base. */
  modules: Record<string, { version: string; hash: string; sql?: 'pending' | 'applied'; mode?: 'admin' | 'clientes' }>;
  /** Lo que declaró el plan para cada página: un texto ("/nosotros") o `{ routes, access }` (paneles, varias rutas). */
  routes?: Record<string, string | { routes: string[]; access?: string }>;
}
export const ADMIN_ONLY: string;
export function allowedKeepingMode(files: Map<string, string>, manifestPath: string): Set<string>;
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
export function declaredRoutesOf(manifest: ModuleManifest | null): NonNullable<ModuleManifest['routes']>;
export function withDeclaredRoutes(manifestText: string | undefined, routes: NonNullable<ModuleManifest['routes']>): string | null;
export function moduleSqlRetryPaths(
  manifest: ModuleManifest | null,
  catalog: InfraModule[],
  files: Map<string, string>,
  chat?: { executable?: string[] | null; unapplied?: string[] | null },
): string[];
