/** Type surface for src/utils/planUnreadable.js (mismo arreglo que planSalvage.d.ts). */

export function planUnreadableNote(reason: string | undefined): string;

export function planUnreadableTelemetry(happened: boolean, recovered: boolean): string;

export function architectUnavailableTelemetry(reason: string | undefined): string;

export const PLAN_ERROR: Readonly<{ UNREADABLE: 'PLAN_UNREADABLE'; UNAVAILABLE: 'ARCHITECT_UNAVAILABLE' }>;
