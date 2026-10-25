import { useState, useEffect } from 'react';
import { ChevronRight } from 'lucide-react';
import { Working } from '../Working';
import { SupabaseService } from '@/services/SupabaseService';
import { projectDBService } from '@/services/ProjectDBService';
import { useForgeLang } from '@/i18n/forge/useForgeLang';

interface Column {
  table_name: string;
  column_name: string;
  data_type: string;
  is_nullable: string;
}

interface TableGroup {
  name: string;
  columns: Column[];
}

type RowsState = { loading: boolean; rows?: Record<string, unknown>[]; truncated?: boolean; error?: boolean };

const cell = (v: unknown) => {
  if (v === null || v === undefined) return 'null';
  const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  return s.length > 80 ? s.slice(0, 80) + '…' : s;
};

interface SchemaViewerProps {
  projectId?: string | null;
}

export function SchemaViewer({ projectId }: SchemaViewerProps = {}) {
  const resolvedProjectId = projectId ?? sessionStorage.getItem('forge_project_id');
  const [tables, setTables] = useState<TableGroup[]>([]);
  const { t } = useForgeLang();
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [search, setSearch] = useState('');
  const [rowsOf, setRowsOf] = useState<Record<string, RowsState | undefined>>({});

  useEffect(() => {
    const load = async () => {
      setIsLoading(true);
      try {
        let columns: Column[] = [];

        if (resolvedProjectId) {
          // Use project-scoped DB via server API
          const { data, error: qError } = await projectDBService.getSchema(resolvedProjectId);
          if (qError) throw new Error(String(qError));
          columns = Array.isArray(data) ? data : [];
        } else {
          // Fall back to main Supabase client
          const supabase = SupabaseService.getInstance().client;
          const { data, error: qError } = await supabase
            .from('information_schema.columns')
            .select('table_name, column_name, data_type, is_nullable')
            .eq('table_schema', 'public')
            .order('table_name')
            .order('ordinal_position');

          if (qError) {
            if (qError.message?.includes('permission') || qError.code === '42501') {
              setError(t('schema.needKey'));
            } else {
              setError(qError.message);
            }
            return;
          }
          columns = data ?? [];
        }

        // Group by table
        const grouped: Record<string, Column[]> = {};
        for (const col of columns) {
          if (!grouped[col.table_name]) grouped[col.table_name] = [];
          grouped[col.table_name].push(col);
        }
        setTables(Object.entries(grouped).map(([name, cols]) => ({ name, columns: cols })));
      } catch (e: any) {
        setError(e.message ?? t('studio.runtime.unknown'));
      } finally {
        setIsLoading(false);
      }
    };
    load();
  }, [resolvedProjectId]);

  const toggleRows = async (name: string) => {
    if (rowsOf[name]) { setRowsOf(prev => ({ ...prev, [name]: undefined })); return; }
    if (!resolvedProjectId) return;
    setRowsOf(prev => ({ ...prev, [name]: { loading: true } }));
    try {
      const { data, error: rError } = await projectDBService.getRows(resolvedProjectId, name);
      setRowsOf(prev => ({ ...prev, [name]: rError || !data ? { loading: false, error: true } : { loading: false, rows: data.rows, truncated: data.truncated } }));
    } catch {
      setRowsOf(prev => ({ ...prev, [name]: { loading: false, error: true } }));
    }
  };

  const filtered = tables.filter(tbl => tbl.name.toLowerCase().includes(search.toLowerCase()));

  if (isLoading) {
    return <div className="flex items-center justify-center py-10"><Working label={t('schema.loading')} /></div>;
  }

  if (error) {
    return (
      <div className="bg-amber-900/20 border border-amber-700/40 rounded-xl p-4 text-sm text-amber-300">
        {error}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <input
        type="text"
        placeholder={t('schema.search')}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className="w-full bg-neutral-800 border border-neutral-700 rounded-lg px-3 py-2 text-sm text-neutral-200 focus:outline-none focus:border-primary placeholder-neutral-500"
      />

      <div className="space-y-1">
        {filtered.map((table) => (
          <div key={table.name} className="border border-neutral-700 rounded-lg overflow-hidden">
            <button
              onClick={() => setExpanded(prev => ({ ...prev, [table.name]: !prev[table.name] }))}
              className="w-full flex items-center justify-between px-4 py-2.5 bg-neutral-800/50 hover:bg-neutral-800 text-left transition-colors"
              aria-expanded={!!expanded[table.name]}
            >
              <div className="flex items-center gap-2">
                <ChevronRight
                  size={14}
                  className={`text-neutral-400 transition-transform ${expanded[table.name] ? 'rotate-90' : ''}`}
                />
                <span className="text-sm font-medium text-neutral-200 font-mono">{table.name}</span>
              </div>
              <span className="text-xs bg-neutral-700 text-neutral-400 px-2 py-0.5 rounded-full">
                {t('schema.cols', { count: table.columns.length })}
              </span>
            </button>

            {expanded[table.name] && (
              <div className="px-4 py-2 space-y-1.5 bg-neutral-900/30">
                {table.columns.map((col) => (
                  <div key={col.column_name} className="flex items-center gap-3">
                    <div
                      className={`w-2 h-2 rounded-full shrink-0 ${col.is_nullable === 'YES' ? 'bg-emerald-500' : 'bg-neutral-600'}`}
                      title={col.is_nullable === 'YES' ? t('schema.nullable') : t('schema.notNull')}
                    />
                    <span className="text-sm text-neutral-200 font-mono">{col.column_name}</span>
                    <span className="text-xs text-neutral-500 ml-auto">{col.data_type}</span>
                  </div>
                ))}
                {resolvedProjectId && (
                  <button
                    onClick={() => toggleRows(table.name)}
                    className="mt-2 text-xs text-primary hover:underline"
                  >
                    {rowsOf[table.name] ? t('schema.hideRows') : t('schema.viewRows')}
                  </button>
                )}
                {rowsOf[table.name] && (() => {
                  const st = rowsOf[table.name]!;
                  if (st.loading) return <p className="text-xs text-neutral-500 pt-1">{t('schema.rowsLoading')}</p>;
                  if (st.error) return <p role="alert" className="text-xs text-amber-300 pt-1">{t('schema.rowsError')}</p>;
                  if (!st.rows || st.rows.length === 0) return <p className="text-xs text-neutral-500 pt-1">{t('schema.rowsEmpty')}</p>;
                  const cols = table.columns.map(c => c.column_name);
                  return (
                    <div className="pt-1">
                      <div className="overflow-x-auto border border-neutral-700 rounded-lg">
                        <table className="text-xs font-mono text-neutral-200 w-full">
                          <thead>
                            <tr className="bg-neutral-800/60 text-neutral-400">
                              {cols.map(c => <th key={c} className="text-left px-2 py-1 font-medium whitespace-nowrap">{c}</th>)}
                            </tr>
                          </thead>
                          <tbody>
                            {st.rows.map((r, i) => (
                              <tr key={i} className="border-t border-neutral-800">
                                {cols.map(c => <td key={c} className="px-2 py-1 whitespace-nowrap">{cell(r[c])}</td>)}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      {st.truncated && <p className="text-xs text-neutral-500 pt-1">{t('schema.rowsMore', { count: st.rows.length })}</p>}
                    </div>
                  );
                })()}
              </div>
            )}
          </div>
        ))}
        {filtered.length === 0 && (
          <p className="text-center text-neutral-500 text-sm py-6">{t('schema.empty')}</p>
        )}
      </div>
    </div>
  );
}
