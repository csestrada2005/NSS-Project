import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Database } from 'lucide-react';
import LoadingSquares from '../../brand/LoadingSquares';
import { Button } from '@/components/ui/button';
import { wyrdConfirm } from '@/components/ui/wyrdDialog';
import { platformService } from '@/services/PlatformService';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import { useBusy } from '@/utils/busyRegistry';
import { wyrdToast as toast } from '@/utils/wyrdToast';

type Status = { state: 'none' | 'preparing' | 'ready'; connected: boolean };
const POLL_MS = 8000;

/**
 * D1: Ajustes → Base de datos de un sitio importado. Sin base: explicación + «Activar» (con el diálogo de costo; nunca se crea sola).
 * Con base: el aviso de las tablas y las subpestañas de siempre (`children`). Si la base existe pero el sitio aún no está conectado,
 * se conecta solo una vez (no crea nada: la base ya existe).
 */
export function StaticDatabasePanel({ projectId, children }: { projectId: string | null; children: ReactNode }) {
  const { t } = useForgeLang();
  const [status, setStatus] = useState<Status | null | undefined>(undefined);   // undefined = leyendo; null = no se pudo leer
  const [working, setWorking] = useState(false);
  const autoTried = useRef(false);                                               // la conexión automática se intenta una sola vez por apertura
  useBusy('database', working);

  const refresh = useCallback(async () => {
    if (!projectId) return;
    setStatus(await platformService.staticDbStatus(projectId));
  }, [projectId]);

  const connect = useCallback(async () => {
    if (!projectId) return;
    setWorking(true);
    try {
      const r = await platformService.staticDbConnect(projectId);
      setStatus({ state: r.state, connected: r.connected });
    } catch {
      toast.error(t('staticDb.failed'));
      await refresh();
    } finally {
      setWorking(false);
    }
  }, [projectId, refresh, t]);

  useEffect(() => { void refresh(); }, [refresh]);

  // Mientras Supabase la crea, se vuelve a mirar; con la base lista y el sitio sin conectar, se conecta (una sola vez).
  const preparing = status?.state === 'preparing';
  useEffect(() => {
    if (!preparing || working) return;
    const timer = window.setTimeout(() => { void refresh(); }, POLL_MS);
    return () => window.clearTimeout(timer);
  }, [preparing, working, status, refresh]);
  useEffect(() => {
    if (status?.state === 'ready' && !status.connected && !autoTried.current && !working) { autoTried.current = true; void connect(); }
  }, [status, working, connect]);

  const activate = async () => {
    if (!projectId || working) return;
    const yes = await wyrdConfirm({ message: t('staticDb.confirm'), confirmLabel: t('staticDb.confirmYes'), cancelLabel: t('staticDb.confirmNo') });
    if (!yes) return;
    setStatus({ state: 'preparing', connected: false });
    await connect();
  };

  if (status === undefined) return <div className="py-6 flex justify-center"><LoadingSquares size={16} /></div>;
  if (status === null) {
    return (
      <div className="flex items-center gap-3">
        <p className="text-sm text-muted-foreground">{t('staticDb.unknown')}</p>
        <Button size="sm" variant="outline" onClick={() => { setStatus(undefined); void refresh(); }}>{t('common.retry')}</Button>
      </div>
    );
  }

  if (status.state !== 'ready' || (!status.connected && working)) {
    const creating = status.state === 'preparing' || working;
    return (
      <div className="bg-background/50 border border-border border-l-4 border-l-primary rounded-xl p-4 space-y-3">
        <div className="flex items-center gap-2">
          <Database size={16} className="text-muted-foreground shrink-0" />
          <h3 className="text-sm font-medium text-foreground">{t('staticDb.title')}</h3>
        </div>
        {creating ? (
          <div className="flex items-center gap-2">
            <LoadingSquares size={14} />
            <p className="text-sm text-muted-foreground">{status.state === 'ready' ? t('staticDb.connecting') : t('staticDb.creating')}</p>
          </div>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">{t('staticDb.intro')}</p>
            <Button size="sm" onClick={activate} disabled={!projectId}>{t('staticDb.activate')}</Button>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">{status.connected ? t('staticDb.tablesFromChat') : t('staticDb.notConnected')}</p>
      {children}
    </div>
  );
}
