import { useState, useEffect, useRef, useCallback } from 'react';
import { RefreshCw } from 'lucide-react';
import { SupabaseService } from '@/services/SupabaseService';
import LoadingSquares from '../../brand/LoadingSquares';
import { useForgeLang } from '@/i18n/forge/useForgeLang';

type LogSource = 'postgres' | 'auth' | 'edge-functions';

interface LogLine {
  timestamp: string;
  level: 'INFO' | 'WARN' | 'ERROR';
  message: string;
}

interface LogsViewerProps {
  projectId?: string | null;
}

export function LogsViewer({ projectId }: LogsViewerProps) {
  const [source, setSource] = useState<LogSource>('postgres');
  const { lang, t } = useForgeLang();
  const [logs, setLogs] = useState<LogLine[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const logsEndRef = useRef<HTMLDivElement>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const fetchLogs = useCallback(async () => {
    if (!projectId) return;
    setIsLoading(true);
    const result = await SupabaseService.getInstance().getProjectLogs(projectId, source);
    if (result.ok) {
      setLogs(
        result.logs.map((r) => ({
          timestamp: r.timestamp ?? new Date().toISOString(),
          level: 'INFO',
          message: r.event_message ?? JSON.stringify(r),
        }))
      );
      setError(null);
    } else {
      setLogs([]);
      setError(result.reason);
    }
    setIsLoading(false);
  }, [projectId, source]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  useEffect(() => {
    if (autoRefresh) {
      intervalRef.current = setInterval(fetchLogs, 10000);
    } else {
      if (intervalRef.current) clearInterval(intervalRef.current);
    }
    return () => { if (intervalRef.current) clearInterval(intervalRef.current); };
  }, [autoRefresh, fetchLogs]);

  useEffect(() => {
    logsEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [logs]);

  const LEVEL_COLORS = { INFO: 'text-muted-foreground', WARN: 'text-amber-700 dark:text-amber-400', ERROR: 'text-red-700 dark:text-red-400' };

  if (!projectId) {
    return <div className="bg-card border border-border p-6 text-center text-muted-foreground text-sm">{t('logs.needProject')}</div>;
  }

  return (
    <div className="space-y-3">
      {/* Source tabs */}
      <div className="flex items-center justify-between gap-3 flex-wrap border-b border-border pb-px">
        <div className="flex gap-1">
          {(['postgres', 'auth', 'edge-functions'] as LogSource[]).map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={source === s}
              onClick={() => setSource(s)}
              className={`px-3 py-2 text-xs font-medium border-b-2 -mb-px transition-colors ${
                source === s ? 'border-primary text-foreground font-semibold' : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              {s === 'edge-functions' ? t('logs.edge') : s === 'auth' ? t('logs.auth') : 'Postgres'}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3 pb-1.5">
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(e) => setAutoRefresh(e.target.checked)}
            />
            {t('logs.autoRefresh')}
          </label>
          <button
            type="button"
            onClick={() => void fetchLogs()}
            disabled={isLoading}
            className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors disabled:opacity-50"
          >
            <RefreshCw size={12} className={isLoading ? 'animate-spin' : ''} />
            <span>{lang === 'es' ? 'Actualizar' : 'Refresh'}</span>
          </button>
          <button
            type="button"
            onClick={() => setLogs([])}
            className="text-xs text-muted-foreground hover:text-foreground transition-colors"
          >
            {t('logs.clear')}
          </button>
        </div>
      </div>

      {/* Terminal */}
      <div className="bg-card border border-border font-mono text-xs h-72 overflow-y-auto p-4 space-y-1.5 relative">
        {isLoading && (
          <div className="absolute top-2.5 right-2.5">
            <LoadingSquares size={12} />
          </div>
        )}
        {logs.map((log, i) => (
          <div key={i} className="flex gap-2">
            <span className="text-muted-foreground shrink-0 tabular-nums">{new Date(log.timestamp).toLocaleTimeString(lang)}</span>
            <span className={`shrink-0 font-semibold ${LEVEL_COLORS[log.level] ?? 'text-muted-foreground'}`}>[{log.level}]</span>
            <span className="text-foreground break-all">{log.message}</span>
          </div>
        ))}
        {logs.length === 0 && !isLoading && !error && (
          <span className="text-muted-foreground font-sans">{t('logs.empty')}</span>
        )}
        {error && !isLoading && (
          <span className="text-amber-700 dark:text-amber-300 font-sans">{error}</span>
        )}
        <div ref={logsEndRef} />
      </div>
    </div>
  );
}
