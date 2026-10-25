import { useEffect, useState } from 'react';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import LoadingSquares from '../brand/LoadingSquares';
import type { ForgeKey } from '@/i18n/forge/en';
import { useBusy } from '@/utils/busyRegistry';
import { AccountEmailService, type AccountEmailDetails, type AccountEmailKind, type AccountEmailTexts } from '@/services/AccountEmailService';

const input = 'w-full bg-muted border border-border rounded px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none';
const btn = 'px-3 py-1.5 bg-secondary hover:bg-accent text-foreground border border-border rounded text-sm transition-colors disabled:opacity-50';

/** Correos de cuenta del sitio (confirmar cuenta, recuperar contraseña): estado, dominio, textos y prueba. Sólo en sitios con cuentas. */
export function AccountEmailSection({ projectId }: { projectId: string | null }) {
  const { t } = useForgeLang();
  const [info, setInfo] = useState<AccountEmailDetails | null>(null);
  const [texts, setTexts] = useState<AccountEmailTexts | null>(null);
  const [kind, setKind] = useState<AccountEmailKind>('confirmation');
  const [busy, setBusy] = useState<'retry' | 'save' | 'test' | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useBusy('email', busy !== null);

  const refresh = async () => {
    if (!projectId) return;
    const d = await AccountEmailService.details(projectId);
    setInfo(d);
    if (d.state === 'active') setTexts(await AccountEmailService.texts(projectId));
  };
  useEffect(() => { void refresh(); }, [projectId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!projectId) return null;
  if (!info) return <div className="flex items-center gap-2 text-xs text-muted-foreground"><LoadingSquares size={12} />{t('email.acct.loading')}</div>;
  if (info.state === 'none') return <p className="text-sm text-muted-foreground">{t('email.acct.none')}</p>;

  const setup = async () => {
    setBusy('retry'); setNote(null);
    const ok = await AccountEmailService.activate(projectId);
    await refresh();
    setNote(t(ok ? 'email.acct.activated' : 'email.acct.retryFailed'));
    setBusy(null);
  };
  const edit = (field: 'subject' | 'html', value: string) => setTexts((p) => (p ? { ...p, [kind]: { ...p[kind], [field]: value } } : p));
  const save = async () => {
    if (!texts) return;
    setBusy('save'); setNote(null);
    const code = await AccountEmailService.saveText(projectId, kind, texts[kind].subject, texts[kind].html);
    setNote(code ? t(`email.acct.err.${code}` as ForgeKey) : t('email.acct.saved'));
    setBusy(null);
  };
  const test = async () => {
    setBusy('test'); setNote(t('email.acct.testing'));
    const r = await AccountEmailService.sendTest(projectId, kind);
    setNote(t(`email.acct.test.${r}` as ForgeKey));
    setBusy(null);
  };

  const active = info.state === 'active';
  const switchDomain = active && info.verifiedDomain && info.verifiedDomain !== info.domain;

  return (
    <div className="bg-background/50 rounded-lg p-4 border border-border border-l-4 border-l-primary space-y-3">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm text-foreground">
          {t('email.acct.label')}: {t(active ? 'email.acct.active' : info.state === 'inactive' ? 'email.acct.inactive' : 'email.acct.unknown')}
          {active && info.domain ? ` · ${info.domain}` : ''}
        </span>
        {!active && <button onClick={setup} disabled={busy !== null} className={btn}>{t('email.acct.retry')}</button>}
        {switchDomain && <button onClick={setup} disabled={busy !== null} className={btn}>{t('email.acct.useDomain', { domain: info.verifiedDomain! })}</button>}
      </div>

      {active && texts && (
        <>
          <p className="text-xs font-medium text-muted-foreground">{t('email.acct.kindLabel')}</p>
          <div className="flex gap-2">
            {(['confirmation', 'recovery'] as const).map((k) => (
              <button key={k} onClick={() => { setKind(k); setNote(null); }} className={`${btn} ${kind === k ? 'border-primary' : ''}`}>{t(`email.acct.kind.${k}` as ForgeKey)}</button>
            ))}
          </div>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-muted-foreground">{t('email.acct.titleLabel')}</span>
            <input className={input} value={texts[kind].subject} onChange={(e) => edit('subject', e.target.value)} />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-muted-foreground">{t('email.acct.bodyLabel')}</span>
          <textarea className={`${input} font-mono resize-y`} rows={7} value={texts[kind].html} onChange={(e) => edit('html', e.target.value)} />
          </label>
          <p className="text-xs text-muted-foreground">{t('email.acct.vars')}</p>
          <div className="flex gap-2">
            <button onClick={save} disabled={busy !== null} className={btn}>{t('common.save')}</button>
            <button onClick={test} disabled={busy !== null} className={btn}>{t('email.acct.sendTest')}</button>
          </div>
        </>
      )}
      {note && <p role="status" className="text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}
