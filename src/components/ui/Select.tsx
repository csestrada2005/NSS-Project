import { Children, Fragment, isValidElement, type ReactNode } from 'react';
import { WyrdSelect, type WyrdSelectOption } from './WyrdSelect';

/**
 * Lista desplegable con el estilo del sitio, con la forma de un select nativo (hijos `<option>`, `value`, `onChange(e)` con
 * `e.target.value`) para cambiar los usos viejos con una letra. El select nativo se abre con el menú del sistema operativo, que no
 * se puede pintar; éste usa el menú propio (WyrdSelect) con borde grueso y sombra dura en claro y oscuro.
 */
function readOptions(children: ReactNode, out: WyrdSelectOption[] = []): WyrdSelectOption[] {
  Children.forEach(children, (c) => {
    if (!isValidElement(c)) return;
    const p = c.props as { value?: string | number; children?: ReactNode };
    if (c.type === Fragment) readOptions(p.children, out);
    else if (c.type === 'option') out.push({ value: String(p.value ?? Children.toArray(p.children).join('')), label: Children.toArray(p.children).join('') });
  });
  return out;
}

interface SelectProps {
  value: string;
  onChange: (e: { target: { value: string } }) => void;
  children: ReactNode;
  disabled?: boolean;
  className?: string;
  'aria-label'?: string;
  placeholder?: string;
}

export function Select({ value, onChange, children, disabled, className = '', 'aria-label': ariaLabel, placeholder }: SelectProps) {
  return (
    <WyrdSelect
      value={value}
      options={readOptions(children)}
      onChange={(v) => onChange({ target: { value: v } })}
      disabled={disabled}
      ariaLabel={ariaLabel}
      placeholder={placeholder}
      size={/\btext-xs\b/.test(className) ? 'sm' : 'md'}
      className={className}
      combobox
    />
  );
}
