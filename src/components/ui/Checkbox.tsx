import type { ReactNode } from 'react';
import { Check } from 'lucide-react';

/**
 * Casilla con el estilo Nebu (papel y tinta): cuadro con borde de tinta y sombra dura; marcada se rellena de tinta (negro en claro,
 * rojo en oscuro) con la palomita en el color de papel. Sigue siendo un <input type="checkbox"> de verdad (oculto a la vista, no al
 * teclado ni a los lectores de pantalla), así que `onChange({ target: { checked } })`, el foco y las etiquetas funcionan como siempre.
 * Los colores salen de las variables de neoPaper.css (`--np-ink`, `--np-on-ink`), con respaldo fuera de esas zonas.
 */
interface CheckboxProps {
  checked: boolean;
  onChange: (e: { target: { checked: boolean } }) => void;
  disabled?: boolean;
  'aria-label'?: string;
  /** Texto a la derecha de la casilla (clic en el texto también marca). */
  children?: ReactNode;
  className?: string;
}

export function Checkbox({ checked, onChange, disabled, 'aria-label': ariaLabel, children, className = '' }: CheckboxProps) {
  return (
    <label className={`inline-flex items-center gap-2 select-none ${disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'} ${className}`}>
      <input
        type="checkbox"
        className="peer sr-only"
        checked={checked}
        disabled={disabled}
        aria-label={ariaLabel}
        onChange={(e) => onChange({ target: { checked: e.target.checked } })}
      />
      <span
        aria-hidden="true"
        className="nebu-checkbox flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[4px] border-2 border-[var(--np-ink,currentColor)] bg-background text-transparent shadow-[2px_2px_0_var(--np-ink,currentColor)] transition-[background-color,box-shadow,transform] peer-checked:bg-[var(--np-ink,currentColor)] peer-checked:text-[var(--np-on-ink,#fff)] peer-checked:shadow-none peer-checked:translate-x-[1px] peer-checked:translate-y-[1px] peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--np-red,currentColor)] peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-background"
      >
        <Check size={13} strokeWidth={3.5} />
      </span>
      {children !== undefined && <span className="text-sm">{children}</span>}
    </label>
  );
}
