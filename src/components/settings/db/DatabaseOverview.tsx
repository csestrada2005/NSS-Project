import { useState, useEffect } from 'react';
import { Database, CheckCircle, XCircle, Activity } from 'lucide-react';
import { SupabaseService } from '@/services/SupabaseService';
import { projectDBService, type ProjectDBOverview } from '@/services/ProjectDBService';
import LoadingSquares from '../../brand/LoadingSquares';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import { Button } from '@/components/ui/button';
import { useBusy } from '@/utils/busyRegistry';
import { wyrdToast as toast } from '@/utils/wyrdToast';

interface DatabaseOverviewProps {
  projectId: string | null;
}

interface KPI {
  label: string;
  value: string | number;
  icon: React.ReactNode;
}

// 2026-10-12: los números salen de la base DEL PROYECTO (vía servidor). Antes
// el panel leía la base principal de Wyrd: su dirección y sus usuarios.
export function DatabaseOverview({ projectId }: DatabaseOverviewProps) {
  const { t } = useForgeLang();
  const [overview, setOverview] = useState<ProjectDBOverview | null>(null);
  const [snapshotCount, setSnapshotCount] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  // "Crear base de datos" (2026-10-12): respaldo para proyectos sin base.
  const [creating, setCreating] = useState(false);
  const [reload, setReload] = useState(0);
  useBusy('database', creating);

  const createDatabase = async () => {
    if (!projectId || creating) return;
    setCreating(true);
    const result = await projectDBService.ensureDatabase(projectId);
    setCreating(false);
    if (result.ok) setReload((n) => n + 1);
    else toast.error(t('dbOverview.createFailed'));
  };

  // "Reparar" (2026-10-12): la base existe pero no responde (su contrato no se
  // instaló al crearla). Reinstala en la misma base, sin crear otra.
  const repairDatabase = async () => {
    if (!projectId || creating) return;
    setCreating(true);
    const result = await projectDBService.repairDatabase(projectId);
    setCreating(false);
    if (result.ok || result.preparing) setReload((n) => n + 1);
    else toast.error(t('dbOverview.repairFailed'));
  };

  // 2026-10-13: mientras Wyrd la termina sola, el panel se vuelve a mirar
  // cada 10 s hasta que quede conectada (o deje de estar "preparando").
  const preparing = !!(overview && overview.provisioned && !overview.connected && overview.preparing);
  useEffect(() => {
    if (!preparing) return;
    const timer = window.setTimeout(() => setReload((n) => n + 1), 10000);
    return () => window.clearTimeout(timer);
  }, [preparing, reload]);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      // Las vueltas de "preparando" no vuelven a poner el panel en blanco.
      if (!preparing) setIsLoading(true);
      if (!projectId) {
        setOverview({ provisioned: false });
        setIsLoading(false);
        return;
      }

      const [ov, snaps] = await Promise.all([
        projectDBService.getOverview(projectId).catch(
          (): ProjectDBOverview => ({ provisioned: true, connected: false, latencyMs: null, tables: null, users: null })
        ),
        // Las versiones guardadas sí viven en Wyrd, filtradas por proyecto.
        SupabaseService.getInstance().client
          .from('forge_snapshots')
          .select('id', { count: 'exact', head: true })
          .eq('project_id', projectId)
          .then(({ count }) => count ?? 0, () => null),
      ]);
      if (cancelled) return;
      setOverview(ov);
      setSnapshotCount(snaps);
      setIsLoading(false);
    };

    run();
    return () => { cancelled = true; };
  }, [projectId, reload]);

  if (!isLoading && overview && !overview.provisioned) {
    return (
      <div className="bg-card border border-border p-5 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex-1 min-w-[12rem] space-y-1">
          <p className="text-sm text-foreground">
            {creating ? t('dbOverview.creating') : t('dbOverview.noDatabase')}
          </p>
          {!creating && <p className="text-xs text-muted-foreground">{t('dbOverview.createCost')}</p>}
        </div>
        <Button size="sm" onClick={createDatabase} disabled={creating || !projectId}>
          {creating ? <LoadingSquares size={14} /> : t('dbOverview.create')}
        </Button>
      </div>
    );
  }

  const live = overview && overview.provisioned ? overview : null;
  const kpis: KPI[] = [
    { label: t('dbOverview.tables'), value: live?.tables ?? '--', icon: <Database size={15} className="text-muted-foreground" /> },
    { label: t('dbOverview.activeUsers'), value: live?.users ?? '--', icon: <Activity size={15} className="text-muted-foreground" /> },
    { label: t('dbOverview.snapshots'), value: snapshotCount ?? '--', icon: <Database size={15} className="text-muted-foreground" /> },
  ];

  return (
    <div className="space-y-4">
      {/* Connection Card */}
      <div className="bg-card border border-border p-5 space-y-3">
        <h3 className="text-sm font-semibold text-foreground">{t('dbOverview.connection')}</h3>
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <span className="text-xs text-muted-foreground">{t('dbOverview.status')}</span>
          {isLoading ? (
            <LoadingSquares size={14} />
          ) : preparing ? (
            <div className="flex items-center gap-1.5">
              <LoadingSquares size={14} />
              <span className="text-xs text-muted-foreground">{t('dbOverview.preparing')}</span>
            </div>
          ) : live?.connected ? (
            <div className="flex items-center gap-2 text-xs font-medium text-emerald-700 dark:text-[#4CC38A]">
              <CheckCircle size={14} />
              <span className="tabular-nums">{t('dbOverview.connected')} · {live.latencyMs}ms</span>
            </div>
          ) : (
            <div className="flex items-center gap-2.5 flex-wrap">
              <div className="flex items-center gap-1.5 text-xs font-medium text-red-700 dark:text-red-400">
                <XCircle size={14} />
                <span>{creating ? t('dbOverview.repairing') : t('dbOverview.unreachable')}</span>
              </div>
              {live && (
                <Button size="sm" variant="outline" onClick={repairDatabase} disabled={creating || !projectId}>
                  {creating ? <LoadingSquares size={14} /> : t('dbOverview.repair')}
                </Button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 border border-border divide-y sm:divide-y-0 sm:divide-x divide-border bg-card">
        {kpis.map((kpi) => (
          <div key={kpi.label} className="p-4">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{kpi.label}</span>
              {kpi.icon}
            </div>
            {isLoading ? (
              <LoadingSquares size={16} />
            ) : (
              <p className="text-2xl font-semibold text-foreground tabular-nums">{kpi.value}</p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
