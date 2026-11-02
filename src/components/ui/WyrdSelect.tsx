import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

/**
 * Menú desplegable propio de Wyrd (2026-10-14, Samuel: "el dropdown no tiene
 * diseño del software"). Reemplaza al <select> nativo, que se abre con el
 * resaltado azul y los bordes del sistema operativo. Mismo lenguaje que el
 * selector de modo del chat: fondo oscuro, borde fino, la opción elegida en
 * el color de marca con su check.
 *
 * El menú va en un portal con posición fija: dentro de Ajustes la columna
 * tiene scroll propio y un menú absoluto quedaría recortado. Capa 190: sobre
 * los modales (50) y bajo las ventanas de confirmación de Wyrd (200).
 * Teclado: flechas para moverse, Enter/Espacio para elegir, Escape para cerrar.
 */
export interface WyrdSelectOption {
  value: string;
  label: string;
}

interface WyrdSelectProps {
  value: string;
  options: WyrdSelectOption[];
  onChange: (value: string) => void;
  /** Texto del botón cuando `value` no está entre las opciones (p. ej. "Añadir rol…"). */
  placeholder?: string;
  disabled?: boolean;
  ariaLabel?: string;
  size?: 'sm' | 'md';
  /** El Select del CRM (forma de <select>) se anuncia como combobox; el de Wyrd sigue siendo un botón. */
  combobox?: boolean;
  className?: string;
}

export function WyrdSelect({ value, options, onChange, placeholder, disabled, ariaLabel, size = 'md', className = '', combobox }: WyrdSelectProps) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [rect, setRect] = useState<{ left: number; top: number; width: number; up: boolean } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLUListElement>(null);
  const selected = options.find((o) => o.value === value);

  const place = useCallback(() => {
    const r = buttonRef.current?.getBoundingClientRect();
    if (!r) return;
    const menuHeight = Math.min(options.length * 36 + 8, 280);
    const up = r.bottom + menuHeight + 8 > window.innerHeight && r.top > menuHeight + 8;
    setRect({ left: r.left, top: up ? r.top - menuHeight - 4 : r.bottom + 4, width: r.width, up });
  }, [options.length]);

  const openMenu = () => {
    if (disabled || options.length === 0) return;
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    place();
    setOpen(true);
  };
  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) buttonRef.current?.focus();
  };
  const choose = (i: number) => {
    const opt = options[i];
    if (!opt) return;
    close();
    if (opt.value !== value) onChange(opt.value);
  };

  useLayoutEffect(() => { if (open) place(); }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!buttonRef.current?.contains(t) && !menuRef.current?.contains(t)) close(false);
    };
    // Un scroll o un cambio de tamaño movería el botón: se cierra en vez de quedar flotando.
    const onMove = (e: Event) => { if (!menuRef.current?.contains(e.target as Node)) close(false); };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('scroll', onMove, true);
    window.addEventListener('resize', onMove);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('scroll', onMove, true);
      window.removeEventListener('resize', onMove);
    };
  }, [open]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); openMenu(); }
      return;
    }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(options.length - 1, i + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(0, i - 1)); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(active); }
    else if (e.key === 'Tab') close(false);
  };

  const pad = size === 'sm' ? 'px-2 py-1 text-xs' : 'px-3 py-2 text-sm';

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled}
        role={combobox ? 'combobox' : undefined}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => (open ? close() : openMenu())}
        onKeyDown={onKeyDown}
        className={`np-select inline-flex items-center justify-between gap-2 rounded-md border bg-background ${pad} text-left transition-colors
          ${open ? 'border-primary' : 'border-border hover:border-muted-foreground/60'}
          ${selected ? 'text-foreground' : 'text-muted-foreground'}
          focus:outline-none focus-visible:ring-1 focus-visible:ring-primary disabled:opacity-50 disabled:cursor-not-allowed ${className}`}
      >
        <span className="truncate">{selected?.label ?? placeholder ?? ''}</span>
        <ChevronDown size={size === 'sm' ? 12 : 14} className={`shrink-0 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && rect && createPortal(
        <ul
          ref={menuRef}
          role="listbox"
          aria-label={ariaLabel}
          onKeyDown={onKeyDown}
          style={{ position: 'fixed', left: rect.left, top: rect.top, minWidth: rect.width, maxHeight: 280 }}
          className="np-menu z-[190] overflow-y-auto rounded-lg border border-border bg-card p-1 shadow-xl shadow-black/40 animate-in fade-in zoom-in-95 duration-100"
        >
          {options.map((o, i) => {
            const isSel = o.value === value;
            return (
              <li
                key={o.value}
                role="option"
                data-value={o.value}
                aria-selected={isSel}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(i)}
                className={`flex cursor-pointer items-center justify-between gap-3 rounded-md ${size === 'sm' ? 'px-2 py-1.5 text-xs' : 'px-3 py-2 text-sm'}
                  ${i === active ? 'bg-accent' : ''} ${isSel ? 'text-primary' : 'text-foreground'}`}
              >
                <span className="truncate">{o.label}</span>
                {isSel && <Check size={13} className="shrink-0" />}
              </li>
            );
          })}
        </ul>,
        document.body
      )}
    </>
  );
}
