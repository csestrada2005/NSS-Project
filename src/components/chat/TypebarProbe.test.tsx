import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { Typebar } from './Typebar';

const base = { onChange: vi.fn(), onSend: vi.fn(), isBusy: false, mode: 'auto' as const, onModeChange: vi.fn(), inputRef: createRef<HTMLTextAreaElement>() };

describe('Typebar — botón Probar', () => {
  it('sin texto está deshabilitado y explica por qué; con texto, prueba', async () => {
    const onProbe = vi.fn();
    const { rerender } = render(<Typebar {...base} value="" onProbe={onProbe} />);
    const btn = screen.getByRole('button', { name: /probar|test/i });
    expect(btn).toBeDisabled();
    expect(btn.getAttribute('title')).toMatch(/Escribe qué quieres probar|Write what you want to test/);
    rerender(<Typebar {...base} value="el carrito" onProbe={onProbe} />);
    await userEvent.click(screen.getByRole('button', { name: /probar|test/i }));
    expect(onProbe).toHaveBeenCalledTimes(1);
  });
  it('sin onProbe no hay botón', () => {
    render(<Typebar {...base} value="x" />);
    expect(screen.queryByRole('button', { name: /^(probar|test)$/i })).toBeNull();
  });
});
