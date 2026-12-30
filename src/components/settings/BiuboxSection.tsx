import { useEffect, useState } from 'react';
import { Copy, Plus } from 'lucide-react';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import { SupabaseService } from '@/services/SupabaseService';
import { wyrdConfirm } from '@/components/ui/wyrdDialog';

const input = 'w-full bg-muted border border-border px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none';
const btn = 'inline-flex items-center justify-center gap-1.5 h-8 px-3 bg-secondary/40 hover:bg-accent text-foreground border border-border hover:border-foreground/50 text-xs font-medium transition-colors disabled:opacity-50';

type Hook = { webhookUrl: string; hasWebhookSecret: boolean; lastEventAt: string | null; lastEventType: string | null };
type Status = Hook & ({ connected: false } | { connected: true; accountName: string | null; keyId: string | null; expiresAt: string | null; permissions: string[] });

/** BX1 · Ajustes → Conectores: la llave de BiuBox del sitio. El servidor la prueba y la guarda cifrada; aquí nunca vuelve. */
export function BiuboxSection({ projectId }: { projectId: string }) {
  const { t, lang } = useForgeLang();
  const [status, setStatus] = useState<Status | null>(null);
  const [key, setKey] = useState('');
  const [editingKey, setEditingKey] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; ok: boolean } | null>(null);
  const [secret, setSecret] = useState('');
  const [editingSecret, setEditingSecret] = useState(false);
  const [hookNote, setHookNote] = useState<{ text: string; ok: boolean } | null>(null);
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
      if (r.ok) { setStatus(body); setKey(''); setEditingKey(false); setNote({ text: t(method === 'PUT' ? 'biubox.saved' : 'biubox.removed'), ok: true }); }
      else setNote({ text: t(body.error === 'key_invalid' ? 'biubox.invalid' : body.error === 'busy' || body.error === 'unreachable' ? 'biubox.unreachable' : 'biubox.error'), ok: false });
    } catch {
      setNote({ text: t('biubox.error'), ok: false });
    }
    setBusy(false);
  };
  // BX2: secreto del webhook (BiuBox lo muestra una vez). Se guarda cifrado junto a la llave.
  const sendSecret = async (method: 'PUT' | 'DELETE') => {
    if (method === 'DELETE') {
      const ok = await wyrdConfirm({
        message: lang === 'es' ? '¿Quitar el secreto del webhook de BiuBox?' : 'Remove the BiuBox webhook secret?',
        confirmLabel: t('biubox.hook.remove'),
        danger: true,
      });
      if (!ok) return;
    }
    setBusy(true);
    setHookNote(null);
    try {
      const r = await fetch(`${url}/webhook`, { method, headers: { 'Content-Type': 'application/json', Authorization: await auth() }, body: method === 'PUT' ? JSON.stringify({ secret }) : undefined });
      const body = await r.json().catch(() => ({}));
      if (r.ok) { setStatus(body); setSecret(''); setEditingSecret(false); setHookNote({ text: t(method === 'PUT' ? 'biubox.hook.saved' : 'biubox.hook.removed'), ok: true }); }
      else setHookNote({ text: t(body.error === 'secret_invalid' ? 'biubox.hook.invalid' : 'biubox.error'), ok: false });
    } catch {
      setHookNote({ text: t('biubox.error'), ok: false });
    }
    setBusy(false);
  };
  const copyUrl = async () => {
    try { await navigator.clipboard.writeText(status?.webhookUrl ?? ''); setHookNote({ text: t('biubox.hook.copied'), ok: true }); } catch { /* el texto queda visible para copiarlo a mano */ }
  };

  const disconnect = async () => {
    if (await wyrdConfirm({ message: t('biubox.confirmOff'), confirmLabel: t('biubox.disconnect'), danger: true })) await send('DELETE');
  };

  const date = (s: string) => new Date(s).toLocaleDateString(lang === 'es' ? 'es-MX' : 'en-US', { day: 'numeric', month: 'short', year: 'numeric' });
  return (
    <div className="bg-card p-5 border border-border space-y-4" data-testid="biubox-section">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-border">
        <div>
          <h3 className="text-sm font-semibold text-foreground">{t('biubox.title')}</h3>
          <p className="text-xs text-muted-foreground mt-0.5">{t('biubox.hint')}</p>
        </div>
        {status && (
          <p className={`inline-flex items-center gap-2 text-xs font-medium shrink-0 ${status.connected ? 'text-emerald-700 dark:text-[#4CC38A]' : 'text-muted-foreground'}`} role="status" data-testid="biubox-status">
            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${status.connected ? 'bg-[#4CC38A]' : 'bg-muted-foreground/40'}`} aria-hidden="true" />
            <span>{status.connected ? t('biubox.on', { name: status.accountName ?? '—', id: status.keyId ?? '—' }) : t('biubox.off')}</span>
          </p>
        )}
      </div>

      {/* Llave de BiuBox: con llave guardada se muestra indicador limpio + botón + */}
      {status?.connected && !editingKey ? (
        <div className="flex items-start justify-between gap-3 flex-wrap border border-border bg-muted/40 px-3.5 py-2.5">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2 text-xs font-medium text-emerald-700 dark:text-[#4CC38A]">
              <span className="w-1.5 h-1.5 rounded-full bg-[#4CC38A] shrink-0" aria-hidden="true" />
              <span>{lang === 'es' ? 'Llave guardada' : 'Key saved'}</span>
              <span className="text-muted-foreground font-mono font-normal">••••••••</span>
            </div>
            <p className="text-xs text-muted-foreground">
              {status.expiresAt ? t('biubox.expires', { date: date(status.expiresAt) }) : t('biubox.noExpiry')}
              {' · '}
              {status.permissions.length ? t('biubox.perms', { list: status.permissions.join(', ') }) : t('biubox.permsNone')}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => { setEditingKey(true); setKey(''); setNote(null); }}
              disabled={busy}
              className={btn}
              title={t('biubox.replace')}
              aria-label={t('biubox.replace')}
              data-testid="biubox-key-add"
            >
              <Plus size={14} />
            </button>
            <button
              type="button"
              onClick={disconnect}
              disabled={busy}
              className="inline-flex items-center h-8 px-2.5 text-xs text-muted-foreground hover:text-destructive border border-border hover:border-destructive/50 transition-colors disabled:opacity-50"
              data-testid="biubox-disconnect"
            >
              {t('biubox.disconnect')}
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-muted-foreground">{t('biubox.label')}</span>
            <input type="password" autoComplete="off" spellCheck={false} placeholder="bbx_…" className={input} value={key} onChange={(e) => setKey(e.target.value)} data-testid="biubox-key" />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void send('PUT')} disabled={busy || !key.trim()} className="nebu-cta h-8 px-3.5 text-xs font-semibold disabled:opacity-50" data-testid="biubox-connect">
              {t(status?.connected ? 'biubox.replace' : 'biubox.connect')}
            </button>
            {status?.connected && editingKey && (
              <button type="button" onClick={() => { setEditingKey(false); setKey(''); }} disabled={busy} className={btn}>
                {t('common.cancel')}
              </button>
            )}
          </div>
        </div>
      )}

      {note && (
        <p role="status" className={`text-xs ${note.ok ? 'text-emerald-700 dark:text-[#4CC38A]' : 'text-red-700 dark:text-red-400'}`}>
          {note.text}
        </p>
      )}

      {status?.connected && (
        <div className="space-y-3 pt-4 border-t border-border" data-testid="biubox-hook">
          <div>
            <p className="text-sm font-semibold text-foreground">{t('biubox.hook.title')}</p>
            <p className="text-xs text-muted-foreground mt-0.5">{t('biubox.hook.hint')}</p>
          </div>
          <div className="flex items-center gap-2 bg-muted border border-border px-3 py-1.5">
            <code className="flex-1 text-xs text-foreground break-all" data-testid="biubox-hook-url">{status.webhookUrl}</code>
            <button type="button" onClick={copyUrl} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground shrink-0 transition-colors">
              <Copy size={12} />
              <span>{t('biubox.hook.copy')}</span>
            </button>
          </div>

          {status.hasWebhookSecret && !editingSecret ? (
            <div className="flex items-center justify-between gap-3 flex-wrap border border-border bg-muted/40 px-3.5 py-2.5">
              <div className="min-w-0 space-y-0.5" role="status" data-testid="biubox-hook-status">
                <div className="flex items-center gap-2 text-xs font-medium text-emerald-700 dark:text-[#4CC38A]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#4CC38A] shrink-0" aria-hidden="true" />
                  <span>{t('biubox.hook.on')}</span>
                  <span className="text-muted-foreground font-mono font-normal">••••••••</span>
                </div>
                <p className="text-xs text-muted-foreground">
                  {status.lastEventAt ? t('biubox.hook.last', { type: status.lastEventType === 'test' ? t('biubox.hook.test') : status.lastEventType ?? '—', date: new Date(status.lastEventAt).toLocaleString(lang === 'es' ? 'es-MX' : 'en-US', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) }) : t('biubox.hook.none')}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => { setEditingSecret(true); setSecret(''); setHookNote(null); }}
                  disabled={busy}
                  className={btn}
                  title={lang === 'es' ? 'Cambiar secreto' : 'Replace secret'}
                  aria-label={lang === 'es' ? 'Cambiar secreto' : 'Replace secret'}
                  data-testid="biubox-hook-add"
                >
                  <Plus size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => void sendSecret('DELETE')}
                  disabled={busy}
                  className="inline-flex items-center h-8 px-2.5 text-xs text-muted-foreground hover:text-destructive border border-border hover:border-destructive/50 transition-colors disabled:opacity-50"
                >
                  {t('biubox.hook.remove')}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              <p className="text-xs text-muted-foreground" role="status" data-testid="biubox-hook-status">
                {status.hasWebhookSecret ? t('biubox.hook.on') : t('biubox.hook.off')}
                {' · '}
                {status.lastEventAt ? t('biubox.hook.last', { type: status.lastEventType === 'test' ? t('biubox.hook.test') : status.lastEventType ?? '—', date: new Date(status.lastEventAt).toLocaleString(lang === 'es' ? 'es-MX' : 'en-US', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) }) : t('biubox.hook.none')}
              </p>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-muted-foreground">{t('biubox.hook.label')}</span>
                <input type="password" autoComplete="off" spellCheck={false} className={input} value={secret} onChange={(e) => setSecret(e.target.value)} data-testid="biubox-hook-secret" />
              </label>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => void sendSecret('PUT')} disabled={busy || !secret.trim()} className="nebu-cta h-8 px-3.5 text-xs font-semibold disabled:opacity-50" data-testid="biubox-hook-save">
                  {t('common.save')}
                </button>
                {status.hasWebhookSecret && editingSecret && (
                  <button type="button" onClick={() => { setEditingSecret(false); setSecret(''); }} disabled={busy} className={btn}>
                    {t('common.cancel')}
                  </button>
                )}
              </div>
            </div>
          )}

          {hookNote && (
            <p role="status" className={`text-xs ${hookNote.ok ? 'text-emerald-700 dark:text-[#4CC38A]' : 'text-red-700 dark:text-red-400'}`}>
              {hookNote.text}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
