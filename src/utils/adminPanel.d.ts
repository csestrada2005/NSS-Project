/** Type surface for src/utils/adminPanel.js (panel de admin automático, 2026-10-23). */
export const ADMIN_FORMS_PATH: string;
export interface AdminPanelPlan {
  writes: Map<string, string>;
  removed: string[];
  ask: { id: string; page: string; title: string }[];
  added: { title: string; page: string }[];
  reverted: { page: string; table: string }[];
  customized: string[];
  install: boolean;
  policy?: string[];
  live?: unknown[];
  /** Páginas del cliente que escribió la IA y que Wyrd sustituyó por la suya (panel de cliente). */
  taken?: { page: string; table: string; replaced: string[] }[];
}
export function planAdminPanels(
  files: Map<string, string>,
  original: Map<string, string>,
  opts?: { init?: boolean; deleted?: Iterable<string>; now?: number },
): AdminPanelPlan | null;
export function panelConfig(form: unknown, schemas: Map<string, any>, lang?: 'es' | 'en'): any;
export function formsModuleSource(configs: any[]): string;
export function adminPageSource(config: any): string;
export function adminPolicyMigration(files: Iterable<[string, string]>, tables: Iterable<string>, now?: number): { path: string; tables: string[]; sql: string } | null;
