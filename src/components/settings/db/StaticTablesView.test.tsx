import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';

const db = vi.hoisted(() => ({ getSchema: vi.fn(), getRows: vi.fn() }));
const plat = vi.hoisted(() => ({ staticDbSetAdminAccess: vi.fn(), staticDbTables: vi.fn(), staticDbUpdateCell: vi.fn(), staticAuthEmails: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/services/ProjectDBService', () => ({ projectDBService: db }));
vi.mock('@/services/PlatformService', () => ({ platformService: plat }));
vi.mock('@/utils/wyrdToast', () => ({ wyrdToast: toast }));
const confirmDlg = vi.hoisted(() => ({ wyrdConfirm: vi.fn() }));
vi.mock('@/components/ui/wyrdDialog', () => confirmDlg);
vi.mock('@/i18n/forge/useForgeLang', () => ({ useForgeLang: () => ({ t: (k: string, p?: Record<string, unknown>) => (p ? `${k}:${JSON.stringify(p)}` : k), lang: 'es' }) }));
vi.mock('../Working', () => ({ Working: () => <span>cargando</span> }));

import { StaticTablesView, toPayload } from './StaticTablesView';

const col = (table_name: string, column_name: string, data_type: string, is_nullable = 'YES') => ({ table_name, column_name, data_type, is_nullable });
const SCHEMA = [
  col('productos', 'id', 'uuid', 'NO'), col('productos', 'created_at', 'timestamp with time zone'), col('productos', 'nombre', 'text', 'NO'), col('productos', 'precio', 'numeric'), col('productos', 'activo', 'boolean'),
  col('pedidos', 'id', 'uuid', 'NO'), col('pedidos', 'cliente', 'text', 'NO'),
];
const ROWS = { productos: [{ id: 'r1', created_at: '2026-11-14', nombre: 'Device', precio: 19.99, activo: true }, { id: 'r2', created_at: '2026-11-14', nombre: 'Pod', precio: 5, activo: null }], pedidos: [{ id: 'p1', cliente: 'Ana' }] };

beforeEach(() => {
  vi.clearAllMocks();
  db.getSchema.mockResolvedValue({ data: SCHEMA, error: null });
  db.getRows.mockImplementation(async (_p: string, table: 'productos' | 'pedidos') => ({ data: { rows: ROWS[table], truncated: false }, error: null }));
  plat.staticDbTables.mockResolvedValue([{ name: 'productos', access: 'catalog' }, { name: 'pedidos', access: 'inbox' }]);
  plat.staticDbUpdateCell.mockResolvedValue({ ok: true });
});

const open = async (name: string) => { fireEvent.click(await screen.findByText(name)); await screen.findByText('staticDb.editHint').catch(() => undefined); };

describe('StaticTablesView (B): solo las filas, y se editan con un clic', () => {
  it('al abrir una tabla salen solo las filas: sin lista de columnas con tipos, sin id ni created_at', async () => {
    render(<StaticTablesView projectId="p1" />);
    await open('productos');
    expect(await screen.findByText('Device')).toBeTruthy();
    expect(screen.getByText('19.99')).toBeTruthy();
    for (const hidden of ['id', 'created_at', 'uuid', 'timestamp with time zone']) expect(screen.queryByText(hidden)).toBeNull();
    expect(screen.getByText('nombre')).toBeTruthy();            // encabezados de columna sí
    expect(screen.getByText('schema.access.catalog')).toBeTruthy();
    expect(screen.getByText('schema.access.inbox')).toBeTruthy();
  });

  it('un clic cambia el precio: Enter guarda con la fila, la columna y el valor; se ve el nuevo y avisa', async () => {
    render(<StaticTablesView projectId="p1" />);
    await open('productos');
    fireEvent.click(await screen.findByText('19.99'));
    const input = screen.getByLabelText('precio');
    fireEvent.change(input, { target: { value: '24,5' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(plat.staticDbUpdateCell).toHaveBeenCalledWith('p1', { table: 'productos', id: 'r1', column: 'precio', value: '24.5' }));
    expect(await screen.findByText('24.5')).toBeTruthy();
    expect(screen.queryByText('19.99')).toBeNull();
    expect(toast.success).toHaveBeenCalledWith('staticDb.cellSaved');
  });

  it('Escape cancela y un valor sin cambios no se envía', async () => {
    render(<StaticTablesView projectId="p1" />);
    await open('productos');
    fireEvent.click(await screen.findByText('19.99'));
    fireEvent.keyDown(screen.getByLabelText('precio'), { key: 'Escape' });
    expect(screen.getByText('19.99')).toBeTruthy();
    fireEvent.click(screen.getByText('19.99'));
    fireEvent.keyDown(screen.getByLabelText('precio'), { key: 'Enter' });
    expect(plat.staticDbUpdateCell).not.toHaveBeenCalled();
  });

  it('un valor que no cuadra con el tipo ni se envía; si el servidor lo rechaza el valor viejo se queda', async () => {
    render(<StaticTablesView projectId="p1" />);
    await open('productos');
    fireEvent.click(await screen.findByText('19.99'));
    fireEvent.change(screen.getByLabelText('precio'), { target: { value: 'abc' } });
    fireEvent.keyDown(screen.getByLabelText('precio'), { key: 'Enter' });
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('staticDb.cellInvalid:{"type":"numeric"}'));
    expect(plat.staticDbUpdateCell).not.toHaveBeenCalled();
    expect(screen.getByText('19.99')).toBeTruthy();
    plat.staticDbUpdateCell.mockResolvedValue({ ok: false, code: 'NO_ROW' });
    fireEvent.click(screen.getByText('Pod'));
    fireEvent.change(screen.getByLabelText('nombre'), { target: { value: 'Pod 2' } });
    fireEvent.keyDown(screen.getByLabelText('nombre'), { key: 'Enter' });
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('staticDb.cellGone'));
    expect(screen.getByText('Pod')).toBeTruthy();
  });

  it('el buzón es de solo lectura: se ven los envíos pero un clic no abre ningún campo', async () => {
    render(<StaticTablesView projectId="p1" />);
    await open('pedidos');
    fireEvent.click(await screen.findByText('Ana'));
    expect(screen.queryByLabelText('cliente')).toBeNull();
    expect(screen.getByText('staticDb.inboxReadOnly')).toBeTruthy();
  });

  it('con una sola tabla se abre sola; con varias, cerradas hasta que se abren', async () => {
    db.getSchema.mockResolvedValue({ data: SCHEMA.slice(0, 5), error: null });
    plat.staticDbTables.mockResolvedValue([{ name: 'productos', access: 'catalog' }]);
    render(<StaticTablesView projectId="p1" />);
    expect(await screen.findByText('Device')).toBeTruthy();
  });

  it('cuando el chat cambia la base vuelve a leer las tablas', async () => {
    render(<StaticTablesView projectId="p1" />);
    await screen.findByText('productos');
    expect(db.getSchema).toHaveBeenCalledTimes(1);
    act(() => { window.dispatchEvent(new Event('wyrd:site-db-changed')); });
    await waitFor(() => expect(db.getSchema).toHaveBeenCalledTimes(2));
  });
});

describe('StaticTablesView (D3): tablas «De cada usuario» y «Solo miembros»', () => {
  const UID = '123e4567-e89b-12d3-a456-426614174000';
  const SCH = [col('mios', 'id', 'uuid', 'NO'), col('mios', 'user_id', 'uuid', 'NO'), col('mios', 'nota', 'text'), col('club', 'id', 'uuid', 'NO'), col('club', 'titulo', 'text', 'NO')];
  beforeEach(() => {
    db.getSchema.mockResolvedValue({ data: SCH, error: null });
    plat.staticDbTables.mockResolvedValue([{ name: 'mios', access: 'user' }, { name: 'club', access: 'members' }]);
    plat.staticAuthEmails.mockResolvedValue({ [UID]: 'ana@x.test' });
    db.getRows.mockImplementation(async (_p: string, t: string) => ({ data: { rows: t === 'mios' ? [{ id: 'r1', user_id: UID, nota: 'mi pedido' }] : [{ id: 'c1', titulo: 'Receta' }], truncated: false }, error: null }));
  });

  it('muestra los dos modos nuevos', async () => {
    render(<StaticTablesView projectId="p1" />);
    expect(await screen.findByText('schema.access.user')).toBeTruthy();
    expect(screen.getByText('schema.access.members')).toBeTruthy();
  });

  it('una tabla «user»: de quién es cada fila (correo en lugar del id), solo lectura', async () => {
    render(<StaticTablesView projectId="p1" />);
    fireEvent.click(await screen.findByText('mios'));
    expect(await screen.findByText('ana@x.test')).toBeTruthy();
    expect(screen.queryByText(UID)).toBeNull();
    expect(screen.getByText('staticDb.rowOwner')).toBeTruthy();                       // el encabezado dice «usuario», no user_id
    expect(plat.staticAuthEmails).toHaveBeenCalledWith('p1', [UID]);
    fireEvent.click(screen.getByText('mi pedido'));
    expect(screen.queryByLabelText('nota')).toBeNull();                                // no se edita
    expect(screen.getByText('staticDb.userReadOnly')).toBeTruthy();
  });

  it('«members» sí se edita desde aquí (es contenido del dueño)', async () => {
    render(<StaticTablesView projectId="p1" />);
    fireEvent.click(await screen.findByText('club'));
    fireEvent.click(await screen.findByText('Receta'));
    expect(screen.getByLabelText('titulo')).toBeTruthy();
  });
});

describe('toPayload', () => {
  const c = (type: string, nullable = true) => ({ name: 'x', type, nullable });
  it('convierte lo escrito al tipo de la columna', () => {
    expect(toPayload('24,5', c('numeric'))).toEqual({ value: '24.5' });
    expect(toPayload('abc', c('numeric'))).toEqual({ error: true });
    expect(toPayload('3', c('integer'))).toEqual({ value: 3 });
    expect(toPayload('3.5', c('integer'))).toEqual({ error: true });
    expect(toPayload('{"a":1}', c('jsonb'))).toEqual({ value: { a: 1 } });
    expect(toPayload('{roto', c('jsonb'))).toEqual({ error: true });
    expect(toPayload('', c('numeric'))).toEqual({ value: null });
    expect(toPayload('', c('numeric', false))).toEqual({ error: true });
    expect(toPayload('hola', c('text'))).toEqual({ value: 'hola' });
    expect(toPayload('', c('text'))).toEqual({ value: null });
    expect(toPayload('', c('text', false))).toEqual({ value: '' });
    expect(toPayload('2026-11-14', c('date'))).toEqual({ value: '2026-11-14' });
  });
});

describe('StaticTablesView (D4): acceso de los administradores por tabla', () => {
  it('muestra el nivel de cada tabla; SUBIR pide confirmación, BAJAR es inmediato; la tabla wyrd_roles no aparece', async () => {
    db.getSchema.mockResolvedValue({ data: [...SCHEMA, col('wyrd_roles', 'user_id', 'uuid', 'NO')], error: null });
    plat.staticDbTables.mockResolvedValue([{ name: 'productos', access: 'catalog', admin: 'read' }, { name: 'pedidos', access: 'inbox', admin: 'none' }]);
    plat.staticDbSetAdminAccess.mockImplementation(async (_p: string, _t: string, level: string) => level);
    render(<StaticTablesView projectId="p1" />);
    await open('productos');
    expect(screen.queryByText('wyrd_roles')).toBeNull();
    const sel = (await screen.findByLabelText('staticDb.adminLabel productos')) as HTMLSelectElement;
    expect(sel.value).toBe('read');
    confirmDlg.wyrdConfirm.mockResolvedValueOnce(false);
    fireEvent.change(sel, { target: { value: 'manage' } });                      // subir, y dice que no
    await waitFor(() => expect(confirmDlg.wyrdConfirm).toHaveBeenCalledTimes(1));
    expect(plat.staticDbSetAdminAccess).not.toHaveBeenCalled();
    confirmDlg.wyrdConfirm.mockResolvedValueOnce(true);
    fireEvent.change(sel, { target: { value: 'manage' } });
    await waitFor(() => expect(plat.staticDbSetAdminAccess).toHaveBeenCalledWith('p1', 'productos', 'manage'));
    fireEvent.change(sel, { target: { value: 'none' } });                        // bajar: sin confirmación
    await waitFor(() => expect(plat.staticDbSetAdminAccess).toHaveBeenCalledWith('p1', 'productos', 'none'));
    expect(confirmDlg.wyrdConfirm).toHaveBeenCalledTimes(2);
  });
});
