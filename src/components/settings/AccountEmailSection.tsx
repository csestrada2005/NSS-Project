import { useEffect, useState } from 'react';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import LoadingSquares from '../brand/LoadingSquares';
import type { ForgeKey } from '@/i18n/forge/en';
import { useBusy } from '@/utils/busyRegistry';
import { AccountEmailService, type AccountEmailDetails, type AccountEmailKind, type AccountEmailTexts } from '@/services/AccountEmailService';
import { defaultDesign, previewHtml, renderDesign, type AccountEmailDesign } from '@/utils/accountEmailDesign.js';

const input = 'w-full bg-muted border border-border rounded px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none';
const btn = 'px-3 py-1.5 bg-secondary hover:bg-accent text-foreground border border-border rounded text-sm transition-colors disabled:opacity-50';
const label = 'text-xs font-medium text-muted-foreground';

function Field({ text, children }: { text: string; children: React.ReactNode }) {
  return <label className="block space-y-1"><span className={label}>{text}</span>{children}</label>;
}

// Vista previa del HTML en modo avanzado: las variables propias con valores de relleno.
const previewAdvanced = (html: string) => html
  .replace(/\{\{\s*enlace\s*\}\}/g, '#').replace(/\{\{\s*correo\s*\}\}/g, 'tu@correo.com').replace(/\{\{\s*sitio\s*\}\}/g, 'Tu sitio');

/** Correos de cuenta del sitio (confirmar cuenta, recuperar contraseña): estado, diseño, textos y prueba. Sólo en sitios con cuentas. */
export function AccountEmailSection({ projectId }: { projectId: string | null }) {
  const { t } = useForgeLang();
  const [info, setInfo] = useState<AccountEmailDetails | null>(null);
  const [texts, setTexts] = useState<AccountEmailTexts | null>(null);
  const [kind, setKind] = useState<AccountEmailKind>('confirmation');
  const [advanced, setAdvanced] = useState(false);
  const [busy, setBusy] = useState<'retry' | 'save' | 'test' | 'domain' | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useBusy('email', busy !== null);

  const refresh = async () => {
    if (!projectId) return;
    const d = await AccountEmailService.details(projectId);
    setInfo(d);
    if (d.state === 'active') {
      const next = await AccountEmailService.texts(projectId);
      setTexts(next);
      if (next) setAdvanced(!next[kind].design);
    }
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
  // F3: enviar desde el dominio propio. none → «Preparar» (Resend + registros en Cloudflare); pending/failed → «Revisar»;
  // verified → «Usar este dominio» (cambia el remitente y rota la llave de este proyecto).
  const domainAction = async (domain: string, state: string) => {
    setBusy('domain'); setNote(null);
    if (state === 'verified') {
      const ok = await AccountEmailService.activate(projectId, domain);
      await refresh();
      setNote(ok ? t('email.acct.domain.switched', { domain }) : t('email.acct.retryFailed'));
    } else {
      const r = await AccountEmailService.domain(projectId, state === 'none' ? 'prepare' : 'check', domain);
      if ('error' in r) setNote(r.error);
      else {
        await refresh();
        setNote(t(r.state === 'verified' ? 'email.acct.domain.verified' : 'email.acct.domain.pending'));
      }
    }
    setBusy(null);
  };
  const pick = (k: AccountEmailKind) => { setKind(k); setNote(null); if (texts) setAdvanced(!texts[k].design); };
  const patchText = (patch: Partial<AccountEmailTexts[AccountEmailKind]>) => setTexts((p) => (p ? { ...p, [kind]: { ...p[kind], ...patch } } : p));
  const patchDesign = (patch: Partial<AccountEmailDesign>) => {
    const d = texts?.[kind].design;
    if (d) patchText({ design: { ...d, ...patch } });
  };
  // Logo, colores y pie son del estilo del sitio: se ven iguales en los dos correos (el servidor los reparte al guardar).
  const patchTheme = (patch: Partial<Pick<AccountEmailDesign, 'logo' | 'band' | 'accent' | 'footer'>>) =>
    setTexts((p) => (p ? Object.fromEntries((Object.keys(p) as AccountEmailKind[]).map((k) => [k, p[k].design ? { ...p[k], design: { ...p[k].design!, ...patch } } : p[k]])) as AccountEmailTexts : p));
  const restore = () => {
    const other = kind === 'confirmation' ? 'recovery' : 'confirmation';
    const site = texts?.[other].design?.title ?? 'Tu sitio';
    patchText({ design: defaultDesign(kind, site, window.location.origin) });
    setAdvanced(false);
  };
  const save = async () => {
    const mine = texts?.[kind];
    if (!mine) return;
    setBusy('save'); setNote(null);
    const code = await AccountEmailService.saveText(projectId, kind, mine.subject, advanced || !mine.design ? { html: mine.html } : { design: mine.design });
    setNote(code ? t(`email.acct.err.${code}` as ForgeKey) : t('email.acct.saved'));
    if (!code) await refresh();
    setBusy(null);
  };
  const test = async () => {
    setBusy('test'); setNote(t('email.acct.testing'));
    const r = await AccountEmailService.sendTest(projectId, kind);
    setNote(t(`email.acct.test.${r}` as ForgeKey));
    setBusy(null);
  };

  const active = info.state === 'active';
  const cur = texts?.[kind];
  const d = cur?.design ?? null;
  const preview = cur ? (advanced || !d ? previewAdvanced(cur.html) : previewHtml(renderDesign(d))) : '';

  return (
    <div className="bg-background/50 rounded-lg p-4 border border-border border-l-4 border-l-primary space-y-3">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm text-foreground">
          {t('email.acct.label')}: {t(active ? 'email.acct.active' : info.state === 'inactive' ? 'email.acct.inactive' : 'email.acct.unknown')}
          {active && info.domain ? ` · ${info.domain}` : ''}
        </span>
        {!active && <button onClick={setup} disabled={busy !== null} className={btn}>{t('email.acct.retry')}</button>}
      </div>

      {active && (
        <div className="space-y-2">
          <p className={label}>{t('email.acct.domain.title')}</p>
          {info.candidates.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t('email.acct.domain.none')}</p>
          ) : (
            info.candidates.map((c) => (
              <div key={c.domain} className="flex items-center gap-3 text-sm">
                <span className="flex-1 font-mono text-foreground">{c.domain}{c.domain === info.domain ? ` · ${t('email.acct.domain.current')}` : ''}</span>
                <span className="text-xs text-muted-foreground">{t(`email.acct.domain.state.${c.state}` as ForgeKey)}</span>
                {c.domain !== info.domain && (
                  <button onClick={() => void domainAction(c.domain, c.state)} disabled={busy !== null} className={btn}>
                    {t(`email.acct.domain.action.${c.state}` as ForgeKey)}
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {active && cur && (
        <>
          <p className={label}>{t('email.acct.kindLabel')}</p>
          <div className="flex gap-2">
            {(['confirmation', 'recovery'] as const).map((k) => (
              <button key={k} onClick={() => pick(k)} className={`${btn} ${kind === k ? 'border-primary' : ''}`}>{t(`email.acct.kind.${k}` as ForgeKey)}</button>
            ))}
          </div>

          <Field text={t('email.acct.subjectLabel')}>
            <input className={input} value={cur.subject} onChange={(e) => patchText({ subject: e.target.value })} />
          </Field>

          {advanced || !d ? (
            <>
              {!d && <p className="text-xs text-muted-foreground">{t('email.acct.ownHtml')}</p>}
              <Field text={t('email.acct.bodyLabel')}>
                <textarea className={`${input} font-mono resize-y`} rows={9} value={cur.html} onChange={(e) => patchText({ html: e.target.value })} />
              </Field>
              <p className="text-xs text-muted-foreground">{t('email.acct.vars')}</p>
              <div className="flex gap-2">
                {d && <button onClick={() => setAdvanced(false)} className={btn}>{t('email.acct.simple')}</button>}
                {!d && <button onClick={restore} className={btn}>{t('email.acct.restore')}</button>}
              </div>
            </>
          ) : (
            <>
              <Field text={t('email.acct.titleLabel')}><input className={input} value={d.title} onChange={(e) => patchDesign({ title: e.target.value })} /></Field>
              <Field text={t('email.acct.messageLabel')}><textarea className={`${input} resize-y`} rows={3} value={d.message} onChange={(e) => patchDesign({ message: e.target.value })} /></Field>
              <Field text={t('email.acct.buttonLabel')}><input className={input} value={d.button} onChange={(e) => patchDesign({ button: e.target.value })} /></Field>
              <Field text={t('email.acct.noteLabel')}><input className={input} value={d.note} onChange={(e) => patchDesign({ note: e.target.value })} /></Field>
              <p className="text-xs font-medium text-foreground pt-1">{t('email.acct.styleLabel')}</p>
              <div className="grid grid-cols-2 gap-3">
                <Field text={t('email.acct.bandLabel')}>
                  <input type="color" className="h-9 w-full bg-muted border border-border rounded" value={d.band} onChange={(e) => patchTheme({ band: e.target.value })} />
                </Field>
                <Field text={t('email.acct.accentLabel')}>
                  <input type="color" className="h-9 w-full bg-muted border border-border rounded" value={d.accent} onChange={(e) => patchTheme({ accent: e.target.value })} />
                </Field>
              </div>
              <Field text={t('email.acct.logoLabel')}><input className={input} value={d.logo} placeholder="https://" onChange={(e) => patchTheme({ logo: e.target.value })} /></Field>
              <Field text={t('email.acct.footerLabel')}><input className={input} value={d.footer} onChange={(e) => patchTheme({ footer: e.target.value })} /></Field>
              <p className="text-xs text-muted-foreground">{t('email.acct.varCorreo')}</p>
              <button onClick={() => setAdvanced(true)} className={btn}>{t('email.acct.advanced')}</button>
            </>
          )}

          <p className={label}>{t('email.acct.previewLabel')}</p>
          <iframe title={t('email.acct.previewLabel')} sandbox="" srcDoc={preview} className="w-full h-[460px] rounded border border-border bg-white" />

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
