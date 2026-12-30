import { useCallback, useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { SupabaseService } from '@/services/SupabaseService';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import { Working } from '../Working';

type State = { site: string; status: 'needs_publish' | 'connected' | 'failed'; error?: string | null; sitemap?: string | null; mineEmail?: string | null };
type Info = { configured?: boolean; url: string | null; hasSitemap: boolean; state: State | null; moved?: boolean };

async function call(projectId: string, path = '', body?: object) {
  const { Authorization } = await SupabaseService.getInstance().getAuthHeader();
  const res = await fetch(`/api/projects/${projectId}/search-console${path}`, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization }, body: body ? JSON.stringify(body) : undefined });
  return { ok: res.ok, data: await res.json().catch(() => ({})) };
}

/** B9c: Conectar el sitio publicado con Google Search Console (cuenta de Nebu). Dos toques: pedir código → publicar → confirmar. */
export function SearchConsolePanel({ projectId }: { projectId: string | null }) {
  const { t } = useForgeLang();
  const [info, setInfo] = useState<Info | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [ownerMsg, setOwnerMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [readFailed, setReadFailed] = useState(false);

  const load = useCallback(async () => {
    if (!projectId) return;
    const { ok, data } = await call(projectId).catch(() => ({ ok: false, data: {} }));
    if (ok) setInfo(data as Info);
    else setReadFailed(true);
  }, [projectId]);
  useEffect(() => { void load(); }, [load]);
  if (!projectId) return null;
  if (!info) return readFailed ? <p className="text-sm text-red-700 dark:text-red-400">{t('gsc.googleError')}</p> : <div className="bg-card border border-border p-5 flex justify-center"><Working label={t('common.loading')} /></div>;

  const errText = (code?: string) => (code === 'NOT_CONFIGURED' ? t('gsc.notConfigured') : code === 'NOT_PUBLISHED' ? t('gsc.unpublished') : t('gsc.googleError'));
  const connect = async () => {
    setBusy(true); setError(null);
    try {
      const { ok, data } = await call(projectId, '', {});
      if (!ok) { setError(errText(data.error)); return; }
      setInfo((i) => ({ ...(i as Info), ...data, moved: false }));
    } catch { setError(t('gsc.googleError')); } finally { setBusy(false); }
  };
  // B9c-2: a Google por un permiso corto; vuelve al editor con ?gsc=… (lo avisa StudioEngine).
  const addToMine = async () => {
    setBusy(true); setError(null);
    try {
      const { ok, data } = await call(projectId, '/mine', { returnTo: window.location.pathname });
      if (ok && data.url) { window.location.assign(data.url); return; }
      setError(errText(data.error));
    } catch { setError(t('gsc.googleError')); }
    setBusy(false);
  };
  const addOwner = async () => {
    setBusy(true); setOwnerMsg(null);
    try {
      const { ok, data } = await call(projectId, '/owner', { email });
      setOwnerMsg({
        text: ok ? t('gsc.ownerAdded', { email }) : data.error === 'BAD_EMAIL' ? t('gsc.badEmail') : `${t('gsc.googleError')}${data.why ? ` (${data.why})` : ''}`,
        ok,
      });
      if (ok) setEmail('');
    } catch { setOwnerMsg({ text: t('gsc.googleError'), ok: false }); } finally { setBusy(false); }
  };

  const s = info.state;
  const connected = s?.status === 'connected';
  const primaryBtn = 'nebu-cta h-9 px-4 text-sm font-semibold transition-colors disabled:opacity-50';
  const secondaryBtn = 'inline-flex items-center h-8 px-3 bg-secondary/40 hover:bg-accent text-foreground border border-border hover:border-foreground/50 text-xs font-medium transition-colors disabled:opacity-50';
  return (
    <div className="bg-card border border-border p-5 space-y-4">
      {!info.url && <p className="text-sm text-muted-foreground">{t('gsc.unpublished')}</p>}
      {info.url && info.configured === false && <p className="text-sm text-muted-foreground">{t('gsc.notConfigured')}</p>}
      {info.url && info.moved && <p className="text-sm text-amber-800 dark:text-amber-300">{t('gsc.moved', { url: info.url })}</p>}
      {s?.status === 'needs_publish' && <p className="text-sm text-amber-800 dark:text-amber-300">{t('gsc.needsPublish')}</p>}
      {s?.status === 'failed' && <p className="text-sm text-red-700 dark:text-red-400">{t('gsc.failed')}{s.error ? ` (${s.error})` : ''}</p>}
      {connected && (
        <div className="space-y-1.5 text-sm text-foreground">
          <p className="flex items-center gap-2 font-medium text-emerald-700 dark:text-[#4CC38A]">
            <span className="w-1.5 h-1.5 rounded-full bg-[#4CC38A] shrink-0" aria-hidden="true" />
            <span>{t('gsc.connected', { url: s.site })}</span>
          </p>
          <p className="text-xs text-muted-foreground">
            {s.sitemap === 'sent' ? t('gsc.sitemapSent') : s.sitemap ? `${t('gsc.sitemapFailed')} (${s.sitemap.replace(/^failed: /, '')})` : t('gsc.noSitemap')}
          </p>
          <a href={`https://search.google.com/search-console?resource_id=${encodeURIComponent(s.site)}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-foreground hover:text-primary underline transition-colors">
            {t('gsc.open')} <ExternalLink size={12} />
          </a>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{error}</p>}
      {info.url && info.configured !== false && (
        <div>
          <button type="button" disabled={busy} onClick={() => void connect()} className={connected ? secondaryBtn : primaryBtn}>
            {connected ? t('gsc.recheck') : s ? t('gsc.retry') : t('gsc.connect')}
          </button>
        </div>
      )}
      {connected && (
        <div className="pt-4 border-t border-border space-y-2">
          {s.mineEmail
            ? <p className="text-sm text-foreground">{t('gsc.mineDone', { email: s.mineEmail })}</p>
            : <p className="text-xs text-muted-foreground">{t('gsc.mineHint')}</p>}
          <button type="button" disabled={busy} onClick={() => void addToMine()} className={secondaryBtn}>{t(s.mineEmail ? 'gsc.mineOther' : 'gsc.mine')}</button>
        </div>
      )}
      {connected && (
        <div className="pt-4 border-t border-border space-y-2">
          <p className="text-xs text-muted-foreground">{t('gsc.ownerHint')}</p>
          <div className="flex gap-2 max-w-md">
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="cliente@gmail.com" aria-label={t('gsc.ownerHint')}
              className="flex-1 px-3 py-1.5 text-sm bg-muted border border-border text-foreground focus:border-primary focus:outline-none" />
            <button type="button" disabled={busy || !email} onClick={() => void addOwner()} className={secondaryBtn}>{t('gsc.addOwner')}</button>
          </div>
          {ownerMsg && (
            <p role="status" className={`text-xs ${ownerMsg.ok ? 'text-emerald-700 dark:text-[#4CC38A]' : 'text-red-700 dark:text-red-400'}`}>
              {ownerMsg.text}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
