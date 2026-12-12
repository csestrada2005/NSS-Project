export type MailEvent = 'order_paid' | 'form_ack' | 'booking_confirmed';
export interface SiteMailTemplate { event: MailEvent; subject: string; body: string; band: string; bg: string; logo: string; enabled: boolean }
export const MAIL_EVENTS: MailEvent[];
export const MAIL_VARS: string[];
export const MAIL_LIMITS: { subject: number; body: number; logo: number };
export const DEFAULT_BAND: string;
export const DEFAULT_BG: string;
export const MAIL_DEFAULTS: Record<MailEvent, { subject: string; body: string }>;
export const SAMPLE_VALUES: Record<string, string>;
export function sampleFor(event: MailEvent): Record<string, string>;
export const NO_BAND: string;
export function mailFooter(negocio: string, event?: MailEvent): string;
export function unknownVars(text: string): string[];
export function validateMailTemplate(input: unknown): { error: string; detail?: string; template?: undefined } | { template: SiteMailTemplate; error?: undefined };
export function renderSiteMail(t: { event?: MailEvent; subject: string; body: string; band?: string; bg?: string; logo?: string }, values?: Record<string, string>, link?: { label: string; url: string } | null, look?: SiteLook): { subject: string; html: string; text: string };
export interface SiteLook { logo?: string; fonts?: { heading?: string; body?: string; href?: string | null } }
