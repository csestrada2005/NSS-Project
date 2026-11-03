import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const svc = vi.hoisted(() => ({ getPlanSummaries: vi.fn(), getPlan: vi.fn() }));
const nav = vi.hoisted(() => vi.fn());
vi.mock('@/services/data/supabaseData', () => svc);
vi.mock('react-router-dom', () => ({ useNavigate: () => nav }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ lang: 'es' }) }));
vi.mock('@/components/brand/NebuLoader', () => ({ default: () => null }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import PlansPage from './PlansPage';

const row = (o: object = {}) => ({
  group_id: 'g1', name: 'Oribela', month: 2,
  items: [
    { component: 'web', included: true, state: 'publicado' }, { component: 'sistema', included: true, state: 'en_forge' },
    { component: 'anuncios', included: false, state: 'pendiente' }, { component: 'mejoras', included: true, state: 'pendiente' }, { component: 'capacitacion', included: true, state: 'listo' },
  ], ...o,
});

beforeEach(() => {
  vi.clearAllMocks();
  (globalThis as { __clearDataCache?: () => void }).__clearDataCache?.();
  svc.getPlanSummaries.mockResolvedValue([row(), row({ group_id: 'g2', name: 'Panadería', month: 1 })]);
  svc.getPlan.mockResolvedValue({ access: 'admin', start_date: '2026-11-03', month: 2, hours_month: 0, hours_bag: 8, forge_project_id: 'fp1', entries: [], items: [{ component: 'web', included: true, status: 'pendiente', detail: null, provider: null, state: 'publicado' }] });
});

describe('PlansPage', () => {
  it('lista cada proyecto con su mes y un punto por pieza; lo no incluido va aparte', async () => {
    render(<PlansPage />);
    expect(await screen.findByText('Oribela')).toBeTruthy();
    expect(screen.getByText('Panadería')).toBeTruthy();
    expect(screen.getAllByText('Web').length).toBe(2);
    expect(screen.getAllByTitle('Anuncios: No incluido').length).toBe(2);
    expect(screen.getAllByTitle('Web: Publicado').length).toBe(2);
    expect(screen.getByText('Mes 2')).toBeTruthy();
  });

  it('abrir un proyecto muestra su panel; «Abrir proyecto» va al editor; abrirlo otra vez lo cierra', async () => {
    render(<PlansPage />);
    fireEvent.click(await screen.findByText('Oribela'));
    await waitFor(() => expect(svc.getPlan).toHaveBeenCalledWith('g1'));
    fireEvent.click(await screen.findByText('Abrir proyecto'));
    expect(nav).toHaveBeenCalledWith('/studio/fp1');
    fireEvent.click(screen.getByText('Oribela'));
    await waitFor(() => expect(screen.queryByText('Abrir proyecto')).toBeNull());
  });

  it('sin proyectos lo explica; si falla la carga lo dice', async () => {
    svc.getPlanSummaries.mockResolvedValue([]);
    const { unmount } = render(<PlansPage />);
    expect(await screen.findByText(/Aún no hay proyectos de clientes/)).toBeTruthy();
    unmount();
    (globalThis as { __clearDataCache?: () => void }).__clearDataCache?.();
    svc.getPlanSummaries.mockResolvedValue(null);
    render(<PlansPage />);
    expect(await screen.findByText('No se pudieron cargar los planes.')).toBeTruthy();
  });
});
