/** Type surface for src/utils/roleSpec.js (plain JS so node tests import it). 2026-10-21. */
export const LEVELS: readonly string[];
export const ACTIONS: readonly string[];
export const BASE_ROLES: readonly string[];
export type RoleAction =
  | { tipo: 'crear'; columnas: string[] | '*' }
  | { tipo: 'editar_campos'; columnas: string[] | '*' }
  | { tipo: 'cambiar_estado'; columna: string; valores: string[] }
  | { tipo: 'borrar' };
export interface RoleSpec {
  rol: string;
  nombre: string;
  areas?: string[];
  tablas: Record<string, string[]>;
  acciones?: Record<string, RoleAction[]>;
}
export function ownerChain(
  table: string,
  schemas: Map<string, any> | null | undefined,
): { kind: 'direct'; column: string } | { kind: 'chain'; column: string; table: string; ownerColumn: string } | null;
export function validateRoleSpec(
  spec: unknown,
  opts?: { schemas?: Map<string, any> | null },
): { ok: boolean; errors: { code: string; detail?: string }[]; ask: { table: string; level: string }[] };
export function pkOf(table: string, schemas: Map<string, any> | null | undefined): { column: string; type: string } | null;
export function resolveSpec(spec: RoleSpec, schemas: Map<string, any> | null | undefined): RoleSpec;
export function actionsFor(spec: RoleSpec, schemas: Map<string, any>): { name: string; table: string; tipo: string; sql: string }[];
export function policyName(rol: string, table: string, level: string, part?: string): string;
export function policiesFor(spec: RoleSpec, schemas: Map<string, any>): { name: string; table: string; level: string; sql: string }[];
export function roleRowSql(spec: RoleSpec): string;
export function isNewRoleRequest(text: string): boolean;
export function splitSqlStatements(sql: string): string[];
export function stripRoleTableWrites(sql: string): { sql: string; removed: string[] };
export function knownRoles(sqlTexts: Iterable<string>): Set<string>;
export function deriveClientSpec(
  files: Iterable<[string, string]>,
  schemas: Map<string, any>,
): { spec: RoleSpec; ask: string[]; writes: string[] } | null;
export function isWyrdRolesMigration(path: string): boolean;
export function clientRoleMigration(
  files: Iterable<[string, string]>,
  schemas: Map<string, any>,
  now?: number,
): { path: string; sql: string; policies: string[] } | null;
