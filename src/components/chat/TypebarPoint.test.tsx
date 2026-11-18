import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { createRef } from 'react';
import { Typebar } from './Typebar';

const base = { onChange: vi.fn(), onSend: vi.fn(), isBusy: false, mode: 'auto' as const, onModeChange: vi.fn(), inputRef: createRef<HTMLTextAreaElement>(), value: 'x' };

describe('Typebar — Señalar solo ícono, sin «Probar»', () => {
  it('el botón Señalar no lleva texto, y no hay botón Probar', () => {
    const onToggle = vi.fn();
    render(<Typebar {...base} pointer={{ active: false, targets: [], onToggle, onRemove: vi.fn() }} />);
    const b = screen.getByTestId('point-toggle');
    expect(b.textContent).toBe('');
    fireEvent.click(b);
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: /^(probar|test)$/i })).toBeNull();
  });
});
