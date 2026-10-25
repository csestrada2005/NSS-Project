import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MODULES } from '../services/modules/catalog.js';
import { clientConfig, clientFormsSource } from '../utils/clientPanel.js';
import { tableSchemas } from '../utils/publicFormGuard.js';

// 2026-10-25 — panel de cliente automático: el <MisRegistros> REAL del módulo (sus archivos son texto en el catálogo) se escribe
// en una carpeta temporal con una base falsa en lugar de '@/lib/supabase', y se pinta como lo vería la clienta.
const DIR = join(__dirname, '__clientpanel__');
const CITAS = `create table public.citas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  servicio text not null,
  email text,
  fecha date,
  notas_internas text,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'confirmada', 'cancelada', 'completada'))
);`;

type Row = Record<string, unknown>;
const db: { rows: Row[]; rpcs: { fn: string; args: Row }[]; rpcError: { code: string; message: string } | null; linkError: { code: string; message: string } | null } = { rows: [], rpcs: [], rpcError: null, linkError: null };
(globalThis as Record<string, unknown>).__clientFakeDb = db;

const FAKE = `
const db = (globalThis as any).__clientFakeDb;
function query() {
  const q: any = {
    select: () => q, order: () => q, limit: () => q,
    then: (ok: (r: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve({ data: db.rows, error: null }).then(ok, bad),
  };
  return q;
}
export const supabase = {
  from: query,
  rpc: async (fn: string, args: Record<string, unknown>) => { db.rpcs.push({ fn, args }); return { data: null, error: fn === 'wyrd_vincular_cuenta' ? db.linkError : db.rpcError }; },
  auth: { getUser: async () => ({ data: { user: { email: 'ana@x.com' } } }) },
};
`;

let MisRegistros: (p: { formulario: string }) => JSX.Element;

beforeAll(async () => {
  mkdirSync(DIR, { recursive: true });
  const mod = MODULES.find((m) => m.id === 'client-panel')!;
  for (const f of mod.files) writeFileSync(join(DIR, f.path.split('/').pop()!), f.content.replace("'@/lib/supabase'", "'./fakeSupabase'"));
  writeFileSync(join(DIR, 'fakeSupabase.ts'), FAKE);
  const cfg = clientConfig({ id: 'lead-citas', tipo: 'lead', tabla: 'citas' }, tableSchemas([['supabase/migrations/1_a.sql', CITAS]]));
  writeFileSync(join(DIR, 'forms.ts'), clientFormsSource([cfg]));
  // Ruta en variable: los archivos no existen hasta este momento (vite no debe resolverlos al transformar la prueba).
  const at = (name: string) => './__clientpanel__/' + name;
  MisRegistros = (await import(/* @vite-ignore */ at('MisRegistros'))).MisRegistros;
});
afterAll(() => rmSync(DIR, { recursive: true, force: true }));
beforeEach(() => { db.rows = []; db.rpcs = []; db.rpcError = null; db.linkError = null; });
const cancels = () => db.rpcs.filter((r) => r.fn.startsWith('wyrd_cancelar_'));

const cita = (over: Row = {}): Row => ({ id: 'c1', created_at: '2026-10-25T10:00:00Z', servicio: 'Masaje', fecha: '2099-01-10', notas_internas: 'VIP, no cobrar', estado: 'pendiente', ...over });

describe('MisRegistros (módulo client-panel)', () => {
  it('antes de leer adopta lo guardado con su correo confirmado (wyrd_vincular_cuenta), una vez por apertura', async () => {
    db.rows = [cita()];
    render(<MisRegistros formulario="lead-citas" />);
    expect(await screen.findByText('Masaje')).toBeInTheDocument();
    expect(db.rpcs.filter((r) => r.fn === 'wyrd_vincular_cuenta')).toEqual([{ fn: 'wyrd_vincular_cuenta', args: undefined }]);
  });

  it('si vincular falla, el panel se lee igual', async () => {
    db.rows = [cita()];
    db.linkError = { code: '42883', message: 'function does not exist' };
    render(<MisRegistros formulario="lead-citas" />);
    expect(await screen.findByText('Masaje')).toBeInTheDocument();
  });

  it('tarjetas con las columnas del registro y el estado; sin columnas internas; con el correo de la sesión', async () => {
    db.rows = [cita()];
    render(<MisRegistros formulario="lead-citas" />);
    expect(await screen.findByText('Masaje')).toBeInTheDocument();
    expect(screen.getByText('Servicio')).toBeInTheDocument();
    expect(screen.getByText('pendiente')).toBeInTheDocument();
    expect(screen.queryByText(/VIP/)).toBeNull();
    expect(await screen.findByText(/Sesión iniciada como ana@x\.com/)).toBeInTheDocument();
  });

  it('sin filas: «Aún no tienes citas.»', async () => {
    render(<MisRegistros formulario="lead-citas" />);
    expect(await screen.findByText('Aún no tienes citas.')).toBeInTheDocument();
  });

  it('un formulario que no está en el registro no abre nada', async () => {
    render(<MisRegistros formulario="citas" />);
    expect((await screen.findByRole('alert')).textContent).toMatch(/no está registrado/);
  });

  it('el botón Cancelar sólo sale en lo cancelable: futuro y pendiente/confirmada (no pasada, cancelada ni completada)', async () => {
    db.rows = [cita({ id: 'a' }), cita({ id: 'b', estado: 'confirmada' }), cita({ id: 'c', fecha: '2020-01-01' }), cita({ id: 'd', estado: 'cancelada' }), cita({ id: 'e', estado: 'completada' })];
    render(<MisRegistros formulario="lead-citas" />);
    await screen.findAllByText('Masaje');
    expect(screen.getAllByRole('button', { name: 'Cancelar' })).toHaveLength(2);
  });

  it('cancelar pide confirmar en la propia tarjeta (nunca window.confirm) y llama a la función con el id', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    db.rows = [cita()];
    render(<MisRegistros formulario="lead-citas" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Cancelar' }));
    expect(screen.getByText('¿Seguro que quieres cancelar?')).toBeInTheDocument();
    expect(cancels()).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Sí, cancelar' }));
    await waitFor(() => expect(cancels()).toEqual([{ fn: 'wyrd_cancelar_citas', args: { p_id: 'c1' } }]));
    expect(confirmSpy).not.toHaveBeenCalled();
    confirmSpy.mockRestore();
  });

  it('«No» deja todo como estaba, sin llamar al servidor', async () => {
    db.rows = [cita()];
    render(<MisRegistros formulario="lead-citas" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Cancelar' }));
    await userEvent.click(screen.getByRole('button', { name: 'No' }));
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeInTheDocument();
    expect(cancels()).toEqual([]);
  });

  it('si el servidor rechaza (ya no se puede cancelar) se dice el motivo', async () => {
    db.rows = [cita()];
    db.rpcError = { code: 'P0001', message: 'Este registro ya no se puede cancelar.' };
    render(<MisRegistros formulario="lead-citas" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Cancelar' }));
    await userEvent.click(screen.getByRole('button', { name: 'Sí, cancelar' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/ya no se puede cancelar/);
  });

  it('un error raro del servidor no se enseña tal cual', async () => {
    db.rows = [cita()];
    db.rpcError = { code: '42883', message: 'function public.wyrd_cancelar_citas(uuid) does not exist' };
    render(<MisRegistros formulario="lead-citas" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Cancelar' }));
    await userEvent.click(screen.getByRole('button', { name: 'Sí, cancelar' }));
    const text = (await screen.findByRole('alert')).textContent ?? '';
    expect(text).toMatch(/^No se pudo cancelar. Inténtalo de nuevo./);
    expect(text).not.toMatch(/does not exist/);
  });
});
