import { useCallback, useEffect, useState } from 'react';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import { SupabaseService } from '@/services/SupabaseService';
import LoadingSquares from '../brand/LoadingSquares';

interface GoogleStatus { configured: boolean; canConnect: boolean; connected: boolean; revoked?: boolean; email?: string }

async function authedFetch(url: string, init: RequestInit = {}) {
  const { Authorization } = await SupabaseService.getInstance().getAuthHeader();
  return fetch(url, { ...init, headers: { 'Content-Type': 'application/json', Authorization } });
}

export function GoogleConnectorPanel() {
  const { t } = useForgeLang();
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
    <div className="bg-background/50 rounded-lg p-4 border border-border">
      <h3 className="text-lg font-semibold text-foreground mb-2">{t('settings.google.title')}</h3>
      <p className="text-sm text-muted-foreground mb-4">{t('settings.google.intro')}</p>
      {error && <p role="alert" className="text-sm text-red-300 mb-3">{t('settings.google.loadError')}</p>}
      {!status && !error && <LoadingSquares size={16} />}
      {status && !status.configured && <p className="text-sm text-muted-foreground">{t('settings.google.notConfigured')}</p>}
      {status?.configured && status.connected && (
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <span className="text-sm text-foreground">{t('settings.google.connectedAs', { email: status.email ?? '' })}</span>
          <button onClick={disconnect} disabled={busy} className="nebu-cta px-3 py-2 text-sm rounded-lg border border-border disabled:opacity-50">
            {t('settings.google.disconnect')}
          </button>
        </div>
      )}
      {status?.configured && !status.connected && (
        <div className="space-y-3">
          {status.revoked && <p className="text-sm text-amber-300">{t('settings.google.revoked')}</p>}
          {status.canConnect ? (
            <button onClick={connect} disabled={busy} className="nebu-cta px-3 py-2 text-sm rounded-lg border border-border disabled:opacity-50">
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
