import { useCallback, useEffect, useState } from 'react';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import { SupabaseService } from '@/services/SupabaseService';
import { wyrdConfirm } from '@/components/ui/wyrdDialog';
import LoadingSquares from '../brand/LoadingSquares';

interface GoogleStatus { configured: boolean; canConnect: boolean; connected: boolean; revoked?: boolean; email?: string }

async function authedFetch(url: string, init: RequestInit = {}) {
  const { Authorization } = await SupabaseService.getInstance().getAuthHeader();
  return fetch(url, { ...init, headers: { 'Content-Type': 'application/json', Authorization } });
}

export function GoogleConnectorPanel() {
  const { t, lang } = useForgeLang();
  const [status, setStatus] = useState<GoogleStatus | null>(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await authedFetch('/api/google/status');
      if (!r.ok) throw new Error(String(r.status));
      setStatus(await r.json());
      setError(false);
    } catch {
      setError(true);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  // `busy` frena el doble clic: un solo viaje a Google a la vez.
  const connect = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await authedFetch('/api/google/connect', { method: 'POST', body: JSON.stringify({ returnTo: window.location.pathname }) });
      const body = await r.json();
      if (!r.ok || !body.url) throw new Error('connect');
      window.location.assign(body.url);
    } catch {
      setError(true);
      setBusy(false);
    }
  };

  const disconnect = async () => {
    if (busy) return;
    const ok = await wyrdConfirm({
      message: lang === 'es' ? '¿Desconectar tu cuenta de Google? Los sitios que la usan dejarán de enviar por Gmail o crear juntas.' : 'Disconnect your Google account? Sites using it will stop sending via Gmail or creating meetings.',
      confirmLabel: t('settings.google.disconnect'),
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      const r = await authedFetch('/api/google/connection', { method: 'DELETE' });
      if (!r.ok) throw new Error('disconnect');
      await load();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-card p-5 border border-border space-y-4">
      <div>
        <h3 className="text-sm font-semibold text-foreground">{t('settings.google.title')}</h3>
        <p className="text-xs text-muted-foreground mt-1">{t('settings.google.intro')}</p>
      </div>
      {error && (
        <div role="alert" className="flex items-center justify-between gap-3 flex-wrap p-3 bg-destructive/[0.08] border border-destructive/40 text-xs text-red-800 dark:text-red-300">
          <span>{t('settings.google.loadError')}</span>
          <button type="button" onClick={() => void load()} className="h-7 px-2.5 border border-border bg-card hover:bg-accent text-foreground transition-colors">
            {t('common.retry')}
          </button>
        </div>
      )}
      {!status && !error && <LoadingSquares size={15} />}
      {status && !status.configured && <p className="text-sm text-muted-foreground">{t('settings.google.notConfigured')}</p>}
      {status?.configured && status.connected && (
        <div className="flex items-center justify-between gap-3 flex-wrap border border-border bg-muted/40 px-3.5 py-2.5">
          <span className="inline-flex items-center gap-2 text-sm text-foreground">
            <span className="w-1.5 h-1.5 rounded-full bg-[#4CC38A] shrink-0" aria-hidden="true" />
            <span>{t('settings.google.connectedAs', { email: status.email ?? '' })}</span>
          </span>
          <button
            type="button"
            onClick={() => void disconnect()}
            disabled={busy}
            className="inline-flex items-center h-8 px-3 text-xs font-medium text-muted-foreground hover:text-destructive border border-border hover:border-destructive/50 transition-colors disabled:opacity-50"
          >
            {t('settings.google.disconnect')}
          </button>
        </div>
      )}
      {status?.configured && !status.connected && (
        <div className="space-y-3">
          {status.revoked && <p className="text-xs text-amber-800 dark:text-amber-300">{t('settings.google.revoked')}</p>}
          {status.canConnect ? (
            <button type="button" onClick={connect} disabled={busy} className="nebu-cta h-9 px-4 text-sm font-semibold disabled:opacity-50">
              {busy ? t('settings.google.connecting') : t('settings.google.connect')}
            </button>
          ) : (
            <p className="text-sm text-muted-foreground">{t('settings.google.adminOnly')}</p>
          )}
        </div>
      )}
    </div>
  );
}
