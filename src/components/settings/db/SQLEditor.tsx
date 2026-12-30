import { useState, useEffect, useRef } from 'react';
import Editor, { type Monaco } from '@monaco-editor/react';
import { Play, Trash2, History } from 'lucide-react';
import LoadingSquares from '../../brand/LoadingSquares';
import { projectDBService } from '@/services/ProjectDBService';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import { useBusy } from '@/utils/busyRegistry';
import { Button } from '@/components/ui/button';
import { applyWyrdTheme, WYRD_MONACO_THEME } from './monacoTheme';

const HISTORY_KEY = 'forge_sql_history';

function loadHistory(): string[] {
  try {
    return JSON.parse(localStorage.getItem(HISTORY_KEY) ?? '[]');
  } catch {
    return [];
  }
}

function saveToHistory(query: string) {
  const hist = loadHistory().filter(q => q !== query);
  hist.unshift(query);
  localStorage.setItem(HISTORY_KEY, JSON.stringify(hist.slice(0, 10)));
}

/**
 * Convierte cualquier forma de error en texto legible.
 *
 * El endpoint POST /api/db/:projectId/query reenvía el error tal cual llega:
 * puede ser un string (ramas HTTP del server: 'Query failed',
 * 'Project database not provisioned'...) o el objeto PostgREST de supabase-js
 * ({ message, details, hint, code }) cuando la RPC que ejecuta el SQL
 * server-side levanta un error real de Postgres. Interpolar ese objeto
 * directamente producía "[object Object]" y se perdía el mensaje.
 */
function formatQueryError(err: unknown): string {
  if (typeof err === 'string') return err;

  const message = (err as { message?: unknown } | null | undefined)?.message;
  if (typeof message === 'string' && message) {
    const { details, hint } = (err ?? {}) as { details?: unknown; hint?: unknown };
    return [message, typeof details === 'string' ? details : null, typeof hint === 'string' ? hint : null]
      .filter(Boolean)
      .join('\n');
  }

  try {
    return JSON.stringify(err) ?? String(err);
  } catch {
    return String(err);
  }
}

interface SQLEditorProps {
  projectId?: string | null;
}

export function SQLEditor({ projectId }: SQLEditorProps = {}) {
  const resolvedProjectId = projectId ?? sessionStorage.getItem('forge_project_id');
  const [query, setQuery] = useState('SELECT * FROM profiles LIMIT 10;');
  const [isRunning, setIsRunning] = useState(false);
  useBusy('sql', isRunning);
  const { t, tn } = useForgeLang();
  const [results, setResults] = useState<Record<string, any>[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rowCount, setRowCount] = useState<number | null>(null);
  const [history, setHistory] = useState<string[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  // El editor toma los colores del sistema (papel y tinta) y los vuelve a leer cuando cambia el tema claro/oscuro.
  const frameRef = useRef<HTMLDivElement>(null);
  const monacoRef = useRef<Monaco | null>(null);
  useEffect(() => {
    const watcher = new MutationObserver(() => { if (monacoRef.current) applyWyrdTheme(monacoRef.current, frameRef.current); });
    watcher.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });
    return () => watcher.disconnect();
  }, []);

  useEffect(() => {
    setHistory(loadHistory());
  }, []);

  const runQuery = async () => {
    if (!query.trim()) return;

    // El SQL de un proyecto se ejecuta SIEMPRE contra la base del proyecto
    // GENERADO, vía projectDBService → /api/db/:projectId/query. No hay fallback
    // al cliente Supabase PRINCIPAL de Wyrd: sin projectId no se ejecuta nada.
    if (!resolvedProjectId) {
      setResults(null);
      setRowCount(null);
      setError(t('sql.needProject'));
      return;
    }

    setIsRunning(true);
    setError(null);
    setResults(null);
    setRowCount(null);

    try {
      // Use project-scoped DB via server API
      const { data, error: qError } = await projectDBService.query(resolvedProjectId, query);
      if (qError) throw new Error(formatQueryError(qError));
      const rows = Array.isArray(data) ? data : [];
      setResults(rows);
      setRowCount(rows.length);

      saveToHistory(query);
      setHistory(loadHistory());
    } catch (e: unknown) {
      setError(formatQueryError(e) || t('sql.failed'));
    } finally {
      setIsRunning(false);
    }
  };

  const columns = results && results.length > 0 ? Object.keys(results[0]) : [];

  return (
    <div className="space-y-3">
      {/* History dropdown */}
      {history.length > 0 && (
        <div className="relative">
          <button
            onClick={() => setShowHistory(v => !v)}
            className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
          >
            <History size={12} />
            {t('sql.recent')}
          </button>
          {showHistory && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setShowHistory(false)} />
              <div className="absolute top-6 left-0 z-20 w-80 bg-card border border-border divide-y divide-border overflow-hidden">
                {history.map((q, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => { setQuery(q); setShowHistory(false); }}
                    className="w-full text-left px-3 py-2 text-xs text-foreground hover:bg-accent font-mono truncate transition-colors"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* Editor */}
      <div ref={frameRef} className="border border-border focus-within:border-primary overflow-hidden transition-colors">
        <Editor
          height="220px"
          language="sql"
          theme={WYRD_MONACO_THEME}
          beforeMount={(monaco) => { monacoRef.current = monaco; applyWyrdTheme(monaco, frameRef.current); }}
          value={query}
          onChange={(val) => setQuery(val ?? '')}
          options={{
            minimap: { enabled: false },
            fontSize: 13,
            lineNumbers: 'on',
            scrollBeyondLastLine: false,
            automaticLayout: true,
          }}
        />
      </div>

      {/* Actions (justo debajo del editor, antes de los resultados) */}
      <div className="flex gap-2">
        <Button onClick={runQuery} disabled={isRunning || !query.trim()}>
          {isRunning ? <LoadingSquares size={14} /> : <Play size={14} />}
          {isRunning ? t('sql.running') : t('sql.run')}
        </Button>
        <Button variant="outline" onClick={() => { setResults(null); setError(null); setRowCount(null); }}>
          <Trash2 size={14} />
          {t('logs.clear')}
        </Button>
      </div>

      {/* Error */}
      {error && (
        <div role="alert" className="bg-destructive/[0.08] border border-destructive/40 p-3 text-sm text-red-800 dark:text-red-300 whitespace-pre-wrap">
          {error}
        </div>
      )}

      {/* Results */}
      {results && (
        <div className="space-y-2">
          <div className="text-xs text-muted-foreground tabular-nums">{tn('sql.rows', rowCount ?? 0)}</div>
          {results.length > 0 ? (
            <div className="overflow-x-auto bg-card border border-border">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-muted/60 text-muted-foreground border-b border-border">
                    {columns.map(col => (
                      <th key={col} className="text-left px-3 py-2 font-medium whitespace-nowrap">{col}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {results.map((row, i) => (
                    <tr key={i} className="hover:bg-accent/40 transition-colors">
                      {columns.map(col => (
                        <td key={col} className="px-3 py-2 text-foreground font-mono whitespace-nowrap max-w-[200px] truncate">
                          {row[col] === null ? <span className="text-muted-foreground">null</span> : String(row[col])}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-muted-foreground text-sm py-4 text-center border border-dashed border-border">{t('sql.noRows')}</p>
          )}
        </div>
      )}
    </div>
  );
}
