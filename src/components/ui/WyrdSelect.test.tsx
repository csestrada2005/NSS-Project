import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { WyrdSelect } from './WyrdSelect';

// Menú propio de Wyrd (2026-10-14): nada del <select> nativo.
const OPTIONS = [{ value: 'admin', label: 'admin' }, { value: 'patient', label: 'patient' }];

describe('WyrdSelect', () => {
  it('se abre con clic, marca la opción elegida y cambia al elegir otra', async () => {
    const onChange = vi.fn();
    render(<WyrdSelect value="admin" options={OPTIONS} onChange={onChange} ariaLabel="Rol" />);
    expect(document.querySelector('select')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Rol' }));
    expect(screen.getByRole('option', { name: 'admin' })).toHaveAttribute('aria-selected', 'true');
    await userEvent.click(screen.getByRole('option', { name: 'patient' }));
    expect(onChange).toHaveBeenCalledWith('patient');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('teclado: flecha abajo abre y mueve, Enter elige, Escape cierra sin cambiar', async () => {
    const onChange = vi.fn();
    render(<WyrdSelect value="admin" options={OPTIONS} onChange={onChange} ariaLabel="Rol" />);
    screen.getByRole('button', { name: 'Rol' }).focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{Enter}');
    expect(onChange).toHaveBeenCalledWith('patient');
  });

  it('sin valor muestra el texto de ayuda', () => {
    render(<WyrdSelect value="" options={OPTIONS} onChange={() => {}} placeholder="Añadir rol…" />);
    expect(screen.getByRole('button')).toHaveTextContent('Añadir rol…');
  });
});
