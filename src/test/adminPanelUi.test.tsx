import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MODULES } from '../services/modules/catalog.js';
import { formsModuleSource, panelConfig } from '../utils/adminPanel.js';
import { tableSchemas } from '../utils/publicFormGuard.js';

// 2026-10-23 — panel de admin automático: el <AdminTable> REAL del módulo (sus archivos son texto en el catálogo) se escribe
// en una carpeta temporal con una base falsa en lugar de '@/lib/supabase', y se pinta como lo vería el dueño.
const DIR = join(__dirname, '__adminpanel__');
const LEAD = `create table public.contact_messages (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  nombre text not null,
  email text not null,
  mensaje text not null,
  estado text not null default 'nuevo' check (estado in ('nuevo', 'contactado', 'cerrado'))
);`;

type Row = Record<string, unknown>;
const db: { rows: Row[]; updates: { table: string; values: Row; id: unknown }[]; failUpdate: boolean } = { rows: [], updates: [], failUpdate: false };
(globalThis as Record<string, unknown>).__adminFakeDb = db;

const FAKE = `
type Res = { data: unknown; error: unknown; count?: number };
const db = (globalThis as any).__adminFakeDb;
function query(table: string) {
  let op: 'select' | 'update' = 'select';
  let values: Record<string, unknown> = {};
  let id: unknown = null;
  const run = (): Res => {
    if (op === 'update') {
      db.updates.push({ table, values, id });
      if (db.failUpdate) return { data: [], error: null };
      return { data: [{ id }], error: null };
    }
    return { data: db.rows, error: null, count: db.rows.length };
  };
  const q: any = {
    select: () => q, order: () => q, range: () => q, limit: () => q,
    update: (v: Record<string, unknown>) => { op = 'update'; values = v; return q; },
    eq: (_k: string, v: unknown) => { id = v; return q; },
    then: (ok: (r: Res) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(run()).then(ok, bad),
  };
  return q;
}
export const supabase = { from: query };
`;

let AdminTable: (p: { formulario: string }) => JSX.Element;
let csvCell: (v: unknown) => string;

beforeAll(async () => {
  mkdirSync(DIR, { recursive: true });
  const mod = MODULES.find((m) => m.id === 'admin-panel')!;
  for (const f of mod.files) writeFileSync(join(DIR, f.path.split('/').pop()!), f.content.replace("'@/lib/supabase'", "'./fakeSupabase'"));
  writeFileSync(join(DIR, 'fakeSupabase.ts'), FAKE);
  const cfg = panelConfig({ id: 'lead-contact_messages', tipo: 'lead', tabla: 'contact_messages' }, tableSchemas([['supabase/migrations/1_a.sql', LEAD]]));
  writeFileSync(join(DIR, 'forms.ts'), formsModuleSource([cfg]));
  // Ruta en variable: los archivos no existen hasta este momento (vite no debe resolverlos al transformar la prueba).
  const at = (name: string) => './__adminpanel__/' + name;
  AdminTable = (await import(/* @vite-ignore */ at('AdminTable'))).AdminTable;
  csvCell = (await import(/* @vite-ignore */ at('useAdminTable'))).csvCell;
});
afterAll(() => rmSync(DIR, { recursive: true, force: true }));
beforeEach(() => { db.rows = []; db.updates = []; db.failUpdate = false; });

const ANA = { id: 'a1', created_at: '2026-10-23T10:00:00Z', nombre: 'Ana', email: 'ana@x.com', mensaje: 'Quiero una cotización', estado: 'nuevo' };

describe('AdminTable (módulo admin-panel)', () => {
  it('tabla en escritorio y tarjetas en celular, con las columnas del registro y el estado como selector', async () => {
    db.rows = [ANA];
    const { container } = render(<AdminTable formulario="lead-contact_messages" />);
    await screen.findAllByText('Quiero una cotización');
    const desktop = container.querySelector('div.hidden.md\\:block table')!;
    const mobile = container.querySelector('ul.md\\:hidden')!;
    expect(desktop).toBeTruthy();
    expect(mobile).toBeTruthy();
    expect(within(desktop as HTMLElement).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Recibido', 'Nombre', 'Correo', 'Mensaje', 'Estado']);
    expect(within(mobile as HTMLElement).getByText('ana@x.com')).toBeInTheDocument();
    const select = within(desktop as HTMLElement).getByRole('combobox', { name: 'Estado' });
    expect([...(select as HTMLSelectElement).options].map((o) => o.value)).toEqual(['nuevo', 'contactado', 'cerrado']);
    expect(screen.getByText('1 registros')).toBeInTheDocument();
  });

  it('sin registros: el mensaje de vacío, y exportar deshabilitado', async () => {
    render(<AdminTable formulario="lead-contact_messages" />);
    expect(await screen.findByText(/Todavía no hay registros/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Exportar CSV' })).toBeDisabled();
  });

  it('un formulario que no está en el registro no abre nada', async () => {
    render(<AdminTable formulario="contact_messages" />);
    expect((await screen.findByRole('alert')).textContent).toMatch(/no está registrado/);
  });

  it('cambiar el estado lo guarda; si la base no cambió ninguna fila, vuelve atrás y lo dice', async () => {
    db.rows = [{ ...ANA }];
    const { container } = render(<AdminTable formulario="lead-contact_messages" />);
    await screen.findAllByText('Quiero una cotización');
    const table = container.querySelector('table') as HTMLElement;
    await userEvent.selectOptions(within(table).getByRole('combobox'), 'contactado');
    await waitFor(() => expect(db.updates).toEqual([{ table: 'contact_messages', values: { estado: 'contactado' }, id: 'a1' }]));

    db.failUpdate = true;
    await userEvent.selectOptions(within(table).getByRole('combobox'), 'cerrado');
    expect(await screen.findByText('No se pudo guardar el cambio de estado.')).toBeInTheDocument();
    expect((within(table).getByRole('combobox') as HTMLSelectElement).value).toBe('contactado');
  });

  it('CSV: una celda que Excel tomaría como fórmula se neutraliza; comas y comillas se escapan', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('+52 55')).toBe("'+52 55");
    expect(csvCell('Hola, qué tal')).toBe('"Hola, qué tal"');
    expect(csvCell(null)).toBe('');
  });
});
