import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { useState } from 'react';
import { DatePicker } from './DatePicker';
import { pickDate } from '@/test/pickDate';

const Harness = ({ onChange = () => {}, start = '2026-11-03', clearable = false }: { onChange?: (v: string) => void; start?: string; clearable?: boolean }) => {
  const [v, setV] = useState(start);
  return <DatePicker aria-label="Fecha" lang="es" clearable={clearable} value={v} onChange={(e) => { setV(e.target.value); onChange(e.target.value); }} />;
};

describe('DatePicker', () => {
  it('muestra la fecha, abre el calendario en ese mes y elige un día', () => {
    const on = vi.fn();
    render(<Harness onChange={on} />);
    const trigger = screen.getByLabelText('Fecha');
    expect(trigger.textContent).toMatch(/3 nov/i);
    fireEvent.click(trigger);
    expect(document.querySelector('[role="dialog"]')?.getAttribute('data-month')).toBe('2026-11');
    expect(document.querySelector('[data-date="2026-11-03"]')?.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(document.querySelector('[data-date="2026-11-20"]') as Element);
    expect(on).toHaveBeenCalledWith('2026-11-20');
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('cambia de mes y de año con las flechas', () => {
    const on = vi.fn();
    render(<Harness onChange={on} />);
    pickDate(screen.getByLabelText('Fecha'), '2027-01-15');
    expect(on).toHaveBeenCalledWith('2027-01-15');
  });

  it('Escape cierra sin cambiar; sin fecha muestra «Elegir fecha»; «Borrar» sólo si es clearable', () => {
    const on = vi.fn();
    render(<Harness onChange={on} start="" clearable />);
    const trigger = screen.getByLabelText('Fecha');
    expect(trigger.textContent).toMatch(/Elegir fecha/);
    fireEvent.click(trigger);
    expect(screen.queryByText('Borrar')).toBeNull();                // sin fecha no hay qué borrar
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(on).not.toHaveBeenCalled();
  });

  it('«Borrar» deja la fecha vacía', () => {
    const on = vi.fn();
    render(<Harness onChange={on} clearable />);
    fireEvent.click(screen.getByLabelText('Fecha'));
    fireEvent.click(screen.getByText('Borrar'));
    expect(on).toHaveBeenCalledWith('');
  });
});
