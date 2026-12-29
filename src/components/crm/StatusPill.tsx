import type { ReactNode } from 'react';

// Etiqueta de estado compartida (verde #4CC38A estilo nebustudio.com en oscuro, esmeralda profundo en claro).
export type Tone = 'ok' | 'warn' | 'bad' | 'idle';
const BG: Record<Tone, string> = {
  ok: 'bg-[#4CC38A]/12 text-emerald-700 dark:text-[#4CC38A] border border-[#4CC38A]/25',
  warn: 'bg-amber-500/12 text-amber-800 dark:text-amber-400 border border-amber-500/25',
  bad: 'bg-red-500/12 text-red-700 dark:text-red-400 border border-red-500/25',
  idle: 'bg-muted text-muted-foreground border border-border',
};
const DOT: Record<Tone, string> = {
  ok: 'bg-emerald-600 dark:bg-[#4CC38A]',
  warn: 'bg-amber-500',
  bad: 'bg-[#D62828]',
  idle: 'bg-muted-foreground',
};

export const StatusPill = ({ tone, pulse = false, children }: { tone: Tone; pulse?: boolean; children: ReactNode }) => (
  <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[13px] font-semibold ${BG[tone]}`}>
    <span className="relative flex h-2 w-2 shrink-0">
      {pulse && <span className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 ${DOT[tone]}`} />}
      <span className={`relative inline-flex h-2 w-2 rounded-full ${DOT[tone]}`} />
    </span>
    {children}
  </span>
);
