import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { useState } from 'react';
import { Checkbox } from './Checkbox';

const Harness = ({ onChange = () => {}, disabled = false }: { onChange?: (v: boolean) => void; disabled?: boolean }) => {
  const [v, setV] = useState(false);
  return <Checkbox checked={v} disabled={disabled} onChange={(e) => { setV(e.target.checked); onChange(e.target.checked); }}>Incluido</Checkbox>;
};

describe('Checkbox', () => {
  it('se marca con clic en la casilla o en el texto, y avisa el nuevo valor', () => {
    const on = vi.fn();
    render(<Harness onChange={on} />);
    const box = screen.getByRole('checkbox') as HTMLInputElement;
    expect(box.checked).toBe(false);
    fireEvent.click(screen.getByText('Incluido'));
    expect(on).toHaveBeenLastCalledWith(true);
    expect(box.checked).toBe(true);
    fireEvent.click(box);
    expect(on).toHaveBeenLastCalledWith(false);
  });

  it('desactivada no cambia', () => {
    const on = vi.fn();
    render(<Harness onChange={on} disabled />);
    fireEvent.click(screen.getByText('Incluido'));
    expect(on).not.toHaveBeenCalled();
  });
});
