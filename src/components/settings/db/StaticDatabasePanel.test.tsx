import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const plat = vi.hoisted(() => ({ staticDbStatus: vi.fn(), staticDbConnect: vi.fn() }));
const confirm = vi.hoisted(() => vi.fn());
vi.mock('@/services/PlatformService', () => ({ platformService: plat }));
vi.mock('@/components/ui/wyrdDialog', () => ({ wyrdConfirm: confirm }));
vi.mock('@/i18n/forge/useForgeLang', () => ({ useForgeLang: () => ({ t: (k: string) => k, lang: 'es' }) }));
vi.mock('@/utils/wyrdToast', () => ({ wyrdToast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../brand/LoadingSquares', () => ({ default: () => <span>cargando</span> }));

import { StaticDatabasePanel } from './StaticDatabasePanel';

const panel = () => render(<StaticDatabasePanel projectId="p1"><div>SUBPESTAÑAS</div></StaticDatabasePanel>);
beforeEach(() => { vi.clearAllMocks(); });

describe('StaticDatabasePanel (D1)', () => {
  it('sin base: explica y ofrece activar; no muestra las subpestañas', async () => {
    plat.staticDbStatus.mockResolvedValue({ state: 'none', connected: false });
    panel();
    expect(await screen.findByText('staticDb.activate')).toBeTruthy();
    expect(screen.queryByText('SUBPESTAÑAS')).toBeNull();
    expect(plat.staticDbConnect).not.toHaveBeenCalled();                // abrir Ajustes jamás crea nada
  });

  it('cancelar el diálogo de costo no crea nada', async () => {
    plat.staticDbStatus.mockResolvedValue({ state: 'none', connected: false });
    confirm.mockResolvedValue(false);
    panel();
    fireEvent.click(await screen.findByText('staticDb.activate'));
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(confirm.mock.calls[0][0].message).toBe('staticDb.confirm');
    expect(plat.staticDbConnect).not.toHaveBeenCalled();
    expect(screen.getByText('staticDb.activate')).toBeTruthy();
  });

  it('confirmar crea y conecta; al quedar lista muestra el aviso de tablas, «Reconectar» y las subpestañas', async () => {
    plat.staticDbStatus.mockResolvedValue({ state: 'none', connected: false });
    confirm.mockResolvedValue(true);
    plat.staticDbConnect.mockResolvedValue({ state: 'ready', connected: true });
    panel();
    fireEvent.click(await screen.findByText('staticDb.activate'));
    expect(await screen.findByText('SUBPESTAÑAS')).toBeTruthy();
    expect(plat.staticDbConnect).toHaveBeenCalledTimes(1);
    expect(screen.getByText('staticDb.tablesFromChat')).toBeTruthy();
    expect(screen.getByText('staticDb.reconnect')).toBeTruthy();
  });

  it('mientras Supabase la crea dice «Creando…» y no vuelve a pedir otra base', async () => {
    plat.staticDbStatus.mockResolvedValue({ state: 'none', connected: false });
    confirm.mockResolvedValue(true);
    plat.staticDbConnect.mockResolvedValue({ state: 'preparing', connected: false });
    panel();
    fireEvent.click(await screen.findByText('staticDb.activate'));
    expect(await screen.findByText('staticDb.creating')).toBeTruthy();
    expect(plat.staticDbConnect).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('staticDb.activate')).toBeNull();
  });

  it('con base ya conectada (sin activar nada): subpestañas y «Reconectar el sitio» repite el conectar', async () => {
    plat.staticDbStatus.mockResolvedValue({ state: 'ready', connected: true });
    plat.staticDbConnect.mockResolvedValue({ state: 'ready', connected: true });
    panel();
    expect(await screen.findByText('SUBPESTAÑAS')).toBeTruthy();
    fireEvent.click(screen.getByText('staticDb.reconnect'));
    await waitFor(() => expect(plat.staticDbConnect).toHaveBeenCalledTimes(1));
  });

  it('base lista pero sin conectar y sin que el dueño la haya activado ahora: avisa y NO conecta sola', async () => {
    plat.staticDbStatus.mockResolvedValue({ state: 'ready', connected: false });
    panel();
    expect(await screen.findByText('staticDb.notConnected')).toBeTruthy();
    expect(plat.staticDbConnect).not.toHaveBeenCalled();
  });

  it('si no se puede leer el estado no adivina: lo dice', async () => {
    plat.staticDbStatus.mockResolvedValue(null);
    panel();
    expect(await screen.findByText('staticDb.unknown')).toBeTruthy();
    expect(screen.queryByText('staticDb.activate')).toBeNull();
  });
});
