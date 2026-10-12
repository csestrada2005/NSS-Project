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
      <div className="bg-background/50 border border-border border-l-4 border-l-primary rounded-xl p-4 flex items-center gap-2">
        <Database size={16} className="text-muted-foreground shrink-0" />
        <div className="flex-1 min-w-0">
          <p className="text-sm text-muted-foreground">
            {creating ? t('dbOverview.creating') : t('dbOverview.noDatabase')}
          </p>
          {!creating && <p className="text-xs text-muted-foreground/70">{t('dbOverview.createCost')}</p>}
        </div>
        <Button size="sm" onClick={createDatabase} disabled={creating || !projectId}>
          {creating ? <LoadingSquares size={14} /> : t('dbOverview.create')}
        </Button>
      </div>
    );
  }

  const live = overview && overview.provisioned ? overview : null;
  const kpis: KPI[] = [
    { label: t('dbOverview.tables'), value: live?.tables ?? '--', icon: <Database size={16} className="text-muted-foreground" /> },
    { label: t('dbOverview.activeUsers'), value: live?.users ?? '--', icon: <Activity size={16} className="text-muted-foreground" /> },
    { label: t('dbOverview.snapshots'), value: snapshotCount ?? '--', icon: <Database size={16} className="text-muted-foreground" /> },
  ];

  return (
    <div className="space-y-4">
      {/* Connection Card */}
      <div className="bg-background/50 border border-border border-l-4 border-l-primary rounded-xl p-4 space-y-3">
        <div className="flex items-center gap-2">
          <Database size={16} className="text-muted-foreground" />
          <h3 className="text-sm font-medium text-foreground">{t('dbOverview.connection')}</h3>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-xs text-muted-foreground">{t('dbOverview.status')}</span>
          {isLoading ? (
            <LoadingSquares size={14} />
          ) : preparing ? (
            <div className="flex items-center gap-1.5">
              <LoadingSquares size={14} />
              <span className="text-xs text-muted-foreground">{t('dbOverview.preparing')}</span>
            </div>
          ) : live?.connected ? (
            <div className="flex items-center gap-1.5">
              <CheckCircle size={14} className="text-emerald-500" />
              <span className="text-xs text-emerald-500">{t('dbOverview.connected')} · {live.latencyMs}ms</span>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1.5">
                <XCircle size={14} className="text-red-400" />
                <span className="text-xs text-red-400">
                  {creating ? t('dbOverview.repairing') : t('dbOverview.unreachable')}
                </span>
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

      {/* KPI Cards */}
      <div className="grid grid-cols-3 gap-3">
        {kpis.map((kpi) => (
          <div key={kpi.label} className="bg-background/50 border border-border border-l-4 border-l-primary rounded-xl p-4">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-muted-foreground">{kpi.label}</span>
              {kpi.icon}
            </div>
            {isLoading ? (
              <LoadingSquares size={16} />
            ) : (
              <p className="text-lg font-bold text-foreground">{kpi.value}</p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
