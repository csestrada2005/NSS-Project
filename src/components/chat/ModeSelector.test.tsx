import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { setForgeLang } from '@/i18n/forge/lang';
import { ModeSelector } from './ModeSelector';

// N2/9 (2026-10-31): el selector de modo avisa cuando abre y cierra su menú (el búho se esconde mientras está abierto).
describe('ModeSelector · aviso de menú abierto', () => {
  it('avisa true al abrir y false al elegir una opción; y false al desmontarse abierto', () => {
    setForgeLang('es');
    const onOpenChange = vi.fn();
    const { unmount } = render(<ModeSelector mode="auto" onChange={() => {}} onOpenChange={onOpenChange} />);
    expect(onOpenChange).toHaveBeenLastCalledWith(false);

    fireEvent.click(screen.getByRole('button', { expanded: false }));
    expect(onOpenChange).toHaveBeenLastCalledWith(true);

    fireEvent.click(screen.getAllByRole('menuitemradio')[1]);
    expect(onOpenChange).toHaveBeenLastCalledWith(false);

    fireEvent.click(screen.getByRole('button', { expanded: false }));
    expect(onOpenChange).toHaveBeenLastCalledWith(true);
    unmount();
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
  });
});
