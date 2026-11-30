import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StaticCodePanel } from './StaticCodePanel';

vi.mock('@/services/StaticExportService', () => ({
  downloadStaticSite: vi.fn(),
  exportFiles: vi.fn(async () => ({
    files: [{ path: 'index.html', size_bytes: 2048 }, { path: 'assets/foto.webp', size_bytes: 3 * 1048576 }, { path: 'CONEXIONES.md', size_bytes: 500 }],
    connections: '# Conexiones de este sitio\n\nEscrito por Wyrd.\n\n## Base de datos\n\n### `productos`\n- Modo: catálogo\n\n## Cobro con tarjeta\n`wyrdPay` aparece en: `index.html`\n',
    hasNotes: false,
  })),
}));

// WN7: el panel «Código» agrupa los archivos por carpeta y muestra CONEXIONES.md con formato (sin el título #).
describe('StaticCodePanel', () => {
  it('lista por carpeta (raíz primero), pesos legibles y conexiones con formato; la X vuelve al sitio', async () => {
    const onClose = vi.fn();
    render(<StaticCodePanel projectId="p1" name="Juul" onClose={onClose} />);
    const files = await screen.findByTestId('static-code-files');
    const groups = within(files).getAllByText(/^(assets\/|Raíz|Root)$/);
    expect(groups.map((g) => g.textContent)).toEqual([expect.stringMatching(/Raíz|Root/), 'assets/']);
    expect(within(files).getByText('foto.webp')).toBeInTheDocument();
    expect(within(files).getByText('3.0 MB')).toBeInTheDocument();
    const conn = screen.getByTestId('static-code-connections');
    expect(conn).not.toHaveTextContent('Conexiones de este sitio');
    expect(within(conn).getByText('productos').tagName).toBe('CODE');
    expect(within(conn).getByText('Cobro con tarjeta')).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button').find((b) => b.getAttribute('aria-label'))!);
    expect(onClose).toHaveBeenCalled();
  });
});
