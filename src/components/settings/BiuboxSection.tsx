import { useEffect, useState } from 'react';
import { Warehouse } from 'lucide-react';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import { SupabaseService } from '@/services/SupabaseService';
import { wyrdConfirm } from '@/components/ui/wyrdDialog';

const input = 'w-full bg-muted border border-border rounded px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none';
const btn = 'px-3 py-1.5 bg-secondary hover:bg-accent text-foreground border border-border rounded text-sm transition-colors disabled:opacity-50';

type Status = { connected: false } | { connected: true; accountName: string | null; keyId: string | null; expiresAt: string | null; permissions: string[] };

/** BX1 · Ajustes → Conectores: la llave de BiuBox del sitio. El servidor la prueba y la guarda cifrada; aquí nunca vuelve. */
export function BiuboxSection({ projectId }: { projectId: string }) {
  const { t, lang } = useForgeLang();
  const [status, setStatus] = useState<Status | null>(null);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const url = `/api/projects/${projectId}/biubox`;
  const auth = async () => (await SupabaseService.getInstance().getAuthHeader()).Authorization;

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const r = await fetch(url, { headers: { Authorization: await auth() } });
        if (r.ok && live) setStatus(await r.json());
      } catch { /* sin lectura: queda «cargando» */ }
    })();
    return () => { live = false; };
  }, [url]);

  const send = async (method: 'PUT' | 'DELETE') => {
    setBusy(true);
    setNote(null);
    try {
      const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json', Authorization: await auth() }, body: method === 'PUT' ? JSON.stringify({ key }) : undefined });
      const body = await r.json().catch(() => ({}));
      if (r.ok) { setStatus(body); setKey(''); setNote(t(method === 'PUT' ? 'biubox.saved' : 'biubox.removed')); }
      else setNote(t(body.error === 'key_invalid' ? 'biubox.invalid' : body.error === 'busy' || body.error === 'unreachable' ? 'biubox.unreachable' : 'biubox.error'));
    } catch {
      setNote(t('biubox.error'));
    }
    setBusy(false);
  };
  const disconnect = async () => {
    if (await wyrdConfirm({ message: t('biubox.confirmOff'), confirmLabel: t('biubox.disconnect'), danger: true })) await send('DELETE');
  };

  const date = (s: string) => new Date(s).toLocaleDateString(lang === 'es' ? 'es-MX' : 'en-US', { day: 'numeric', month: 'short', year: 'numeric' });
  return (
    <div className="bg-background/50 rounded-lg p-4 border border-border space-y-3" data-testid="biubox-section">
      <h3 className="text-lg font-semibold text-foreground flex items-center gap-2"><Warehouse size={20} />{t('biubox.title')}</h3>
      <p className="text-sm text-muted-foreground">{t('biubox.hint')}</p>
      {status && (status.connected ? (
        <div className="text-sm text-foreground space-y-1" role="status" data-testid="biubox-status">
          <p>{t('biubox.on', { name: status.accountName ?? '—', id: status.keyId ?? '—' })}</p>
          <p className="text-xs text-muted-foreground">{status.expiresAt ? t('biubox.expires', { date: date(status.expiresAt) }) : t('biubox.noExpiry')}</p>
          <p className="text-xs text-muted-foreground">{status.permissions.length ? t('biubox.perms', { list: status.permissions.join(', ') }) : t('biubox.permsNone')}</p>
        </div>
      ) : <p className="text-sm text-muted-foreground" role="status" data-testid="biubox-status">{t('biubox.off')}</p>)}
      <label className="block space-y-1">
        <span className="text-xs font-medium text-muted-foreground">{t('biubox.label')}</span>
        <input type="password" autoComplete="off" spellCheck={false} placeholder="bbx_…" className={input} value={key} onChange={(e) => setKey(e.target.value)} data-testid="biubox-key" />
      </label>
      <div className="flex flex-wrap gap-2">
        <button onClick={() => send('PUT')} disabled={busy || !key.trim()} className={btn} data-testid="biubox-connect">{t(status?.connected ? 'biubox.replace' : 'biubox.connect')}</button>
        {status?.connected && <button onClick={disconnect} disabled={busy} className={btn} data-testid="biubox-disconnect">{t('biubox.disconnect')}</button>}
      </div>
      {note && <p role="status" className="text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}
