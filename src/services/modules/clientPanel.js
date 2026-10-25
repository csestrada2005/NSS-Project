/**
 * Módulo "client-panel" — panel de cliente automático (2026-10-25, diseño de Samuel «Panel de cliente automático»,
 * bloques C1–C3). Gemelo de admin-panel: archivos FIJOS que escribe Wyrd, nunca la IA (los vigila server/modules.test.js).
 * Lo único que cambia por proyecto es `src/modules/client-panel/forms.ts`, que genera Wyrd (src/utils/clientPanel.js).
 *
 *  - useMisRegistros(formulario) sólo abre formularios de esa lista; lo que protege los datos es RLS: la política
 *    wyrd_cliente_<tabla>_leer_propias (la clienta sólo lee SUS filas).
 *  - Cancelar no es un UPDATE: es una función del servidor (wyrd_cancelar_<tabla>) que comprueba que la fila sea de quien la
 *    pide. La clienta nunca recibe UPDATE ni DELETE sobre la tabla.
 *  - La confirmación de cancelar es en la propia tarjeta (nunca window.confirm).
 *
 * Sin backticks ni `${` dentro de los archivos: se escriben con String.raw.
 */

const USE_MIS_REGISTROS = String.raw`import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { CLIENT_FORMS, type ClientForm } from './forms';

export type MiRow = Record<string, unknown>;

// shortcut: una clienta tiene pocas filas; se leen hasta MAX_ROWS sin paginar. Subir a páginas si un negocio llega a más.
const MAX_ROWS = 200;

const TEXT = {
  es: {
    unregistered: 'Este formulario no está registrado en el sitio.',
    preview: 'El panel funciona en el sitio publicado.',
    load: 'No se pudieron cargar tus datos. Revisa que tu sesión siga abierta e inténtalo otra vez.',
    cancel: 'No se pudo cancelar. Inténtalo de nuevo.',
  },
  en: {
    unregistered: 'This form is not registered on the site.',
    preview: 'The panel works on the published site.',
    load: 'Your data could not be loaded. Check that you are still signed in and try again.',
    cancel: 'It could not be cancelled. Please try again.',
  },
};

/** El formulario registrado por Wyrd; un nombre que no está en la lista no abre nada. */
export function clientForm(formulario: string): ClientForm | null {
  return Object.prototype.hasOwnProperty.call(CLIENT_FORMS, formulario) ? CLIENT_FORMS[formulario] : null;
}

/** Hoy como AAAA-MM-DD en la zona de la clienta (el servidor vuelve a comprobarlo). */
const today = () => new Date().toLocaleDateString('en-CA');

export function useMisRegistros(formulario: string) {
  const form = useMemo(() => clientForm(formulario), [formulario]);
  const t = TEXT[form?.lang ?? 'es'];
  const [rows, setRows] = useState<MiRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [correo, setCorreo] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!form) { setError(t.unregistered); setLoading(false); return; }
    const client = supabase;
    if (!client) { setError(t.preview); setLoading(false); return; }
    setLoading(true);
    setError(null);
    // Adopta lo que se guardó con su correo ya confirmado antes de tener cuenta. Si falla, se lee igual.
    if (form.link) await client.rpc('wyrd_vincular_cuenta').then(() => undefined, () => undefined);
    let query = client.from(form.table).select('*');
    if (form.orderBy) query = query.order(form.orderBy, { ascending: false });
    const { data, error: failed } = await query.limit(MAX_ROWS);
    if (failed) { setError(t.load); setRows([]); } else setRows((data ?? []) as MiRow[]);
    setLoading(false);
  }, [form, t]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    void supabase?.auth.getUser().then(({ data }) => setCorreo(data.user?.email ?? null));
  }, []);

  /** ¿Se puede cancelar esta fila? (el servidor lo vuelve a comprobar: esto sólo decide si se muestra el botón). */
  const canCancel = useCallback((row: MiRow) => {
    const c = form?.cancel;
    if (!form || !c || !form.key || !form.estado) return false;
    if (!c.states.includes(String(row[form.estado.column] ?? ''))) return false;
    const day = c.dateColumn ? String(row[c.dateColumn] ?? '').slice(0, 10) : '';
    return !day || day >= today();
  }, [form]);

  /** Cancela una fila con la función del servidor. true si se canceló. */
  const cancel = useCallback(async (row: MiRow) => {
    const client = supabase;
    const c = form?.cancel;
    if (!form || !client || !c || !form.key || !canCancel(row)) return false;
    const id = String(row[form.key]);
    setCancelling(id);
    setError(null);
    const { error: failed } = await client.rpc(c.fn, { [c.param]: row[form.key] });
    setCancelling(null);
    if (failed) { setError(failed.code === 'P0001' || failed.code === 'P0002' ? failed.message : t.cancel); return false; }
    await load();
    return true;
  }, [form, canCancel, load, t]);

  return { form, rows, loading, error, correo, cancelling, reload: load, canCancel, cancel };
}

export default useMisRegistros;
`;

const MIS_REGISTROS = String.raw`import { useState } from 'react';
import { useMisRegistros, type MiRow } from './useMisRegistros';
import type { ClientColumn } from './forms';

const TEXT = {
  es: {
    loading: 'Cargando…', retry: 'Reintentar', signedIn: 'Sesión iniciada como',
    cancel: 'Cancelar', sure: '¿Seguro que quieres cancelar?', yes: 'Sí, cancelar', no: 'No', working: 'Cancelando…',
    yesBool: 'Sí', noBool: 'No',
  },
  en: {
    loading: 'Loading…', retry: 'Try again', signedIn: 'Signed in as',
    cancel: 'Cancel', sure: 'Are you sure you want to cancel?', yes: 'Yes, cancel', no: 'No', working: 'Cancelling…',
    yesBool: 'Yes', noBool: 'No',
  },
};
type Text = typeof TEXT.es;

function show(value: unknown, col: ClientColumn, t: Text): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? t.yesBool : t.noBool;
  if (/^(timestamp|timestamptz|date)/.test(col.type)) {
    const d = new Date(String(value));
    if (!Number.isNaN(d.getTime())) return col.type === 'date' ? new Date(d.getTime() + d.getTimezoneOffset() * 60000).toLocaleDateString() : d.toLocaleString();
  }
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

/** Las filas de la clienta registrada para un formulario, en tarjetas, con sus colores y letras del tema del sitio. */
export function MisRegistros({ formulario }: { formulario: string }) {
  const { form, rows, loading, error, correo, cancelling, reload, canCancel, cancel } = useMisRegistros(formulario);
  const [asking, setAsking] = useState<string | null>(null);
  const t = TEXT[form?.lang ?? 'es'];
  if (!form) return <p role="alert" className="text-sm text-foreground">{error}</p>;
  const estado = form.estado;
  const idOf = (row: MiRow, i: number) => (form.key ? String(row[form.key]) : String(i));

  return (
    <div className="space-y-4">
      {correo && <p className="text-sm text-muted-foreground">{t.signedIn} {correo}</p>}
      {error && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md border border-border p-3 text-sm text-foreground">
          <span>{error}</span>
          <button type="button" onClick={() => void reload()} className="underline underline-offset-2">{t.retry}</button>
        </div>
      )}
      {loading ? (
        <p className="py-10 text-center text-sm text-muted-foreground">{t.loading}</p>
      ) : rows.length === 0 ? (
        !error && <p className="rounded-md border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">{form.empty}</p>
      ) : (
        <ul className="space-y-3">
          {rows.map((row, i) => {
            const id = idOf(row, i);
            return (
              <li key={id} className="rounded-md border border-border bg-card p-4">
                <dl className="grid gap-3 sm:grid-cols-2">
                  {form.columns.map((c) => (
                    <div key={c.name}>
                      <dt className="text-xs text-muted-foreground">{c.label}</dt>
                      <dd className="whitespace-pre-wrap break-words text-sm text-foreground">{show(row[c.name], c, t)}</dd>
                    </div>
                  ))}
                  {estado && (
                    <div>
                      <dt className="text-xs text-muted-foreground">{estado.label}</dt>
                      <dd className="text-sm font-medium text-foreground">{String(row[estado.column] ?? '—')}</dd>
                    </div>
                  )}
                </dl>
                {canCancel(row) && (
                  <div className="mt-4 flex flex-wrap items-center gap-3">
                    {asking === id ? (
                      <>
                        <span className="text-sm text-foreground">{t.sure}</span>
                        <button type="button" disabled={cancelling === id}
                          onClick={() => { void cancel(row).then(() => setAsking(null)); }}
                          className="rounded-md border border-border px-3 py-1.5 text-sm text-foreground hover:bg-accent disabled:opacity-50">
                          {cancelling === id ? t.working : t.yes}
                        </button>
                        <button type="button" disabled={cancelling === id} onClick={() => setAsking(null)}
                          className="rounded-md px-3 py-1.5 text-sm text-muted-foreground underline underline-offset-2">{t.no}</button>
                      </>
                    ) : (
                      <button type="button" onClick={() => setAsking(id)}
                        className="rounded-md border border-border px-3 py-1.5 text-sm text-foreground hover:bg-accent">{t.cancel}</button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export default MisRegistros;
`;

export const CLIENT_PANEL_MODULE = {
  id: 'client-panel',
  kind: 'client-panel',
  version: '1.1.0',
  files: [
    { path: 'src/modules/client-panel/useMisRegistros.ts', content: USE_MIS_REGISTROS },
    { path: 'src/modules/client-panel/MisRegistros.tsx', content: MIS_REGISTROS },
  ],
  // Las políticas y la función de cancelar dependen de las tablas de cada proyecto: las genera Wyrd en <sello>_wyrd_roles_cliente*.sql.
  sql: [],
  contract: {
    what: 'Client panel for the site forms: <MisRegistros formulario="<id>" /> shows only the signed-in client\'s own rows and lets her cancel them.',
    where: 'Wyrd writes one page per registered form in src/pages/cliente/. You may change only how that page looks.',
    use: "import { MisRegistros } from '@/modules/client-panel/MisRegistros'; or useMisRegistros from '@/modules/client-panel/useMisRegistros' for a custom layout.",
    whenNot: 'Never read or write a form table with supabase.from(...) in those pages; never edit src/modules/client-panel/.',
  },
};
