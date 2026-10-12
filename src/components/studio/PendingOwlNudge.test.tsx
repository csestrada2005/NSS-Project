import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { PendingOwlNudge } from './PendingOwlNudge';
import { setForgeLang } from '@/i18n/forge/lang';

// "Tienes algo pendiente" (2026-10-13): el búho avisa de una migración sin aplicar.

describe('Aviso del búho', () => {
  it('dice qué falta, abre el chat y se puede cerrar', () => {
    setForgeLang('es');
    const onOpen = vi.fn();
    const onDismiss = vi.fn();
    render(<PendingOwlNudge onOpen={onOpen} onDismiss={onDismiss} />);
    expect(screen.getByText('Tienes algo pendiente')).toBeTruthy();
    fireEvent.click(screen.getByText('Abrir el chat'));
    expect(onOpen).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByLabelText('Cerrar'));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
