/** Type surface for src/utils/clientPanel.js (panel de cliente automático, 2026-10-25). */
import type { AdminPanelPlan } from './adminPanel.js';
export const CLIENT_FORMS_PATH: string;
export interface ClientPanelPlan extends AdminPanelPlan {
  live?: unknown[];
}
export function planClientPanels(
  files: Map<string, string>,
  original: Map<string, string>,
  opts?: { init?: boolean; deleted?: Iterable<string>; now?: number },
): ClientPanelPlan | null;
export function clientConfig(form: unknown, schemas: Map<string, any>, lang?: 'es' | 'en'): any;
export function clientFormsSource(configs: any[]): string;
export function clientPageSource(config: any): string;
export function cancelFunctionSql(cfg: any, chain: any): string;
export function clientActionsMigration(files: Iterable<[string, string]>, live: any[], now?: number): { path: string; tables: string[]; sql: string } | null;
