import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor, within, cleanup } from '@testing-library/react';

vi.mock('@/services/SupabaseService', () => ({ SupabaseService: { getInstance: () => ({ getAuthHeader: async () => ({ Authorization: 'Bearer t' }) }) } }));
vi.mock('@/i18n/forge/useForgeLang', () => ({ useForgeLang: () => ({ t: (k: string) => k, lang: 'es' }) }));

import { LighthousePanel } from './LighthousePanel';

const issue = (id: string, title: string) => ({ id, cat: 'performance', title, display: null, items: [] });
const row = (status: string, issues: unknown[]) => ({ status, error_code: status === 'failed' ? 'PSI_ERROR' : null, measured_at: '2026-11-29T08:49:48Z', perf_score: 60, issues });

// B9b-2: si la última medición de un tipo falló, lo suyo es viejo: se ve aparte (gris, con fecha) y el botón no lo manda.
describe('LighthousePanel: lista vieja', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('lo de un tipo que falló va aparte y, si no queda nada nuevo, no hay botón', async () => {
    const audit = { url: 'https://juul.mx', mobile: row('done', [issue('a', 'Nuevo A')]), desktop: row('failed', [issue('a', 'Nuevo A'), issue('b', 'Viejo B')]) };
    vi.stubGlobal('fetch', vi.fn(async (u: string) => ({ ok: true, json: async () => (u.endsWith('/photos') ? { originals: 0 } : audit) })));
    render(<LighthousePanel projectId="p1" onFixInChat={() => {}} />);
    const box = await screen.findByTestId('audit-issues');
    const old = within(box).getByTestId('audit-old-desktop');
    expect(old.textContent).toContain('Viejo B');
    expect(old.textContent).not.toContain('Nuevo A');   // lo que también salió en la medición buena no se repite
    expect(screen.getByText('audit.fix')).toBeTruthy();
  });

  it('carga: ícono mientras lee; si la lectura falla, aviso en vez de cargar para siempre', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, json: async () => ({}) })));
    render(<LighthousePanel projectId="p1" />);
    expect(screen.getByText('common.loading')).toBeTruthy();
    expect(await screen.findByText('audit.failed')).toBeTruthy();
    expect(screen.queryByText('common.loading')).toBeNull();
  });

  it('PI1: lo ignorado va gris con su motivo, fuera del botón; «Dejar de ignorar» lo devuelve', async () => {
    const audit = { url: 'https://juul.mx', mobile: row('done', [issue('a', 'Bloquea el render')]), desktop: null, perfIgnored: [{ id: 'a', title: 'Bloquea el render', items: [], reason: 'Parpadearía.', by: 'ai', at: 'x' }] };
    vi.stubGlobal('fetch', vi.fn(async (u: string, o?: { method?: string }) => ({ ok: true, json: async () => (u.endsWith('/photos') ? { originals: 0 } : o?.method === 'DELETE' ? { perfIgnored: [] } : audit) })));
    render(<LighthousePanel projectId="p1" onFixInChat={() => {}} />);
    const box = await screen.findByTestId('audit-ignored');
    expect(box.textContent).toContain('Parpadearía.');
    expect(screen.queryByText('audit.fix')).toBeNull();
    screen.getByText('audit.unignore').click();
    await waitFor(() => expect(screen.queryByTestId('audit-ignored')).toBeNull());
    expect(screen.getByText(/audit.fix$/)).toBeTruthy();
  });

  it('con los dos tipos fallidos todo es viejo y no hay botón', async () => {
    const audit = { url: 'https://juul.mx', mobile: row('failed', [issue('a', 'Viejo A')]), desktop: null };
    vi.stubGlobal('fetch', vi.fn(async (u: string) => ({ ok: true, json: async () => (u.endsWith('/photos') ? { originals: 0 } : audit) })));
    render(<LighthousePanel projectId="p1" onFixInChat={() => {}} />);
    await waitFor(() => expect(screen.getByTestId('audit-old-mobile').textContent).toContain('Viejo A'));
    expect(screen.queryByText('audit.fix')).toBeNull();
  });

  it('B9d: con 3D en el editor sale «Aligerar el 3D» y manda la receta; sin 3D o en el hub, no', async () => {
    const audit = { url: 'https://juul.mx', mobile: null, desktop: null };
    vi.stubGlobal('fetch', vi.fn(async (u: string) => ({ ok: true, json: async () => (u.endsWith('/photos') ? { originals: 0 } : audit) })));
    const sent: string[] = [];
    render(<LighthousePanel projectId="p1" onFixInChat={(m) => sent.push(m)} has3d />);
    (await screen.findByText('audit.scene3dFix')).click();
    expect(sent).toEqual(['audit.scene3dMessage']);
    cleanup();
    render(<LighthousePanel projectId="p1" onFixInChat={() => {}} has3d={false} />);
    render(<LighthousePanel projectId="p1" has3d />);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(screen.queryByTestId('audit-3d')).toBeNull();
  });
});
