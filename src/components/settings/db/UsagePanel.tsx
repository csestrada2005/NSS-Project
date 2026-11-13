import { useState, useEffect } from 'react';
import { Database, Zap, Radio, HardDrive } from 'lucide-react';
import { SupabaseService } from '@/services/SupabaseService';
import LoadingSquares from '../../brand/LoadingSquares';
import { useForgeLang } from '@/i18n/forge/useForgeLang';

interface UsagePanelProps {
  projectId?: string | null;
}

/**
 * El panel original mostraba "Database Size" / "Storage Used" / "Bandwidth"
 * leyendo campos (db_size_bytes, storage_size_bytes, bandwidth_bytes) que no
 * existen en ningún endpoint documentado de la Management API de Supabase —
 * nunca fueron reales. Lo único documentado y verificado
 * (GET /v1/projects/{ref}/analytics/endpoints/usage.api-counts) es un
 * conteo de requests por servicio; este panel muestra eso.
 */
export function UsagePanel({ projectId }: UsagePanelProps) {
  const [snapshot, setSnapshot] = useState<{
    total_rest_requests: number;
    total_auth_requests: number;
    total_storage_requests: number;
    total_realtime_requests: number;
  } | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { lang, t } = useForgeLang();

  useEffect(() => {
    if (!projectId) {
      setIsLoading(false);
      return;
    }
    const load = async () => {
      setIsLoading(true);
      const result = await SupabaseService.getInstance().getProjectUsage(projectId);
      if (result.ok) {
        const latest = result.snapshots[result.snapshots.length - 1] ?? null;
        setSnapshot(latest);
        setError(latest ? null : t('usage.empty'));
      } else {
        setSnapshot(null);
        setError(result.reason);
      }
      setIsLoading(false);
    };
    load();
  }, [projectId]);

  const kpis = [
    { label: t('usage.rest'), value: snapshot?.total_rest_requests, icon: <Database size={18} className="text-muted-foreground" /> },
    { label: t('usage.auth'), value: snapshot?.total_auth_requests, icon: <Zap size={18} className="text-muted-foreground" /> },
    { label: t('usage.storage'), value: snapshot?.total_storage_requests, icon: <HardDrive size={18} className="text-muted-foreground" /> },
    { label: t('usage.realtime'), value: snapshot?.total_realtime_requests, icon: <Radio size={18} className="text-muted-foreground" /> },
  ];

  if (!projectId) {
    return <div className="text-center text-muted-foreground text-sm py-8">{t('usage.needProject')}</div>;
  }

  return (
    <div className="space-y-4">
      {error && !isLoading && (
        <div className="bg-background/50 border border-border border-l-4 border-l-primary rounded-xl p-3 text-sm text-foreground">
          {error}
        </div>
      )}
      <div className="grid grid-cols-2 gap-4">
        {kpis.map((kpi) => (
          <div key={kpi.label} className="bg-background/50 border border-border border-l-4 border-l-primary rounded-xl p-4">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs text-muted-foreground">{kpi.label}</span>
              {kpi.icon}
            </div>
            {isLoading ? (
              <LoadingSquares size={16} />
            ) : (
              <p className="text-2xl font-bold text-foreground">
                {kpi.value !== undefined && kpi.value !== null ? kpi.value.toLocaleString(lang) : '--'}
              </p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
