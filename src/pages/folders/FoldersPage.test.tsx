import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';

const svc = vi.hoisted(() => ({ getAdminFolders: vi.fn() }));
vi.mock('@/services/data/supabaseData', () => svc);
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ lang: 'es' }) }));
vi.mock('@/components/brand/NebuLoader', () => ({ default: () => null }));

import FoldersPage, { buildFolders } from './FoldersPage';

const proj = (o: object) => ({ group_id: 'g', name: 'P', seller: null, developers: [], plan_month: 1, last_update_at: null, open_requests: 0, pending_charges: 0, pending_amount: 0, credits_units: 0, ...o });
const D1 = { id: 'd1', name: 'Dani' }, D2 = { id: 'd2', name: 'Dora' }, V1 = { id: 'v1', name: 'Vera' };

describe('buildFolders', () => {
  it('por desarrollador: primero la carpeta con más pendientes y dentro el proyecto con pendientes; un proyecto con 2 devs está en las dos; sin dev va al final', () => {
    const f = buildFolders([
      proj({ group_id: 'a', name: 'Alfa', developers: [D1], seller: V1 }),
      proj({ group_id: 'b', name: 'Beta', developers: [D1, D2], open_requests: 2, pending_charges: 1 }),
      proj({ group_id: 'c', name: 'Gamma', developers: [], open_requests: 9 }),
      proj({ group_id: 'd', name: 'Delta', developers: [D2], open_requests: 1 }),
    ], 'dev', 'Sin desarrollador');
    expect(f.map((x) => [x.name, x.projects.map((p) => p.name)])).toEqual([['Dora', ['Beta', 'Delta']], ['Dani', ['Beta', 'Alfa']], ['Sin desarrollador', ['Gamma']]]);
  });

  it('por vendedor: los proyectos sin vendedor van a su carpeta', () => {
    const f = buildFolders([proj({ name: 'Alfa', seller: V1 }), proj({ group_id: 'x', name: 'Beta' })], 'seller', 'Sin vendedor');
    expect(f.map((x) => x.name)).toEqual(['Vera', 'Sin vendedor']);
  });
});

describe('FoldersPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    svc.getAdminFolders.mockResolvedValue([proj({ group_id: 'a', name: 'Sitio Luna', developers: [D1], seller: V1, plan_month: 3, last_update_at: '2026-11-10T10:00:00Z', open_requests: 2, pending_charges: 1, pending_amount: 1500, credits_units: 4500 })]);
  });

  it('muestra por cada proyecto el mes del plan, el último aviso, los pedidos abiertos, los cobros pendientes y los créditos (unidades / 100)', async () => {
    render(<FoldersPage />);
    const folder = await screen.findByTestId('folder');
    expect(within(folder).getByText('Dani')).toBeTruthy();
    expect(within(folder).getByText(/Mes 3/)).toBeTruthy();
    expect(within(folder).getByText(/Pedidos de cambio abiertos: 2/)).toBeTruthy();
    expect(within(folder).getByText(/Cobros pendientes: 1 \(\$1,500\)/)).toBeTruthy();
    expect(within(folder).getByText(/Créditos gastados: 45.00/)).toBeTruthy();
    expect(within(folder).getByText(/Último aviso al cliente: 10 nov/)).toBeTruthy();
  });

  it('cambia a la vista por vendedor', async () => {
    render(<FoldersPage />);
    fireEvent.click(await screen.findByText('Por vendedor'));
    expect(within(screen.getByTestId('folder')).getByText('Vera')).toBeTruthy();
  });

  it('un proyecto sin avisos dice «Sin avisos todavía» (no una fecha inventada)', async () => {
    svc.getAdminFolders.mockResolvedValue([proj({ name: 'Nuevo', developers: [D1] })]);
    render(<FoldersPage />);
    expect(await screen.findByText(/Sin avisos todavía/)).toBeTruthy();
  });

  it('si falla (por ejemplo alguien que no es admin) lo dice y no muestra carpetas', async () => {
    svc.getAdminFolders.mockResolvedValue(null);
    render(<FoldersPage />);
    expect(await screen.findByText('No se pudieron cargar las carpetas.')).toBeTruthy();
    expect(screen.queryByTestId('folder')).toBeNull();
  });
});
