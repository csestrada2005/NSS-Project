export interface AccountEmailDesign {
  v: 1;
  title: string;
  message: string;
  button: string;
  note: string;
  footer: string;
  band: string;
  accent: string;
  logo: string;
}
export const NEBU_THEME: Readonly<{ band: string; accent: string; footer: string; logo: string }>;
export const DESIGN_DEFAULTS: Readonly<Record<'confirmation' | 'recovery', { message: string; button: string }>>;
export function defaultDesign(kind: 'confirmation' | 'recovery', siteName: string, logoBase?: string): AccountEmailDesign;
export function normalizeDesign(input: unknown): { design: AccountEmailDesign; error?: undefined } | { error: string; design?: undefined };
export function renderDesign(design: AccountEmailDesign): string;
export function parseDesign(html: string): AccountEmailDesign | null;
export function previewHtml(html: string): string;
