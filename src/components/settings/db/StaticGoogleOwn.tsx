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
          <code className="text-xs font-mono bg-accent rounded px-2 py-1 break-all flex-1">{v}</code>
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
    <div className="bg-background/50 border border-border border-l-4 border-l-primary rounded-xl p-4 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-medium text-foreground">{t('googleOwn.title')}</h3>
        <span className="text-xs text-muted-foreground">{own.configured ? t('googleOwn.statusOwn', { hint: own.clientIdHint ?? '' }) : t('googleOwn.statusWyrd')}</span>
      </div>
      <p className="text-xs text-muted-foreground">{t('googleOwn.intro')}</p>
      <p className="text-xs text-foreground">{own.customDomain ? t('googleOwn.domainOk', { domain: own.customDomain }) : t('googleOwn.noDomain')}</p>

      {own.configured ? (
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(() => platformService.staticGoogleOwnOff(projectId), 'googleOwn.backFailed')}>{t('googleOwn.back')}</Button>
      ) : (
        <>
          {!own.conditions.confirmEmail && (
            <div className="space-y-2">
              <p className="text-xs text-foreground">{emailActive ? t('googleOwn.needConfirm') : t('googleOwn.needMail')}</p>
              {emailActive && (
                <Button size="sm" disabled={busy} onClick={() => void run(async () => (await platformService.staticAuthSetConfirmation(projectId, true)) === true, 'googleOwn.saveFailed')}>{t('googleOwn.enableConfirm')}</Button>
              )}
            </div>
          )}
          {own.conditions.unverified > 0 && (
            <div className="space-y-2">
              <p className="text-xs text-foreground">{t('googleOwn.unverified', { count: own.conditions.unverified })}</p>
              <p className="text-xs text-muted-foreground">{t('googleOwn.requireResetHint')}</p>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(async () => (await platformService.staticGoogleOwnRequireReset(projectId)) !== null, 'googleOwn.resetFailed')}>{t('googleOwn.requireReset')}</Button>
            </div>
          )}

          <div className="space-y-2 text-xs text-foreground">
            <p>{t('googleOwn.step.a')}</p>
            <p>{t('googleOwn.step.b')}</p>
            <CopyRow label={t('googleOwn.domains')} values={own.values.authorizedDomains} />
            <p>{t('googleOwn.step.c')}</p>
            <CopyRow label={t('googleOwn.origins')} values={own.values.jsOrigins} />
            <CopyRow label={t('googleOwn.redirect')} values={[own.values.redirectUri]} />
            <p>{t('googleOwn.step.d')}</p>
          </div>
          <div className="space-y-2">
            <input className="w-full text-xs bg-background border border-border rounded-md px-2 py-1.5 font-mono" placeholder={t('googleOwn.clientId')} aria-label={t('googleOwn.clientId')} value={clientId} onChange={(e) => setClientId(e.target.value.trim())} autoComplete="off" />
            <input className="w-full text-xs bg-background border border-border rounded-md px-2 py-1.5 font-mono" type="password" placeholder={t('googleOwn.clientSecret')} aria-label={t('googleOwn.clientSecret')} value={secret} onChange={(e) => setSecret(e.target.value.trim())} autoComplete="off" />
            <p className="text-xs text-muted-foreground">{t('googleOwn.secretNote')}</p>
            <Button size="sm" disabled={busy || !ready || !clientId || !secret} onClick={() => void run(() => platformService.staticGoogleOwnSave(projectId, clientId, secret), 'googleOwn.saveFailed', 'googleOwn.saved')}>{t('googleOwn.save')}</Button>
          </div>
          <p className="text-xs text-foreground">{t('googleOwn.step.e')}</p>
          <p className="text-xs text-muted-foreground">{t('googleOwn.logoNote')}</p>
        </>
      )}
    </div>
  );
}
