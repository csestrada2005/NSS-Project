import { useCallback, useEffect, useState } from 'react';
import { Copy } from 'lucide-react';
import { platformService } from '@/services/PlatformService';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import { Button } from '@/components/ui/button';
import { wyrdToast as toast } from '@/utils/wyrdToast';

type Own = NonNullable<Awaited<ReturnType<typeof platformService.staticGoogleOwn>>>;

function CopyRow({ label, values }: { label: string; values: string[] }) {
  const { t } = useForgeLang();
  const copy = (v: string) => { void navigator.clipboard?.writeText(v).then(() => toast.success(t('googleOwn.copied')), () => {}); };
  return (
    <div className="space-y-1">
      <p className="text-xs text-muted-foreground">{label}</p>
      {values.length === 0 && <p className="text-xs text-muted-foreground">—</p>}
      {values.map((v) => (
        <div key={v} className="flex items-center gap-2">
          <code className="text-xs font-mono bg-muted border border-border px-2.5 py-1.5 break-all flex-1 text-foreground">{v}</code>
          <Button size="sm" variant="outline" onClick={() => copy(v)} aria-label={`${t('googleOwn.copy')} ${v}`}><Copy size={12} /></Button>
        </div>
      ))}
    </div>
  );
}

/**
 * D3c: Ajustes → Base de datos → Usuarios → «Usar el Google de este negocio». El dueño pega el ID y el secreto de un permiso de Google
 * a nombre del negocio. El secreto vive solo en este campo mientras se escribe: se envía una vez y se borra; Wyrd no lo guarda.
 */
export function StaticGoogleOwn({ projectId, emailActive, onChanged }: { projectId: string; emailActive: boolean; onChanged: () => void }) {
  const { t } = useForgeLang();
  const [own, setOwn] = useState<Own | null | undefined>(undefined);
  const [clientId, setClientId] = useState('');
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => { setOwn(await platformService.staticGoogleOwn(projectId)); }, [projectId]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {                                                        // reactiva: al volver a esta pestaña (p. ej. tras conectar un dominio) se lee de nuevo
    const again = () => { if (document.visibilityState !== 'hidden') void load(); };
    window.addEventListener('focus', again);
    document.addEventListener('visibilitychange', again);
    return () => { window.removeEventListener('focus', again); document.removeEventListener('visibilitychange', again); };
  }, [load]);

  if (!own) return null;
  const ready = own.conditions.confirmEmail && own.conditions.unverified === 0;

  const run = async (job: () => Promise<boolean>, failKey: 'googleOwn.saveFailed' | 'googleOwn.resetFailed' | 'googleOwn.backFailed', okKey?: 'googleOwn.saved') => {
    setBusy(true);
    const ok = await job();
    setBusy(false);
    if (!ok) toast.error(t(failKey)); else if (okKey) toast.success(t(okKey));
    setSecret('');
    await load();
    onChanged();
  };

  return (
    <div className="bg-card border border-border p-5 space-y-3">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h3 className="text-sm font-semibold text-foreground">{t('googleOwn.title')}</h3>
        <span className={`inline-flex items-center gap-1.5 text-xs ${own.configured ? 'text-emerald-700 dark:text-[#4CC38A] font-medium' : 'text-muted-foreground'}`}>
          <span className={`w-1.5 h-1.5 rounded-full ${own.configured ? 'bg-[#4CC38A]' : 'bg-muted-foreground/40'}`} aria-hidden="true" />
          {own.configured ? t('googleOwn.statusOwn', { hint: own.clientIdHint ?? '' }) : t('googleOwn.statusWyrd')}
        </span>
      </div>
      <p className="text-xs text-muted-foreground">{own.customDomain ? t('googleOwn.domainOk', { domain: own.customDomain }) : t('googleOwn.noDomain')}</p>

      {own.configured ? (
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(() => platformService.staticGoogleOwnOff(projectId), 'googleOwn.backFailed')}>{t('googleOwn.back')}</Button>
      ) : (
        <>
          {!own.conditions.confirmEmail && (
            <div className="space-y-2 p-3 bg-amber-500/[0.08] border border-amber-600/35 dark:border-amber-500/30">
              <p className="text-xs text-amber-900 dark:text-amber-200">{emailActive ? t('googleOwn.needConfirm') : t('googleOwn.needMail')}</p>
              {emailActive && (
                <Button size="sm" disabled={busy} onClick={() => void run(async () => (await platformService.staticAuthSetConfirmation(projectId, true)) === true, 'googleOwn.saveFailed')}>{t('googleOwn.enableConfirm')}</Button>
              )}
            </div>
          )}
          {own.conditions.unverified > 0 && (
            <div className="space-y-2 p-3 bg-amber-500/[0.08] border border-amber-600/35 dark:border-amber-500/30">
              <p className="text-xs text-amber-900 dark:text-amber-200">{t('googleOwn.unverified', { count: own.conditions.unverified })}</p>
              <p className="text-xs text-muted-foreground">{t('googleOwn.requireResetHint')}</p>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(async () => (await platformService.staticGoogleOwnRequireReset(projectId)) !== null, 'googleOwn.resetFailed')}>{t('googleOwn.requireReset')}</Button>
            </div>
          )}

          <div className="space-y-2.5 text-xs text-foreground pt-2 border-t border-border">
            <p>{t('googleOwn.step.a')}</p>
            <p>{t('googleOwn.step.b')}</p>
            <CopyRow label={t('googleOwn.domains')} values={own.values.authorizedDomains} />
            <p>{t('googleOwn.step.c')}</p>
            <CopyRow label={t('googleOwn.origins')} values={own.values.jsOrigins} />
            <CopyRow label={t('googleOwn.redirect')} values={[own.values.redirectUri]} />
            <p>{t('googleOwn.step.d')}</p>
          </div>
          <div className="space-y-2 pt-2">
            <input className="w-full text-xs bg-muted border border-border px-3 py-2 font-mono text-foreground focus:border-primary focus:outline-none" placeholder={t('googleOwn.clientId')} aria-label={t('googleOwn.clientId')} value={clientId} onChange={(e) => setClientId(e.target.value.trim())} autoComplete="off" />
            <input className="w-full text-xs bg-muted border border-border px-3 py-2 font-mono text-foreground focus:border-primary focus:outline-none" type="password" placeholder={t('googleOwn.clientSecret')} aria-label={t('googleOwn.clientSecret')} value={secret} onChange={(e) => setSecret(e.target.value.trim())} autoComplete="off" />
            <p className="text-xs text-muted-foreground">{t('googleOwn.secretNote')}</p>
            <Button size="sm" disabled={busy || !ready || !clientId || !secret} onClick={() => void run(() => platformService.staticGoogleOwnSave(projectId, clientId, secret), 'googleOwn.saveFailed', 'googleOwn.saved')}>{t('googleOwn.save')}</Button>
          </div>
          <p className="text-xs text-muted-foreground">{t('googleOwn.step.e')}</p>
          <p className="text-xs text-muted-foreground">{t('googleOwn.logoNote')}</p>
        </>
      )}
    </div>
  );
}
