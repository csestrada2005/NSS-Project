import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';

/**
 * Calendario propio con el estilo Nebu (papel y tinta), en lugar del <input type="date"> nativo, cuyo menú lo dibuja el navegador y no
 * se puede pintar. Misma forma que el campo nativo para cambiarlo con poco: `value` 'AAAA-MM-DD' ('' = sin fecha) y
 * `onChange({ target: { value } })`. El menú va en un portal con posición fija (igual que WyrdSelect) y toma los colores de `.np-menu`.
 * Semana desde el lunes. Escape cierra.
 */
type Lang = 'en' | 'es';

interface DatePickerProps {
  value: string;
  onChange: (e: { target: { value: string } }) => void;
  id?: string;
  'aria-label'?: string;
  className?: string;
  disabled?: boolean;
  lang?: Lang;
  /** Deja borrar la fecha (el botón «Borrar» pone ''). */
  clearable?: boolean;
}

const pad = (n: number) => String(n).padStart(2, '0');
export const isoDate = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
const parse = (v: string): { y: number; m: number; d: number } | null => {
  const r = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  return r ? { y: Number(r[1]), m: Number(r[2]) - 1, d: Number(r[3]) } : null;
};
const T = { today: { en: 'Today', es: 'Hoy' }, clear: { en: 'Clear', es: 'Borrar' }, pick: { en: 'Pick a date', es: 'Elegir fecha' },
  prev: { en: 'Previous month', es: 'Mes anterior' }, next: { en: 'Next month', es: 'Mes siguiente' } };
const WEEK: Record<Lang, string[]> = { es: ['L', 'M', 'M', 'J', 'V', 'S', 'D'], en: ['M', 'T', 'W', 'T', 'F', 'S', 'S'] };

export function DatePicker({ value, onChange, id, 'aria-label': ariaLabel, className = '', disabled, lang = 'es', clearable = false }: DatePickerProps) {
  const locale = lang === 'es' ? 'es-MX' : 'en-US';
  const sel = parse(value);
  const now = new Date();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState({ y: sel?.y ?? now.getFullYear(), m: sel?.m ?? now.getMonth() });
  const [rect, setRect] = useState<{ left: number; top: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const place = useCallback(() => {
    const r = buttonRef.current?.getBoundingClientRect();
    if (!r) return;
    const w = 280; const h = 330;
    const up = r.bottom + h + 8 > window.innerHeight && r.top > h + 8;
    setRect({ left: Math.max(8, Math.min(r.left, window.innerWidth - w - 8)), top: up ? r.top - h - 4 : r.bottom + 4 });
  }, []);

  const close = (refocus = true) => { setOpen(false); if (refocus) buttonRef.current?.focus(); };
  const openMenu = () => {
    if (disabled) return;
    setView({ y: sel?.y ?? now.getFullYear(), m: sel?.m ?? now.getMonth() });
    place();
    setOpen(true);
  };
  const pickDate = (v: string) => { close(); if (v !== value) onChange({ target: { value: v } }); };

  useLayoutEffect(() => { if (open) place(); }, [open, place]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!buttonRef.current?.contains(t) && !menuRef.current?.contains(t)) close(false);
    };
    const onMove = (e: Event) => { if (!menuRef.current?.contains(e.target as Node)) close(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', onMove, true);
    window.addEventListener('resize', onMove);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', onMove, true);
      window.removeEventListener('resize', onMove);
    };
  }, [open]);

  const shift = (n: number) => setView((v) => { const d = new Date(v.y, v.m + n, 1); return { y: d.getFullYear(), m: d.getMonth() }; });
  const lead = (new Date(view.y, view.m, 1).getDay() + 6) % 7;
  const total = new Date(view.y, view.m + 1, 0).getDate();
  const cells = Array.from({ length: 42 }, (_, i) => i - lead + 1);
  const todayIso = isoDate(now.getFullYear(), now.getMonth(), now.getDate());
  const label = sel ? new Date(`${value}T12:00:00`).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' }) : T.pick[lang];
  const monthName = new Date(view.y, view.m, 1).toLocaleDateString(locale, { month: 'long', year: 'numeric' });

  return (
    <>
      <button
        ref={buttonRef} id={id} type="button" disabled={disabled} aria-haspopup="dialog" aria-expanded={open} aria-label={ariaLabel}
        onClick={() => (open ? close() : openMenu())}
        className={`np-select inline-flex items-center justify-between gap-2 rounded-md border bg-background px-3 py-1.5 text-left text-sm transition-colors
          ${open ? 'border-primary' : 'border-border hover:border-muted-foreground/60'} ${sel ? 'text-foreground' : 'text-muted-foreground'}
          focus:outline-none focus-visible:ring-1 focus-visible:ring-primary disabled:opacity-50 disabled:cursor-not-allowed ${className}`}
      >
        <span className="truncate">{label}</span>
        <CalendarDays size={14} className="shrink-0 text-muted-foreground" />
      </button>
      {open && rect && createPortal(
        <div
          ref={menuRef} role="dialog" aria-label={ariaLabel ?? T.pick[lang]} data-month={`${view.y}-${pad(view.m + 1)}`}
          style={{ position: 'fixed', left: rect.left, top: rect.top, width: 280 }}
          className="np-menu z-[190] rounded-lg border border-border bg-card p-3 shadow-xl shadow-black/40 animate-in fade-in zoom-in-95 duration-100"
        >
          <div className="mb-2 flex items-center justify-between">
            <button type="button" aria-label={T.prev[lang]} onClick={() => shift(-1)} className="np-select rounded-md border border-border p-1 hover:bg-accent"><ChevronLeft size={14} /></button>
            <p className="text-sm font-semibold capitalize text-foreground">{monthName}</p>
            <button type="button" aria-label={T.next[lang]} onClick={() => shift(1)} className="np-select rounded-md border border-border p-1 hover:bg-accent"><ChevronRight size={14} /></button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-[11px] text-muted-foreground">
            {WEEK[lang].map((w, i) => <span key={i}>{w}</span>)}
          </div>
          <div className="mt-1 grid grid-cols-7 gap-1">
            {cells.map((n, i) => {
              if (n < 1 || n > total) return <span key={i} />;
              const iso = isoDate(view.y, view.m, n);
              const isSel = iso === value;
              return (
                <button
                  key={i} type="button" data-date={iso} aria-label={iso} aria-pressed={isSel} onClick={() => pickDate(iso)}
                  className={`h-8 rounded-md border text-sm ${isSel ? 'border-foreground bg-foreground text-background font-semibold' : iso === todayIso ? 'border-primary text-primary' : 'border-transparent text-foreground hover:bg-accent'}`}
                >{n}</button>
              );
            })}
          </div>
          <div className="mt-2 flex justify-between">
            <button type="button" onClick={() => pickDate(todayIso)} className="np-select rounded-md border border-border px-2.5 py-1 text-xs hover:bg-accent">{T.today[lang]}</button>
            {clearable && value && <button type="button" onClick={() => pickDate('')} className="np-select rounded-md border border-border px-2.5 py-1 text-xs hover:bg-accent">{T.clear[lang]}</button>}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
