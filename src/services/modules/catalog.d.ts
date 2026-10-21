/** Type surface for src/services/modules/catalog.js (módulos de infraestructura, 2026-10-20). */
export interface ModuleFile { path: string; content: string }
export interface ModuleSql { since: string; path: string; content: string }
export interface InfraModule {
  id: string;
  kind: string;
  version: string;
  files: ModuleFile[];
  sql: ModuleSql[];
  contract: { what: string; where: string; use: string; whenNot: string };
}
export const MODULE_MANIFEST_PATH: string;
export const MODULES: InfraModule[];
export const MODULES_WITH_SUPABASE: readonly string[];
export function roleMigration(role: string, stamp: string): { path: string; content: string } | null;
export function isModulePath(path: string, catalog?: InfraModule[], manifestPath?: string): boolean;
export function isUncatalogedWyrdSql(path: string, catalog?: InfraModule[]): boolean;
