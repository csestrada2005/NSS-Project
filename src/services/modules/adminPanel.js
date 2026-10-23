/**
 * Módulo "admin-panel" — panel de admin automático para los formularios del sitio (2026-10-23, diseño de Samuel
 * «Panel de admin automático para formularios»).
 *
 * Archivos FIJOS que escribe Wyrd, nunca la IA (mismas reglas que accounts, las vigila server/modules.test.js). La única
 * parte que cambia por proyecto es `src/modules/admin-panel/forms.ts`: la lista de formularios registrados con sus
 * columnas, que genera Wyrd desde site.json y las migraciones (src/utils/adminPanel.js) y que se regenera en cada pedido.
 *
 *  - useAdminTable(formulario) sólo abre formularios de esa lista, nunca un nombre de tabla libre: no es una puerta
 *    genérica a la base. (Lo que protege los datos sigue siendo RLS: la política wyrd_admin_<tabla>.)
 *  - <AdminTable formulario="…"> pinta columnas, estado, vacío, error, páginas y exportar; la página no escribe columnas.
 *
 * Se instala sólo en proyectos nuevos (manifiesto con `adminPanels`), separado de accounts para que los proyectos que ya
 * tienen cuentas no reciban archivos nuevos.
 *
 * Sin backticks ni `${` dentro de los archivos: se escriben con String.raw.
 */

const USE_ADMIN_TABLE = String.raw`import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { ADMIN_FORMS, type AdminColumn, type AdminForm } from './forms';

export type AdminRow = Record<string, unknown>;
export interface AdminSummary { total: number; porEstado: Record<string, number>; estaSemana: number | null }

const PAGE_SIZE = 25;
// shortcut: el resumen y la exportación leen hasta MAX_ROWS filas; subir a un conteo en la base si un sitio pasa de eso.
const MAX_ROWS = 5000;

const TEXT = {
  es: {
    unregistered: 'Este formulario no está registrado en el sitio.',
    preview: 'El panel funciona en el sitio publicado.',
    load: 'No se pudieron cargar los datos. Revisa que tu sesión siga abierta e inténtalo otra vez.',
    save: 'No se pudo guardar el cambio de estado.',
    export: 'No se pudo exportar.',
  },
  en: {
    unregistered: 'This form is not registered on the site.',
    preview: 'The panel works on the published site.',
    load: 'The data could not be loaded. Check that you are still signed in and try again.',
    save: 'The status change could not be saved.',
    export: 'The export failed.',
  },
};

/** El formulario registrado por Wyrd; un nombre que no está en la lista no abre nada. */
export function adminForm(formulario: string): AdminForm | null {
  return Object.prototype.hasOwnProperty.call(ADMIN_FORMS, formulario) ? ADMIN_FORMS[formulario] : null;
}

function selectOf(form: AdminForm): string {
  if (!form.ficha) return '*';
  return '*, ficha:' + form.ficha.table + '!' + form.ficha.column + '(' + form.ficha.columns.join(', ') + ')';
}

/** El valor de una columna en una fila (las de la ficha vienen anidadas en "ficha"). */
export function cellValue(row: AdminRow, col: AdminColumn): unknown {
  if (!col.from) return row[col.name];
  const nested = row[col.from] as Record<string, unknown> | null | undefined;
  return nested ? nested[col.name] : null;
}

/** Texto seguro para una celda de CSV (una celda que empieza con = + - @ sería una fórmula en Excel). */
export function csvCell(value: unknown): string {
  let s = value === null || value === undefined ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

export function useAdminTable(formulario: string) {
  const form = useMemo(() => adminForm(formulario), [formulario]);
  const t = TEXT[form?.lang ?? 'es'];
  const [rows, setRows] = useState<AdminRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<AdminSummary | null>(null);

  const load = useCallback(async () => {
    if (!form) { setError(t.unregistered); setLoading(false); return; }
    const client = supabase;
    if (!client) { setError(t.preview); setLoading(false); return; }
    setLoading(true);
    setError(null);
    let query = client.from(form.table).select(selectOf(form), { count: 'exact' });
    if (form.orderBy) query = query.order(form.orderBy, { ascending: false });
    const { data, error: failed, count } = await query.range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);
    if (failed) { setError(t.load); setRows([]); } else { setRows((data ?? []) as AdminRow[]); setTotal(count ?? 0); }
    setLoading(false);
  }, [form, page, t]);

  /** Cuántos hay por estado y cuántos llegaron esta semana (para una personalización con tarjetas de resumen). */
  const loadSummary = useCallback(async () => {
    const client = supabase;
    if (!form || !client) return;
    const cols = [form.estado?.column, form.orderBy].filter(Boolean).join(', ');
    const { data, error: failed } = await client.from(form.table).select(cols || '*').limit(MAX_ROWS);
    if (failed || !data) return;
    const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const porEstado: Record<string, number> = {};
    let week = 0;
    for (const r of data as AdminRow[]) {
      if (form.estado) { const k = String(r[form.estado.column] ?? ''); porEstado[k] = (porEstado[k] ?? 0) + 1; }
      if (form.orderBy && Date.parse(String(r[form.orderBy])) >= weekAgo) week += 1;
    }
    setSummary({ total: data.length, porEstado, estaSemana: form.orderBy ? week : null });
  }, [form]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { void loadSummary(); }, [loadSummary]);

  /** Cambia el estado de una fila (sólo a un valor de la lista cerrada). true si se guardó. */
  const setEstado = useCallback(async (row: AdminRow, value: string) => {
    const client = supabase;
    const estado = form?.estado;
    if (!form || !client || !estado || !estado.values || !form.key || !estado.values.includes(value)) return false;
    const key = form.key;
    const id = row[key];
    const before = row[estado.column];
    const put = (v: unknown) => setRows((list) => list.map((r) => (r[key] === id ? { ...r, [estado.column]: v } : r)));
    put(value);
    // Con .select() se sabe si de verdad cambió una fila (sin permiso, Postgres no da error: cambia cero filas).
    const { data, error: failed } = await client.from(form.table).update({ [estado.column]: value }).eq(key, id).select(key);
    if (failed || !data || data.length === 0) { put(before); setError(t.save); return false; }
    void loadSummary();
    return true;
  }, [form, loadSummary, t]);

  /** Descarga todo (hasta MAX_ROWS) como CSV que Excel abre con acentos. */
  const exportCsv = useCallback(async () => {
    const client = supabase;
    if (!form || !client) return false;
    let query = client.from(form.table).select(selectOf(form));
    if (form.orderBy) query = query.order(form.orderBy, { ascending: false });
    const { data, error: failed } = await query.limit(MAX_ROWS);
    if (failed || !data) { setError(t.export); return false; }
    const cols: AdminColumn[] = form.estado ? [...form.columns, { name: form.estado.column, label: form.estado.label, type: 'text' }] : form.columns;
    const lines = [cols.map((c) => csvCell(c.label)).join(',')]
      .concat((data as AdminRow[]).map((r) => cols.map((c) => csvCell(cellValue(r, c))).join(',')));
    const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = form.file + '.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  }, [form, t]);

  return {
    form, rows, total, page, pageCount: Math.max(1, Math.ceil(total / PAGE_SIZE)), setPage,
    loading, error, reload: load, summary, setEstado, exportCsv,
  };
}

export default useAdminTable;
`;

const ADMIN_TABLE = String.raw`import type { ReactNode } from 'react';
import { useAdminTable, cellValue, type AdminRow } from './useAdminTable';
import type { AdminColumn } from './forms';

const TEXT = {
  es: {
    loading: 'Cargando…', empty: 'Todavía no hay registros. Cuando alguien envíe el formulario, aparecerá aquí.',
    retry: 'Reintentar', prev: 'Anterior', next: 'Siguiente', page: 'Página', of: 'de', pages: 'Páginas',
    exportCsv: 'Exportar CSV', records: 'registros', yes: 'Sí', no: 'No',
  },
  en: {
    loading: 'Loading…', empty: 'No entries yet. When someone sends the form, it will show up here.',
    retry: 'Try again', prev: 'Previous', next: 'Next', page: 'Page', of: 'of', pages: 'Pages',
    exportCsv: 'Export CSV', records: 'entries', yes: 'Yes', no: 'No',
  },
};
type Text = typeof TEXT.es;

function show(value: unknown, col: AdminColumn, t: Text): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? t.yes : t.no;
  if (/^(timestamp|timestamptz|date)/.test(col.type)) {
    const d = new Date(String(value));
    if (!Number.isNaN(d.getTime())) return col.type === 'date' ? d.toLocaleDateString() : d.toLocaleString();
  }
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

/** La lista de un formulario registrado: tabla en escritorio, tarjetas en celular. Columnas y estados vienen del registro. */
export function AdminTable({ formulario }: { formulario: string }) {
  const { form, rows, total, page, pageCount, setPage, loading, error, reload, setEstado, exportCsv } = useAdminTable(formulario);
  const t = TEXT[form?.lang ?? 'es'];
  if (!form) return <p role="alert" className="text-sm text-foreground">{error}</p>;
  const estado = form.estado;
  const key = (row: AdminRow, i: number) => (form.key ? String(row[form.key]) : String(i));

  const status = (row: AdminRow): ReactNode => {
    if (!estado) return null;
    const current = String(row[estado.column] ?? '');
    if (!estado.values || !form.key) return <span className="text-sm text-foreground">{current || '—'}</span>;
    return (
      <select aria-label={estado.label} value={current} onChange={(e) => void setEstado(row, e.target.value)}
        className="rounded-md border border-border bg-background px-2 py-1 text-sm text-foreground">
        {!estado.values.includes(current) && <option value={current} disabled>{current || '—'}</option>}
        {estado.values.map((v) => <option key={v} value={v}>{v}</option>)}
      </select>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">{total} {t.records}</p>
        <button type="button" onClick={() => void exportCsv()} disabled={total === 0}
          className="rounded-md border border-border px-3 py-1.5 text-sm text-foreground hover:bg-accent disabled:opacity-50">
          {t.exportCsv}
        </button>
      </div>
      {error && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md border border-border p-3 text-sm text-foreground">
          <span>{error}</span>
          <button type="button" onClick={() => void reload()} className="underline underline-offset-2">{t.retry}</button>
        </div>
      )}
      {loading ? (
        <p className="py-10 text-center text-sm text-muted-foreground">{t.loading}</p>
      ) : rows.length === 0 ? (
        !error && <p className="rounded-md border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">{t.empty}</p>
      ) : (
        <>
          <div className="hidden overflow-x-auto rounded-md border border-border md:block">
            <table className="w-full text-left text-sm">
              <thead className="bg-muted text-muted-foreground">
                <tr>
                  {form.columns.map((c) => <th key={(c.from ?? '') + c.name} scope="col" className="px-3 py-2 font-medium">{c.label}</th>)}
                  {estado && <th scope="col" className="px-3 py-2 font-medium">{estado.label}</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((row, i) => (
                  <tr key={key(row, i)} className="align-top">
                    {form.columns.map((c) => (
                      <td key={(c.from ?? '') + c.name} className="max-w-xs whitespace-pre-wrap break-words px-3 py-2 text-foreground">{show(cellValue(row, c), c, t)}</td>
                    ))}
                    {estado && <td className="px-3 py-2">{status(row)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="space-y-3 md:hidden">
            {rows.map((row, i) => (
              <li key={key(row, i)} className="rounded-md border border-border p-4">
                <dl className="space-y-2">
                  {form.columns.map((c) => (
                    <div key={(c.from ?? '') + c.name}>
                      <dt className="text-xs text-muted-foreground">{c.label}</dt>
                      <dd className="whitespace-pre-wrap break-words text-sm text-foreground">{show(cellValue(row, c), c, t)}</dd>
                    </div>
                  ))}
                  {estado && (
                    <div>
                      <dt className="text-xs text-muted-foreground">{estado.label}</dt>
                      <dd className="mt-1">{status(row)}</dd>
                    </div>
                  )}
                </dl>
              </li>
            ))}
          </ul>
          {pageCount > 1 && (
            <nav aria-label={t.pages} className="flex items-center justify-between gap-3 text-sm">
              <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)}
                className="rounded-md border border-border px-3 py-1.5 text-foreground disabled:opacity-50">{t.prev}</button>
              <span className="text-muted-foreground">{t.page} {page + 1} {t.of} {pageCount}</span>
              <button type="button" disabled={page + 1 >= pageCount} onClick={() => setPage(page + 1)}
                className="rounded-md border border-border px-3 py-1.5 text-foreground disabled:opacity-50">{t.next}</button>
            </nav>
          )}
        </>
      )}
    </div>
  );
}

export default AdminTable;
`;

export const ADMIN_PANEL_MODULE = {
  id: 'admin-panel',
  kind: 'admin-panel',
  version: '1.0.0',
  files: [
    { path: 'src/modules/admin-panel/useAdminTable.ts', content: USE_ADMIN_TABLE },
    { path: 'src/modules/admin-panel/AdminTable.tsx', content: ADMIN_TABLE },
  ],
  // Las políticas dependen de las tablas de cada proyecto: las genera Wyrd en <sello>_wyrd_roles_admin.sql (adminPanel.js).
  sql: [],
  contract: {
    what: 'Admin panel for the site forms: <AdminTable formulario="<id>" /> and useAdminTable(formulario) (rows, summary, setEstado, exportCsv).',
    where: 'Wyrd writes one page per registered form in src/pages/admin/. You may change only how that page looks.',
    use: "import { AdminTable } from '@/modules/admin-panel/AdminTable'; or useAdminTable from '@/modules/admin-panel/useAdminTable' for summary cards.",
    whenNot: 'Never read or write a form table with supabase.from(...) in those pages; never edit src/modules/admin-panel/.',
  },
};
