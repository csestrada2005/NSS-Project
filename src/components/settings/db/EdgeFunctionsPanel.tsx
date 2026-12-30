import { useState, useEffect, useCallback } from 'react';
import { Zap, RefreshCw } from 'lucide-react';
import { SupabaseService, type RemoteEdgeFunctionSummary } from '@/services/SupabaseService';
import { isEdgeFunctionEntrypoint, edgeFunctionSlug } from '../../../utils/edgeFunctionPath.js';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import { useBusy } from '@/utils/busyRegistry';
import { Button } from '@/components/ui/button';

interface LocalEdgeFunction {
  slug: string;
  code: string;
}

interface EdgeFunctionsPanelProps {
  projectId?: string | null;
  files?: Map<string, string>;
}

type DeployState = 'idle' | 'deploying' | 'deployed' | 'error';

function getLocalFunctions(files?: Map<string, string>): LocalEdgeFunction[] {
  if (!files) return [];
  const found: LocalEdgeFunction[] = [];
  for (const [path, content] of files.entries()) {
    if (!isEdgeFunctionEntrypoint(path)) continue;
    const slug = edgeFunctionSlug(path);
    if (slug) found.push({ slug, code: content });
  }
  return found;
}

export function EdgeFunctionsPanel({ projectId, files }: EdgeFunctionsPanelProps) {
  const localFunctions = getLocalFunctions(files);
  const [remote, setRemote] = useState<RemoteEdgeFunctionSummary[]>([]);
  const { t } = useForgeLang();
  const [remoteError, setRemoteError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [deployState, setDeployState] = useState<Record<string, DeployState>>({});
  useBusy('function', Object.values(deployState).includes('deploying'));

  const load = useCallback(async () => {
    if (!projectId) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    const result = await SupabaseService.getInstance().listEdgeFunctions(projectId);
    if (result.ok) {
      setRemote(result.functions);
      setRemoteError(null);
    } else {
      setRemote([]);
      setRemoteError(result.reason);
    }
    setIsLoading(false);
  }, [projectId]);

  useEffect(() => {
    load();
  }, [load]);

  const handleDeploy = async (fn: LocalEdgeFunction) => {
    if (!projectId) return;
    setDeployState((s) => ({ ...s, [fn.slug]: 'deploying' }));
    const result = await SupabaseService.getInstance().deployEdgeFunction(projectId, fn.slug, fn.code);
    setDeployState((s) => ({ ...s, [fn.slug]: result.ok ? 'deployed' : 'error' }));
    if (result.ok) load();
  };

  if (!projectId) {
    return (
      <div className="text-center text-muted-foreground text-sm py-8">
        {t('edge.needProject')}
      </div>
    );
  }

  if (isLoading) {
    return <div className="text-center text-muted-foreground text-sm py-8">{t('edge.loading')}</div>;
  }

  if (localFunctions.length === 0) {
    return (
      <div className="text-center text-muted-foreground text-sm py-8">
        <Zap size={24} className="mx-auto mb-2 text-muted-foreground" />
        {t('edge.empty')}
      </div>
    );
  }

  const remoteBySlug = new Map(remote.map((fn) => [fn.slug, fn]));

  return (
    <div className="space-y-3">
      {remoteError && (
        <div role="alert" className="bg-destructive/[0.08] border border-destructive/40 p-3 text-xs text-red-800 dark:text-red-300">
          {t('edge.remoteError', { error: remoteError })}
        </div>
      )}
      <div className="bg-card border border-border divide-y divide-border">
        {localFunctions.map((fn) => {
          const remoteInfo = remoteBySlug.get(fn.slug);
          const state = deployState[fn.slug] ?? 'idle';
          const status = remoteInfo?.status ?? (state === 'deployed' ? 'ACTIVE' : 'NOT DEPLOYED');
          const isActive = status === 'ACTIVE';
          const statusLabel = status === 'ACTIVE' ? t('edge.active') : status === 'NOT DEPLOYED' ? t('edge.notDeployed') : status;
          return (
            <div key={fn.slug} className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="flex items-center gap-3 min-w-0 flex-wrap">
                <Zap size={14} className="text-muted-foreground shrink-0" />
                <span className="text-sm text-foreground font-mono truncate">{fn.slug}</span>
                <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${isActive ? 'text-emerald-700 dark:text-[#4CC38A]' : 'text-muted-foreground'}`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${isActive ? 'bg-[#4CC38A]' : 'bg-muted-foreground/40'}`} aria-hidden="true" />
                  {statusLabel}
                </span>
              </div>
              <Button size="sm" variant="outline" onClick={() => handleDeploy(fn)} disabled={state === 'deploying'}>
                <RefreshCw size={11} className={state === 'deploying' ? 'animate-spin' : ''} />
                {state === 'error' ? t('common.retry') : t('settings.tab.deploy')}
              </Button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
