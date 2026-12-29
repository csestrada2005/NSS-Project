import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LanguageProvider } from '@/contexts/LanguageContext';
import { Topbar } from './Topbar';

const at = (onRefresh?: () => void, path = '/analyst') =>
  render(
    <LanguageProvider>
      <MemoryRouter initialEntries={[path]}>
        <Topbar onToggleSidebar={() => {}} onRefresh={onRefresh} />
      </MemoryRouter>
    </LanguageProvider>,
  );

describe('Topbar: botón Actualizar y títulos coherentes', () => {
  it('llama a onRefresh sin recargar la página', () => {
    const onRefresh = vi.fn();
    at(onRefresh);
    fireEvent.click(screen.getByLabelText('Actualizar'));
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });
  it('sin onRefresh no hay botón', () => {
    at();
    expect(screen.queryByLabelText('Actualizar')).toBeNull();
  });
  it('usa los mismos nombres que el menú lateral en /portal y /tasks', () => {
    const { unmount } = at(undefined, '/portal');
    expect(screen.getByText('Mi proyecto')).toBeTruthy();
    unmount();
    at(undefined, '/tasks');
    expect(screen.getByText('Pendientes')).toBeTruthy();
  });
});
