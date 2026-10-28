/** Type surface for src/utils/sectionForms.js (6D-4b-2, 2026-10-28). */
export const SECTION_FORMS: Record<string, string>;
export const SECTION_FORM_IDS: string[];
export const FREE_FORM: string;
export const MAX_RUN: number;
export function isSectionPath(path: unknown): boolean;
export function declaredSectionForm(value: unknown): string | undefined;
export function sectionFormsNote(prefs: string[] | undefined): string[];
export function sectionFormLine(form: string | undefined): string;
export function rhythmRuns(steps: { order: number; file_path: string; form?: string; action?: string }[]): { form: string; paths: string[] }[];
export function rhythmRepairNote(runs: { form: string; paths: string[] }[]): string;
export function parseFormMarker(src: string | undefined): { form: string; text: string; valid?: boolean } | null;
export function pageSectionOrder(pageSrc: string, files: Map<string, string>): { name: string; path: string }[];
export function builtRhythm(files: Map<string, string>): { page: string; form: string; paths: string[] }[];
export function sectionFormRows(files: Map<string, string>, planned?: Record<string, string>): { path: string; planned: string | null; built: string | null; free: string }[];
export function withSectionFormsTable(designMd: string, rows: { path: string; planned: string | null; built: string | null; free: string }[]): string;
