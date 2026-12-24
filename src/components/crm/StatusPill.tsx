import type { ReactNode } from 'react';

// CP2: la etiqueta de estado del panel del cliente (verde bien, naranja pendiente, rojo problema, gris neutro). La misma en todas las pantallas.
export type Tone = 'ok' | 'warn' | 'bad' | 'idle';
const BG: Record<Tone, string> = {
  ok: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  warn: 'bg-amber-500/15 text-amber-800 dark:text-amber-400',
  bad: 'bg-red-500/10 text-red-700 dark:text-red-400',
  idle: 'bg-muted text-muted-foreground',
};
const DOT: Record<Tone, string> = { ok: 'bg-emerald-600', warn: 'bg-amber-600', bad: 'bg-red-600', idle: 'bg-muted-foreground' };

export const StatusPill = ({ tone, children }: { tone: Tone; children: ReactNode }) => (
  <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[13px] font-semibold ${BG[tone]}`}>
    <span className={`h-2 w-2 shrink-0 rounded-full ${DOT[tone]}`} />{children}
  </span>
);
