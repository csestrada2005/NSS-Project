/**
 * Módulo "role-panel" — la zona de un rol creado por el dueño (2026-10-26, roles fase 2, entrega 5c).
 *
 * Archivos FIJOS que escribe Wyrd, nunca la IA (mismas reglas que accounts y admin-panel, las vigila server/modules.test.js).
 * Lo que cambia por proyecto es `src/modules/role-panel/roles.ts` (los roles, sus tablas y sus acciones), que Wyrd regenera
 * desde la especificación del rol (src/utils/rolePanel.js).
 *
 *  - Lee las tablas con el cliente de supabase: lo que el rol ve lo decide RLS (las políticas wyrd_<rol>_<tabla>_leer_*).
 *  - NUNCA escribe una tabla: cada botón llama a la función `wyrd_<rol>_<tabla>_<acción>` (rpc), que comprueba el rol, las
 *    columnas y (si el rol sólo ve lo suyo) la propiedad de la fila. Un botón que la especificación no declaró no existe.
 *  - <RolePanelPage rol="…"> pinta una pestaña por tabla; la página del rol sólo lo monta.
 *
 * Se instala con el primer rol que el dueño crea. Sin backticks ni `${` dentro de los archivos: se escriben con String.raw.
 */

const USE_ROLE_TABLE = String.raw`import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { ROLE_PANELS, type RoleTableConfig, type RolePanel } from './roles';

export type RoleRow = Record<string, unknown>;

const PAGE_SIZE = 25;

const TEXT = {
  es: {
    unregistered: 'Esta tabla no está registrada para este rol.',
    preview: 'La zona funciona en el sitio publicado.',
    load: 'No se pudieron cargar los datos. Revisa que tu sesión siga abierta e inténtalo otra vez.',
    save: 'No se pudo guardar el cambio. Puede que no tengas permiso para esa fila.',
  },
  en: {
    unregistered: 'This table is not registered for this role.',
    preview: 'This area works on the published site.',
    load: 'The data could not be loaded. Check that you are still signed in and try again.',
    save: 'The change could not be saved. You may not have permission for that row.',
  },
};

/** El panel registrado por Wyrd para un rol; un nombre que no está en la lista no abre nada. */
export function rolePanel(rol: string): RolePanel | null {
  return Object.prototype.hasOwnProperty.call(ROLE_PANELS, rol) ? ROLE_PANELS[rol] : null;
}

export function useRoleTable(rol: string, tabla: string) {
  const panel = useMemo(() => rolePanel(rol), [rol]);
  const cfg: RoleTableConfig | null = panel && Object.prototype.hasOwnProperty.call(panel.tablas, tabla) ? panel.tablas[tabla] : null;
  const t = TEXT[panel?.lang ?? 'es'];
  const [rows, setRows] = useState<RoleRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!cfg) { setError(t.unregistered); setLoading(false); return; }
    const client = supabase;
    if (!client) { setError(t.preview); setLoading(false); return; }
    setLoading(true);
    setError(null);
    let query = client.from(cfg.table).select('*', { count: 'exact' });
    if (cfg.orderBy) query = query.order(cfg.orderBy, { ascending: false });
    const { data, error: failed, count } = await query.range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);
    if (failed) { setError(t.load); setRows([]); } else { setRows((data ?? []) as RoleRow[]); setTotal(count ?? 0); }
    setLoading(false);
  }, [cfg, page, t]);

  useEffect(() => { void load(); }, [load]);

  /** Llama a la función del rol para esa acción; true si se guardó. Es la ÚNICA forma de escribir. */
  const run = useCallback(async (tipo: string, args: Record<string, unknown>) => {
    const client = supabase;
    if (!cfg || !client) return false;
    const { error: failed } = await client.rpc('wyrd_' + rol + '_' + cfg.table + '_' + tipo, args);
    if (failed) { setError(t.save); return false; }
    setError(null);
    await load();
    return true;
  }, [cfg, load, rol, t]);

  const idOf = (row: RoleRow) => (cfg?.key ? row[cfg.key] : undefined);
  const crear = useCallback((datos: Record<string, unknown>) => (cfg?.crear ? run('crear', { p_datos: datos }) : Promise.resolve(false)), [cfg, run]);
  const editar = useCallback((row: RoleRow, datos: Record<string, unknown>) => (cfg?.editar && cfg.key ? run('editar_campos', { p_id: row[cfg.key], p_datos: datos }) : Promise.resolve(false)), [cfg, run]);
  const setEstado = useCallback((row: RoleRow, value: string) => (cfg?.estado && cfg.key && cfg.estado.values.includes(value) ? run('cambiar_estado', { p_id: row[cfg.key], p_estado: value }) : Promise.resolve(false)), [cfg, run]);
  const borrar = useCallback((row: RoleRow) => (cfg?.borrar && cfg.key ? run('borrar', { p_id: row[cfg.key] }) : Promise.resolve(false)), [cfg, run]);

  return {
    cfg, lang: panel?.lang ?? 'es', rows, total, page, pageCount: Math.max(1, Math.ceil(total / PAGE_SIZE)), setPage,
    loading, error, reload: load, idOf, crear, editar, setEstado, borrar,
  };
}

export default useRoleTable;
`;

const ROLE_TABLE = String.raw`import { useState } from 'react';
import { rolePanel, useRoleTable, type RoleRow } from './useRoleTable';
import type { RoleField } from './roles';

const TEXT = {
  es: {
    loading: 'Cargando…', empty: 'No hay registros todavía.', retry: 'Reintentar', prev: 'Anterior', next: 'Siguiente',
    page: 'Página', of: 'de', pages: 'Páginas', records: 'registros', yes: 'Sí', no: 'No', new: 'Nuevo', edit: 'Editar',
    save: 'Guardar', cancel: 'Cancelar', del: 'Borrar', confirmDel: '¿Borrar este registro? No se puede deshacer.', actions: 'Acciones',
    notFound: 'Este rol no tiene una zona registrada.',
  },
  en: {
    loading: 'Loading…', empty: 'No entries yet.', retry: 'Try again', prev: 'Previous', next: 'Next',
    page: 'Page', of: 'of', pages: 'Pages', records: 'entries', yes: 'Yes', no: 'No', new: 'New', edit: 'Edit',
    save: 'Save', cancel: 'Cancel', del: 'Delete', confirmDel: 'Delete this entry? This cannot be undone.', actions: 'Actions',
    notFound: 'This role has no registered area.',
  },
};

const input = 'w-full rounded-md border border-border bg-background px-2 py-1 text-sm text-foreground';
const button = 'rounded-md border border-border px-3 py-1.5 text-sm text-foreground hover:bg-accent disabled:opacity-50';

function inputType(type: string): string {
  if (/^(date)$/.test(type)) return 'date';
  if (/^(timestamp|timestamptz)/.test(type)) return 'datetime-local';
  if (/^(int|integer|bigint|smallint|numeric|decimal|real|double|float)/.test(type)) return 'number';
  return 'text';
}

function show(value: unknown, type: string, yes: string, no: string): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? yes : no;
  if (/^(timestamp|timestamptz|date)/.test(type)) {
    const d = new Date(String(value));
    if (!Number.isNaN(d.getTime())) return type === 'date' ? d.toLocaleDateString() : d.toLocaleString();
  }
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

/** Los campos de un formulario (nuevo o editar): sólo los que la especificación del rol declaró. */
function Fields({ fields, draft, setDraft }: { fields: RoleField[]; draft: Record<string, string | boolean>; setDraft: (d: Record<string, string | boolean>) => void }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {fields.map((f) => (
        <label key={f.name} className="block text-sm text-foreground">
          <span className="mb-1 block text-xs text-muted-foreground">{f.label}</span>
          {f.type === 'boolean' ? (
            <input type="checkbox" checked={Boolean(draft[f.name])} onChange={(e) => setDraft({ ...draft, [f.name]: e.target.checked })} />
          ) : (
            <input className={input} type={inputType(f.type)} value={String(draft[f.name] ?? '')} onChange={(e) => setDraft({ ...draft, [f.name]: e.target.value })} />
          )}
        </label>
      ))}
    </div>
  );
}

/** Sólo lo que el dueño escribió: un campo vacío no se manda (la base usa su valor por defecto o lo deja como estaba). */
function payload(fields: RoleField[], draft: Record<string, string | boolean>, keepEmpty: boolean): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    const v = draft[f.name];
    if (v === undefined) continue;
    if (v === '') { if (keepEmpty) out[f.name] = null; continue; }
    out[f.name] = inputType(f.type) === 'number' && typeof v === 'string' ? Number(v) : v;
  }
  return out;
}

export function RoleTable({ rol, tabla }: { rol: string; tabla: string }) {
  const { cfg, lang, rows, total, page, pageCount, setPage, loading, error, reload, idOf, crear, editar, setEstado, borrar } = useRoleTable(rol, tabla);
  const t = TEXT[lang];
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<unknown>(null);
  const [confirming, setConfirming] = useState<unknown>(null);
  const [draft, setDraft] = useState<Record<string, string | boolean>>({});
  const [busy, setBusy] = useState(false);
  if (!cfg) return <p role="alert" className="text-sm text-foreground">{error}</p>;
  const estado = cfg.estado;
  const hasActions = Boolean(cfg.editar || cfg.borrar);

  const startEdit = (row: RoleRow) => {
    const d: Record<string, string | boolean> = {};
    for (const f of cfg.editar ?? []) { const v = row[f.name]; d[f.name] = typeof v === 'boolean' ? v : v === null || v === undefined ? '' : String(v); }
    setDraft(d);
    setEditing(idOf(row));
    setCreating(false);
  };
  const submit = async (row: RoleRow | null) => {
    setBusy(true);
    const ok = row ? await editar(row, payload(cfg.editar ?? [], draft, true)) : await crear(payload(cfg.crear ?? [], draft, false));
    setBusy(false);
    if (ok) { setCreating(false); setEditing(null); setDraft({}); }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">{total} {t.records}</p>
        {cfg.crear && !creating && (
          <button type="button" className={button} onClick={() => { setDraft({}); setCreating(true); setEditing(null); }}>{t.new}</button>
        )}
      </div>
      {creating && cfg.crear && (
        <div className="space-y-3 rounded-md border border-border p-4">
          <Fields fields={cfg.crear} draft={draft} setDraft={setDraft} />
          <div className="flex gap-2">
            <button type="button" className={button} disabled={busy} onClick={() => void submit(null)}>{t.save}</button>
            <button type="button" className={button} onClick={() => setCreating(false)}>{t.cancel}</button>
          </div>
        </div>
      )}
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
          <ul className="space-y-3">
            {rows.map((row, i) => {
              const id = idOf(row);
              const isEditing = editing !== null && editing === id && cfg.editar;
              return (
                <li key={id === undefined ? i : String(id)} className="rounded-md border border-border p-4">
                  <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {cfg.columns.map((c) => (
                      <div key={c.name}>
                        <dt className="text-xs text-muted-foreground">{c.label}</dt>
                        <dd className="whitespace-pre-wrap break-words text-sm text-foreground">{show(row[c.name], c.type, t.yes, t.no)}</dd>
                      </div>
                    ))}
                    {estado && (
                      <div>
                        <dt className="text-xs text-muted-foreground">{estado.label}</dt>
                        <dd>
                          <select aria-label={estado.label} value={String(row[estado.column] ?? '')} className={input}
                            onChange={(e) => void setEstado(row, e.target.value)}>
                            {!estado.values.includes(String(row[estado.column] ?? '')) && <option value={String(row[estado.column] ?? '')} disabled>{String(row[estado.column] ?? '—') || '—'}</option>}
                            {estado.values.map((v) => <option key={v} value={v}>{v}</option>)}
                          </select>
                        </dd>
                      </div>
                    )}
                  </dl>
                  {isEditing && cfg.editar && (
                    <div className="mt-3 space-y-3 border-t border-border pt-3">
                      <Fields fields={cfg.editar} draft={draft} setDraft={setDraft} />
                      <div className="flex gap-2">
                        <button type="button" className={button} disabled={busy} onClick={() => void submit(row)}>{t.save}</button>
                        <button type="button" className={button} onClick={() => setEditing(null)}>{t.cancel}</button>
                      </div>
                    </div>
                  )}
                  {hasActions && !isEditing && (
                    <div className="mt-3 flex gap-2" aria-label={t.actions}>
                      {cfg.editar && <button type="button" className={button} onClick={() => startEdit(row)}>{t.edit}</button>}
                      {cfg.borrar && confirming !== id && <button type="button" className={button} onClick={() => setConfirming(id)}>{t.del}</button>}
                      {cfg.borrar && confirming === id && (
                        <>
                          <span className="self-center text-sm text-foreground">{t.confirmDel}</span>
                          <button type="button" className={button} onClick={() => { setConfirming(null); void borrar(row); }}>{t.del}</button>
                          <button type="button" className={button} onClick={() => setConfirming(null)}>{t.cancel}</button>
                        </>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          {pageCount > 1 && (
            <nav aria-label={t.pages} className="flex items-center justify-between gap-3 text-sm">
              <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)} className={button}>{t.prev}</button>
              <span className="text-muted-foreground">{t.page} {page + 1} {t.of} {pageCount}</span>
              <button type="button" disabled={page + 1 >= pageCount} onClick={() => setPage(page + 1)} className={button}>{t.next}</button>
            </nav>
          )}
        </>
      )}
    </div>
  );
}

/** La zona completa de un rol: título y una pestaña por tabla. */
export function RolePanelPage({ rol }: { rol: string }) {
  const panel = rolePanel(rol);
  const names = panel ? Object.keys(panel.tablas) : [];
  const [current, setCurrent] = useState(names[0] ?? '');
  if (!panel) return <p role="alert" className="p-8 text-center text-sm text-foreground">{TEXT.es.notFound}</p>;
  return (
    <section className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="mb-6 text-2xl font-semibold text-foreground">{panel.nombre}</h1>
      {names.length > 1 && (
        <div role="tablist" className="mb-6 flex flex-wrap gap-2">
          {names.map((n) => (
            <button key={n} type="button" role="tab" aria-selected={n === current} onClick={() => setCurrent(n)}
              className={'rounded-md border border-border px-3 py-1.5 text-sm ' + (n === current ? 'bg-accent text-foreground' : 'text-muted-foreground hover:bg-accent')}>
              {panel.tablas[n].title}
            </button>
          ))}
        </div>
      )}
      {current && <RoleTable key={current} rol={rol} tabla={current} />}
    </section>
  );
}

export default RolePanelPage;
`;

export const ROLE_PANEL_MODULE = {
  id: 'role-panel',
  kind: 'role-panel',
  version: '1.0.0',
  files: [
    { path: 'src/modules/role-panel/useRoleTable.ts', content: USE_ROLE_TABLE },
    { path: 'src/modules/role-panel/RoleTable.tsx', content: ROLE_TABLE },
  ],
  // Las políticas y funciones de cada rol las genera Wyrd en <sello>_wyrd_roles_<rol>.sql (roleSpec.js / roleRequest.js).
  sql: [],
  contract: {
    what: 'The area of a role the owner created: <RolePanelPage rol="<id>" /> shows its tables and runs only the actions that role was given.',
    where: 'Wyrd writes one page per role in src/pages/roles/ and mounts it at /<role-id> behind the role guard. You may change only how that page looks.',
    use: "import { RolePanelPage } from '@/modules/role-panel/RoleTable'; the page only renders <RolePanelPage rol=\"<id>\" />.",
    whenNot: 'Never read or write those tables with supabase.from(...) in role pages; never edit src/modules/role-panel/.',
  },
};
