/** Type surface for src/utils/formRegistry.js (2026-10-22). */
export interface FormEntry { id: string; tipo: 'lead' | 'reserva'; tabla?: string; funcion?: string; escribe?: string[]; campoCorreo: string | null; campoNombre: string | null }
export function collectForms(files: Iterable<[string, string]>): FormEntry[];
export function siteJsonWithForms(files: Map<string, string>): string | null;
