import { Eye, Pencil, Database, Sparkles, ShieldCheck, Save } from 'lucide-react';

// E4: un ícono por tipo de paso (leer, cambiar, base, IA, revisar, guardar). Sin tipo conocido no se pinta nada.
const ICONS = { read: Eye, change: Pencil, db: Database, ai: Sparkles, check: ShieldCheck, save: Save } as const;

export function StepIcon({ kind }: { kind?: string }) {
  const Icon = kind && kind in ICONS ? ICONS[kind as keyof typeof ICONS] : null;
  return Icon ? <Icon size={13} aria-hidden data-step-kind={kind} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 6 }} /> : null;
}
