import { useEffect, useState } from 'react';
import { CheckCircle, AlertTriangle, RefreshCw } from 'lucide-react';
import { platformService, type SiteHealth } from '../../services/PlatformService';
import { useForgeLang } from '@/i18n/forge/useForgeLang';

/** WN9: última revisión del sitio publicado (vigilante diario) y «Revisar ahora» para este sitio. */
export function SiteHealthPanel({ projectId }: { projectId: string }) {
  const { t, lang } = useForgeLang();
  const [health, setHealth] = useState<SiteHealth | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    platformService.getSiteHealth(projectId).then((h) => { if (!cancelled) setHealth(h); }).catch(() => { /* sin revisión guardada */ });
    return () => { cancelled = true; };
  }, [projectId]);

  const run = async () => {
    setRunning(true);
    setError(null);
    try { setHealth(await platformService.runSiteHealth(projectId)); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setRunning(false); }
  };

  const when = health ? new Date(health.checked_at).toLocaleString(lang === 'es' ? 'es-MX' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' }) : '';
  return (
    <div className="bg-background/50 rounded-lg border border-border p-3" data-testid="site-health">
      <div className="flex items-center justify-between gap-2 mb-2">
        <p className="text-xs text-muted-foreground">{t('deploy.health.title')}</p>
        <button
          type="button"
          onClick={run}
          disabled={running}
          className="flex items-center gap-2 text-muted-foreground hover:text-foreground text-xs bg-muted hover:bg-accent px-3 py-1 rounded border border-border transition-colors disabled:opacity-50"
        >
          <RefreshCw size={12} className={running ? 'animate-spin' : ''} />
          {running ? t('deploy.health.running') : t('deploy.health.run')}
        </button>
      </div>
      {!health && <p className="text-sm text-muted-foreground">{t('deploy.health.never')}</p>}
      {health && (
        <>
          <p className={`text-sm font-medium ${health.status === 'ok' ? 'text-emerald-500' : 'text-red-500'}`}>
            {t(health.status === 'ok' ? 'deploy.health.ok' : 'deploy.health.fail', { when })}
          </p>
          <ul className="mt-2 space-y-1">
            {health.checks.map((c) => (
              <li key={c.id} className="flex items-start gap-2 text-xs">
                {c.ok ? <CheckCircle size={14} className="text-emerald-500 shrink-0" /> : <AlertTriangle size={14} className="text-red-500 shrink-0" />}
                <span className="text-foreground">{c.label}{c.detail ? <span className="text-muted-foreground"> — {c.detail}</span> : null}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {error && <p role="alert" className="text-xs text-red-500 mt-2">{error}</p>}
    </div>
  );
}
