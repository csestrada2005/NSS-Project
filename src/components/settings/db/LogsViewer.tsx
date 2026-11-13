import { useState, useEffect, useRef, useCallback } from 'react';
import { SupabaseService } from '@/services/SupabaseService';
import LoadingSquares from '../../brand/LoadingSquares';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import { Button } from '@/components/ui/button';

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

  const LEVEL_COLORS = { INFO: 'text-muted-foreground', WARN: 'text-amber-500', ERROR: 'text-red-500' };

  if (!projectId) {
    return <div className="text-center text-muted-foreground text-sm py-8">{t('logs.needProject')}</div>;
  }

  return (
    <div className="space-y-3">
      {/* Source tabs */}
      <div className="flex items-center justify-between">
        <div className="flex gap-1">
          {(['postgres', 'auth', 'edge-functions'] as LogSource[]).map((s) => (
            <Button key={s} size="sm" variant={source === s ? 'default' : 'outline'} aria-pressed={source === s} onClick={() => setSource(s)}>
              {s === 'edge-functions' ? t('logs.edge') : s === 'auth' ? t('logs.auth') : 'Postgres'}
            </Button>
          ))}
        </div>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(e) => setAutoRefresh(e.target.checked)}
              className="rounded"
            />
            {t('logs.autoRefresh')}
          </label>
          <button
            onClick={() => setLogs([])}
            className="text-xs text-muted-foreground hover:text-foreground transition-colors"
          >
            {t('logs.clear')}
          </button>
        </div>
      </div>

      {/* Terminal */}
      <div className="bg-background/50 border border-border border-l-4 border-l-primary rounded-xl font-mono text-xs h-64 overflow-y-auto p-4 space-y-1 relative">
        {isLoading && (
          <div className="absolute top-2 right-2">
            <LoadingSquares size={12} />
          </div>
        )}
        {logs.map((log, i) => (
          <div key={i} className="flex gap-2">
            <span className="text-muted-foreground shrink-0">{new Date(log.timestamp).toLocaleTimeString(lang)}</span>
            <span className={`shrink-0 font-bold ${LEVEL_COLORS[log.level] ?? 'text-muted-foreground'}`}>[{log.level}]</span>
            <span className="text-foreground break-all">{log.message}</span>
          </div>
        ))}
        {logs.length === 0 && !isLoading && !error && (
          <span className="text-muted-foreground">{t('logs.empty')}</span>
        )}
        {error && !isLoading && (
          <span className="text-amber-500">{error}</span>
        )}
        <div ref={logsEndRef} />
      </div>
    </div>
  );
}
