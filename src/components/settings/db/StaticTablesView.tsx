import { useCallback, useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { Working } from '../Working';
import { projectDBService } from '@/services/ProjectDBService';
import { platformService } from '@/services/PlatformService';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import { wyrdToast as toast } from '@/utils/wyrdToast';
import { wyrdConfirm } from '@/components/ui/wyrdDialog';

type Access = 'catalog' | 'inbox' | 'private' | 'user' | 'members';
interface Column { name: string; type: string; nullable: boolean }
type AdminLevel = 'none' | 'read' | 'manage';
const LEVELS: AdminLevel[] = ['none', 'read', 'manage'];
interface Table { name: string; access: Access; admin: AdminLevel; columns: Column[] }
type Row = Record<string, unknown>;
type RowsState = { loading: boolean; rows?: Row[]; truncated?: boolean; error?: boolean };

const HIDDEN = new Set(['id', 'created_at']);                 // existen, pero no estorban: se ven solo los datos
const INTEGER = new Set(['integer', 'bigint', 'smallint']);
const EDITABLE = new Set(['text', 'character varying', 'integer', 'bigint', 'smallint', 'numeric', 'boolean', 'date', 'timestamp with time zone', 'jsonb', 'uuid']);

const show = (v: unknown) => (v === null || v === undefined ? null : typeof v === 'object' ? JSON.stringify(v) : String(v));

/** Lo que el usuario escribió → el valor que viaja al servidor (que vuelve a validarlo). { error: true } = ni se envía. */
export function toPayload(raw: string, col: Column): { value: unknown } | { error: true } {
  const text = raw.trim();
  const empty = text === '';
  if (col.type === 'text' || col.type === 'character varying') return { value: empty && col.nullable ? null : raw };
  if (empty) return col.nullable ? { value: null } : { error: true };
  if (INTEGER.has(col.type)) { const n = Number(text); return Number.isSafeInteger(n) ? { value: n } : { error: true }; }
  if (col.type === 'numeric') { const n = text.replace(',', '.'); return /^-?\d+(\.\d+)?$/.test(n) ? { value: n } : { error: true }; }
  if (col.type === 'jsonb') { try { return { value: JSON.parse(text) }; } catch { return { error: true }; } }
  return { value: text };
}

/**
 * Ajustes → Base de datos → Tablas de un sitio importado (B, 2026-11-14): solo las FILAS, como una hoja de cálculo.
 * Un clic en un valor lo cambia (catálogo y privada); un buzón es de solo lectura: son envíos de visitantes.
 */
export function StaticTablesView({ projectId }: { projectId: string | null }) {
  const { t } = useForgeLang();
  const [tables, setTables] = useState<Table[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [rowsOf, setRowsOf] = useState<Record<string, RowsState | undefined>>({});
  const [reloadKey, setReloadKey] = useState(0);
  const [emails, setEmails] = useState<Record<string, string | null>>({});   // D3: de quién es cada fila de una tabla «user»

  useEffect(() => {
    const onChange = () => { setRowsOf({}); setReloadKey((n) => n + 1); };      // el chat creó o amplió tablas
    window.addEventListener('wyrd:site-db-changed', onChange);
    return () => window.removeEventListener('wyrd:site-db-changed', onChange);
  }, []);

  const loadRows = useCallback(async (name: string) => {
    if (!projectId) return;
    setRowsOf((p) => ({ ...p, [name]: { loading: true } }));
    try {
      const { data, error } = await projectDBService.getRows(projectId, name);
      setRowsOf((p) => ({ ...p, [name]: error || !data ? { loading: false, error: true } : { loading: false, rows: data.rows, truncated: data.truncated } }));
      const ids = [...new Set((data?.rows ?? []).map((r) => r.user_id).filter((x): x is string => typeof x === 'string'))].slice(0, 50);
      if (ids.length) void platformService.staticAuthEmails(projectId, ids).then((m) => setEmails((prev) => ({ ...prev, ...m })));
    } catch {
      setRowsOf((p) => ({ ...p, [name]: { loading: false, error: true } }));
    }
  }, [projectId]);

  useEffect(() => {
    if (!projectId) return;
    let alive = true;
    (async () => {
      try {
        const [schema, modes] = await Promise.all([projectDBService.getSchema(projectId), platformService.staticDbTables(projectId)]);
        if (schema.error) throw new Error('schema');
        const access = new Map((modes ?? []).map((m) => [m.name, m.access]));
        const admin = new Map((modes ?? []).map((m) => [m.name, m.admin ?? 'none']));
        const byName = new Map<string, Table>();
        for (const c of Array.isArray(schema.data) ? schema.data : []) {
          if (String(c.table_name).startsWith('wyrd_')) continue;   // las tablas del servidor (roles) no se muestran
          const tb: Table = byName.get(c.table_name) ?? { name: c.table_name, access: access.get(c.table_name) ?? 'private', admin: admin.get(c.table_name) ?? 'none', columns: [] };
          tb.columns.push({ name: c.column_name, type: c.data_type, nullable: c.is_nullable === 'YES' });
          byName.set(c.table_name, tb);
        }
        if (!alive) return;
        const list = [...byName.values()];
        setTables(list);
        setFailed(false);
        if (list.length === 1) { setOpen({ [list[0].name]: true }); void loadRows(list[0].name); }   // una sola tabla: ya abierta
      } catch {
        if (alive) setFailed(true);
      }
    })();
    return () => { alive = false; };
  }, [projectId, reloadKey, loadRows]);

  const toggle = (name: string) => {
    const next = !open[name];
    setOpen((p) => ({ ...p, [name]: next }));
    if (next && !rowsOf[name]) void loadRows(name);
  };

  // D4: el dueño cambia lo que pueden hacer los administradores en una tabla; al SUBIR pide confirmación, bajar es inmediato.
  const setAdminLevel = async (table: Table, level: AdminLevel) => {
    if (!projectId || level === table.admin) return;
    if (LEVELS.indexOf(level) > LEVELS.indexOf(table.admin) && !(await wyrdConfirm({ message: t('staticDb.adminRaiseConfirm', { table: table.name, what: t(level === 'read' ? 'staticDb.adminRaiseRead' : 'staticDb.adminRaiseManage') }) }))) return;
    const confirmed = await platformService.staticDbSetAdminAccess(projectId, table.name, level);
    if (confirmed === null) { toast.error(t('staticDb.adminFailed')); return; }
    setTables((list) => (list ? list.map((x) => (x.name === table.name ? { ...x, admin: confirmed } : x)) : list));
  };

  const save = async (table: Table, row: Row, col: Column, value: unknown): Promise<boolean> => {
    if (!projectId) return false;
    const r = await platformService.staticDbUpdateCell(projectId, { table: table.name, id: String(row.id), column: col.name, value });
    if (!r.ok) {
      toast.error(r.code === 'INVALID_VALUE' ? t('staticDb.cellInvalid', { type: col.type }) : r.code === 'NO_ROW' ? t('staticDb.cellGone') : r.code === 'READ_ONLY' ? t('staticDb.inboxReadOnly') : t('staticDb.cellFailed'));
      return false;
    }
    setRowsOf((p) => {
      const cur = p[table.name];
      if (!cur?.rows) return p;
      return { ...p, [table.name]: { ...cur, rows: cur.rows.map((x) => (x.id === row.id ? { ...x, [col.name]: value } : x)) } };
    });
    toast.success(t('staticDb.cellSaved'));
    return true;
  };

  if (failed) return <p className="text-sm text-muted-foreground">{t('schema.rowsError')}</p>;
  if (!tables) return <div className="flex items-center justify-center py-10"><Working label={t('schema.loading')} /></div>;
  if (tables.length === 0) return <p className="text-center text-muted-foreground text-sm py-6">{t('schema.empty')}</p>;

  return (
    <div className="space-y-2">
      {tables.map((tb) => {
        const st = rowsOf[tb.name];
        const cols = tb.columns.filter((c) => !HIDDEN.has(c.name));
        const editable = tb.access !== 'inbox' && tb.access !== 'user';   // un buzón y las filas de cada usuario se ven, no se editan
        return (
          <div key={tb.name} className="border border-border bg-card overflow-hidden">
            <button type="button" onClick={() => toggle(tb.name)} aria-expanded={!!open[tb.name]} className="w-full flex items-center justify-between px-4 py-3 hover:bg-accent/60 text-left transition-colors">
              <span className="flex items-center gap-2">
                <ChevronRight size={14} className={`text-muted-foreground transition-transform ${open[tb.name] ? 'rotate-90' : ''}`} />
                <span className="text-sm font-medium text-foreground font-mono">{tb.name}</span>
              </span>
              <span className="text-[11px] border border-border bg-muted/60 text-muted-foreground px-2 py-0.5" title={t(`schema.accessHint.${tb.access}`)}>{t(`schema.access.${tb.access}`)}</span>
            </button>
            {open[tb.name] && (
              <div className="border-t border-border">
                <div className="px-4 py-3 space-y-2">
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    {t('staticDb.adminLabel')}
                    <select value={tb.admin} onChange={(e) => void setAdminLevel(tb, e.target.value as AdminLevel)} aria-label={`${t('staticDb.adminLabel')} ${tb.name}`} className="bg-muted border border-border px-2 py-1 text-xs text-foreground">
                      {LEVELS.map((l) => <option key={l} value={l}>{t(`staticDb.admin.${l}`)}</option>)}
                    </select>
                  </label>
                  {st?.loading && <p className="text-xs text-muted-foreground">{t('schema.rowsLoading')}</p>}
                  {st?.error && <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">{t('schema.rowsError')}</p>}
                  {st?.rows && st.rows.length === 0 && <p className="text-xs text-muted-foreground">{t('schema.rowsEmpty')}</p>}
                  {st?.rows && st.rows.length > 0 && (
                    <p className="text-xs text-muted-foreground">{editable ? t('staticDb.editHint') : tb.access === 'user' ? t('staticDb.userReadOnly') : t('staticDb.inboxReadOnly')}</p>
                  )}
                </div>
                {st?.rows && st.rows.length > 0 && (
                  <>
                    <div className="overflow-x-auto border-t border-border">
                      <table className="text-xs font-mono text-foreground w-full">
                        <thead>
                          <tr className="bg-muted/60 text-muted-foreground">
                            {cols.map((c) => <th key={c.name} className="text-left px-3 py-2 font-medium whitespace-nowrap">{c.name === 'user_id' ? t('staticDb.rowOwner') : c.name}</th>)}
                          </tr>
                        </thead>
                        <tbody>
                          {st.rows.map((row) => (
                            <tr key={String(row.id)} className="border-t border-border">
                              {cols.map((c) => (
                                <td key={c.name} className="px-3 py-1.5 whitespace-nowrap max-w-[260px]">
                                  <Cell value={c.name === 'user_id' && typeof row[c.name] === 'string' ? (emails[row[c.name] as string] ?? row[c.name]) : row[c.name]} col={c} editable={editable && EDITABLE.has(c.type)} onSave={(v) => save(tb, row, c, v)} />
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {st.truncated && <p className="px-4 py-2 border-t border-border text-xs text-muted-foreground">{t('schema.rowsMore', { count: st.rows.length })}</p>}
                  </>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Un valor; con un clic (si se puede editar) se vuelve campo. Enter o salir lo guardan, Escape lo cancela. */
function Cell({ value, col, editable, onSave }: { value: unknown; col: Column; editable: boolean; onSave: (v: unknown) => Promise<boolean> }) {
  const { t } = useForgeLang();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const shown = show(value);

  const commit = async (raw: string) => {
    setEditing(false);
    if (raw === (shown ?? '')) return;                                // sin cambios: no se envía nada
    const p = toPayload(raw, col);
    if ('error' in p) { toast.error(t('staticDb.cellInvalid', { type: col.type })); return; }
    setSaving(true);
    await onSave(p.value);
    setSaving(false);
  };

  if (editing && col.type === 'boolean') {
    return (
      <select autoFocus defaultValue={String(value ?? '')} aria-label={col.name} className="bg-background border border-primary rounded px-1 py-0.5 text-xs"
        onChange={(e) => { setEditing(false); setSaving(true); void onSave(e.target.value === '' ? null : e.target.value === 'true').finally(() => setSaving(false)); }}
        onBlur={() => setEditing(false)}>
        <option value="true">true</option><option value="false">false</option>{col.nullable && <option value="">null</option>}
      </select>
    );
  }
  if (editing) {
    return (
      <input autoFocus value={draft} aria-label={col.name} onChange={(e) => setDraft(e.target.value)}
        onBlur={() => void commit(draft)}
        onKeyDown={(e) => { if (e.key === 'Enter') void commit(draft); if (e.key === 'Escape') setEditing(false); }}
        className="w-full min-w-[8rem] bg-background border border-primary rounded px-1 py-0.5 text-xs font-mono text-foreground" />
    );
  }
  const body = shown === null ? <span className="text-muted-foreground">null</span> : <span className="truncate block">{shown.length > 80 ? `${shown.slice(0, 80)}…` : shown}</span>;
  if (!editable) return body;
  return (
    <button type="button" onClick={() => { setDraft(shown ?? ''); setEditing(true); }} disabled={saving} title={shown ?? ''}
      className={`w-full text-left rounded px-1 py-0.5 hover:bg-accent focus:outline-none focus:ring-1 focus:ring-primary ${saving ? 'opacity-50' : ''}`}>
      {body}
    </button>
  );
}
