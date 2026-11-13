import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';

const db = vi.hoisted(() => ({ getSchema: vi.fn(), getRows: vi.fn() }));
const plat = vi.hoisted(() => ({ staticDbTables: vi.fn() }));
vi.mock('@/services/ProjectDBService', () => ({ projectDBService: db }));
vi.mock('@/services/PlatformService', () => ({ platformService: plat }));
vi.mock('@/services/SupabaseService', () => ({ SupabaseService: { getInstance: () => ({ client: {} }) } }));
vi.mock('@/i18n/forge/useForgeLang', () => ({ useForgeLang: () => ({ t: (k: string) => k, lang: 'es' }) }));
vi.mock('../Working', () => ({ Working: () => <span>cargando</span> }));

import { SchemaViewer } from './SchemaViewer';

const cols = [
  { table_name: 'pedidos', column_name: 'cliente', data_type: 'text', is_nullable: 'NO' },
  { table_name: 'productos', column_name: 'nombre', data_type: 'text', is_nullable: 'NO' },
];
beforeEach(() => {
  vi.clearAllMocks();
  db.getSchema.mockResolvedValue({ data: cols, error: null });
  plat.staticDbTables.mockResolvedValue([{ name: 'pedidos', access: 'inbox' }, { name: 'productos', access: 'catalog' }]);
});

describe('SchemaViewer (D2: modo de acceso de cada tabla)', () => {
  it('en un sitio importado muestra Catálogo / Buzón junto a cada tabla', async () => {
    render(<SchemaViewer projectId="p1" showAccess />);
    expect(await screen.findByText('schema.access.inbox')).toBeTruthy();
    expect(screen.getByText('schema.access.catalog')).toBeTruthy();
    expect(screen.getByText('schema.access.inbox').getAttribute('title')).toBe('schema.accessHint.inbox');
  });

  it('en un proyecto generado no pide ni muestra modos', async () => {
    render(<SchemaViewer projectId="p1" />);
    expect(await screen.findByText('pedidos')).toBeTruthy();
    expect(plat.staticDbTables).not.toHaveBeenCalled();
    expect(screen.queryByText('schema.access.inbox')).toBeNull();
  });

  it('cuando el chat cambia la base vuelve a leer las tablas', async () => {
    render(<SchemaViewer projectId="p1" showAccess />);
    await screen.findByText('schema.access.inbox');
    db.getSchema.mockResolvedValue({ data: [...cols, { table_name: 'mensajes', column_name: 'texto', data_type: 'text', is_nullable: 'NO' }], error: null });
    plat.staticDbTables.mockResolvedValue([{ name: 'mensajes', access: 'private' }, { name: 'pedidos', access: 'inbox' }, { name: 'productos', access: 'catalog' }]);
    act(() => { window.dispatchEvent(new Event('wyrd:site-db-changed')); });
    expect(await screen.findByText('schema.access.private')).toBeTruthy();
    await waitFor(() => expect(db.getSchema).toHaveBeenCalledTimes(2));
  });
});
