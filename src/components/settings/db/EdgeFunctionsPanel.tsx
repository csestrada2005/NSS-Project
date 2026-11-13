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
    <div className="space-y-2">
      {remoteError && (
        <div className="bg-background/50 border border-border border-l-4 border-l-primary rounded-xl p-3 text-xs text-foreground">
          {t('edge.remoteError', { error: remoteError })}
        </div>
      )}
      {localFunctions.map((fn) => {
        const remoteInfo = remoteBySlug.get(fn.slug);
        const state = deployState[fn.slug] ?? 'idle';
        const status = remoteInfo?.status ?? (state === 'deployed' ? 'ACTIVE' : 'NOT DEPLOYED');
        const isActive = status === 'ACTIVE';
        // El estado remoto llega en inglés desde Supabase; sólo se traducen los dos conocidos.
        const statusLabel = status === 'ACTIVE' ? t('edge.active') : status === 'NOT DEPLOYED' ? t('edge.notDeployed') : status;
        return (
          <div key={fn.slug} className="flex items-center justify-between p-3 bg-background/50 border border-border rounded-lg">
            <div className="flex items-center gap-3">
              <Zap size={14} className="text-muted-foreground" />
              <span className="text-sm text-foreground font-mono">{fn.slug}</span>
              <span className={`text-xs px-1.5 py-0.5 rounded border font-medium ${isActive ? 'bg-emerald-600/15 text-emerald-600 border-emerald-600/30' : 'bg-accent text-muted-foreground border-border'}`}>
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
  );
}
