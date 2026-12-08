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
  const [ownerMsg, setOwnerMsg] = useState<string | null>(null);
  const [readFailed, setReadFailed] = useState(false);

  const load = useCallback(async () => {
    if (!projectId) return;
    const { ok, data } = await call(projectId).catch(() => ({ ok: false, data: {} }));
    if (ok) setInfo(data as Info);
    else setReadFailed(true);
  }, [projectId]);
  useEffect(() => { void load(); }, [load]);
  if (!projectId) return null;
  if (!info) return readFailed ? <p className="text-sm text-red-500">{t('gsc.googleError')}</p> : <div className="flex justify-center py-6"><Working label={t('common.loading')} /></div>;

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
      setOwnerMsg(ok ? t('gsc.ownerAdded', { email }) : data.error === 'BAD_EMAIL' ? t('gsc.badEmail') : `${t('gsc.googleError')}${data.why ? ` (${data.why})` : ''}`);
      if (ok) setEmail('');
    } catch { setOwnerMsg(t('gsc.googleError')); } finally { setBusy(false); }
  };

  const s = info.state;
  const btn = 'nebu-cta px-4 py-2 bg-primary hover:bg-primary/90 text-white text-sm rounded-lg transition-colors disabled:opacity-50';
  return (
    <div className="bg-background/50 border border-border border-l-4 border-l-primary rounded-xl p-4 space-y-3">
      {!info.url && <p className="text-sm text-foreground">{t('gsc.unpublished')}</p>}
      {info.url && info.configured === false && <p className="text-sm text-foreground">{t('gsc.notConfigured')}</p>}
      {info.url && info.moved && <p className="text-sm text-foreground">{t('gsc.moved', { url: info.url })}</p>}
      {s?.status === 'needs_publish' && <p className="text-sm text-foreground">{t('gsc.needsPublish')}</p>}
      {s?.status === 'failed' && <p className="text-sm text-red-500">{t('gsc.failed')}{s.error ? ` (${s.error})` : ''}</p>}
      {s?.status === 'connected' && (
        <div className="space-y-1 text-sm text-foreground">
          <p className="font-medium">{t('gsc.connected', { url: s.site })}</p>
          <p className="text-xs text-muted-foreground">
            {s.sitemap === 'sent' ? t('gsc.sitemapSent') : s.sitemap ? `${t('gsc.sitemapFailed')} (${s.sitemap.replace(/^failed: /, '')})` : t('gsc.noSitemap')}
          </p>
          <a href={`https://search.google.com/search-console?resource_id=${encodeURIComponent(s.site)}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs underline">
            {t('gsc.open')} <ExternalLink size={12} />
          </a>
        </div>
      )}
      {error && <p className="text-sm text-red-500">{error}</p>}
      {info.url && info.configured !== false && (
        <button type="button" disabled={busy} onClick={() => void connect()} className={btn}>
          {s?.status === 'connected' ? t('gsc.recheck') : s ? t('gsc.retry') : t('gsc.connect')}
        </button>
      )}
      {s?.status === 'connected' && (
        <div className="space-y-1">
          {s.mineEmail
            ? <p className="text-sm text-foreground">{t('gsc.mineDone', { email: s.mineEmail })}</p>
            : <p className="text-xs text-muted-foreground">{t('gsc.mineHint')}</p>}
          <button type="button" disabled={busy} onClick={() => void addToMine()} className={btn}>{t(s.mineEmail ? 'gsc.mineOther' : 'gsc.mine')}</button>
        </div>
      )}
      {s?.status === 'connected' && (
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">{t('gsc.ownerHint')}</p>
          <div className="flex gap-2">
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="cliente@gmail.com" aria-label={t('gsc.ownerHint')}
              className="flex-1 px-3 py-2 text-sm bg-background border border-border rounded-lg text-foreground" />
            <button type="button" disabled={busy || !email} onClick={() => void addOwner()} className={btn}>{t('gsc.addOwner')}</button>
          </div>
          {ownerMsg && <p className="text-xs text-foreground">{ownerMsg}</p>}
        </div>
      )}
    </div>
  );
}
