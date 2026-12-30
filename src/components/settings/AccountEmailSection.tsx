import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import LoadingSquares from '../brand/LoadingSquares';
import type { ForgeKey } from '@/i18n/forge/en';
import { useBusy } from '@/utils/busyRegistry';
import { AccountEmailService, type AccountEmailDetails, type AccountEmailKind, type AccountEmailTexts } from '@/services/AccountEmailService';
import { defaultDesign, previewHtml, renderDesign, type AccountEmailDesign } from '@/utils/accountEmailDesign.js';
import { platformService, type ProjectAsset } from '@/services/PlatformService';
import { AssetUploadButton } from '../studio/AssetUploadButton';
import { Working } from './Working';

const input = 'w-full bg-muted border border-border px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none';
const btn = 'inline-flex items-center justify-center gap-1.5 h-8 px-3 bg-secondary/40 hover:bg-accent text-foreground border border-border hover:border-foreground/50 text-xs font-medium transition-colors disabled:opacity-50';
const label = 'text-xs font-medium text-muted-foreground';
// Para correos: PNG/JPG/WebP (el SVG no lo muestran Gmail ni Outlook).
const LOGO_ACCEPT = 'image/jpeg,image/png,image/webp';
const MAX_POLLS = 90; // «verificando» se vuelve a mirar solo cada 10 s, hasta ~15 min

function Field({ text, children }: { text: string; children: React.ReactNode }) {
  return <label className="block space-y-1"><span className={label}>{text}</span>{children}</label>;
}

// Vista previa del HTML en modo avanzado: las variables propias con valores de relleno.
const previewAdvanced = (html: string) => html
  .replace(/\{\{\s*enlace\s*\}\}/g, '#').replace(/\{\{\s*correo\s*\}\}/g, 'tu@correo.com').replace(/\{\{\s*sitio\s*\}\}/g, 'Tu sitio');

/** El logo del correo: se elige entre los archivos del proyecto (los mismos de «Código → Archivos») o se sube uno; nunca se escribe una dirección. */
export function LogoField({ projectId, logo, onChange }: { projectId: string; logo: string; onChange: (url: string) => void }) {
  const { t } = useForgeLang();
  const [images, setImages] = useState<ProjectAsset[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    platformService.listAssets(projectId)
      .then((list) => { if (!cancelled) setImages(list.filter((a) => a.kind === 'image' && a.mime_type !== 'image/svg+xml')); })
      .catch(() => { /* sin lista: queda «Subir» */ });
    return () => { cancelled = true; };
  }, [projectId]);
  const nebu = defaultDesign('confirmation', '', window.location.origin).logo;
  const tile = (selected: boolean) => `w-14 h-14 border overflow-hidden flex items-center justify-center ${selected ? 'border-primary ring-1 ring-primary' : 'border-border hover:border-foreground/50'}`;
  return (
    <div className="space-y-2">
      <p className={label}>{t('email.acct.logoLabel')}</p>
      <div className="flex items-center gap-3 flex-wrap">
        <div className="w-16 h-16 border border-border bg-muted flex items-center justify-center overflow-hidden shrink-0">
          {logo ? <img src={logo} alt="" className="max-w-full max-h-full object-contain" /> : <span className="text-[10px] text-muted-foreground text-center px-1">{t('email.acct.logoNone')}</span>}
        </div>
        <AssetUploadButton
          projectId={projectId}
          accept={LOGO_ACCEPT}
          multiple={false}
          label={t('email.acct.logoUpload')}
          onStart={() => setMsg(null)}
          onUploaded={(asset) => { setImages((prev) => [asset, ...prev]); onChange(asset.public_url); }}
          onError={(m) => setMsg(t('assets.uploadFailed', { message: m }))}
        />
        {nebu && <button type="button" onClick={() => onChange(nebu)} className={btn}>{t('email.acct.logoNebu')}</button>}
        {logo && (
          <button type="button" onClick={() => onChange('')} className={btn}><X size={13} />{t('email.acct.logoRemove')}</button>
        )}
      </div>
      {images.length > 0 && (
        <>
          <p className="text-xs text-muted-foreground">{t('email.acct.logoPick')}</p>
          <div className="flex gap-2 flex-wrap">
            {images.slice(0, 18).map((a) => (
              <button key={a.id} type="button" title={a.original_name} onClick={() => onChange(a.public_url)} className={`${tile(logo === a.public_url)} bg-muted`}>
                <img src={a.public_url} alt="" className="max-w-full max-h-full object-contain" />
              </button>
            ))}
          </div>
        </>
      )}
      <p className="text-xs text-muted-foreground">{t('email.acct.logoPngNote')}</p>
      {msg && <p className="text-xs text-red-700 dark:text-red-400">{msg}</p>}
    </div>
  );
}

/** Correos de cuenta del sitio (confirmar cuenta, recuperar contraseña): estado, dominio de envío, diseño, textos y prueba. Sólo en sitios con cuentas. */
export function AccountEmailSection({ projectId }: { projectId: string | null }) {
  const { t } = useForgeLang();
  const [info, setInfo] = useState<AccountEmailDetails | null>(null);
  const [texts, setTexts] = useState<AccountEmailTexts | null>(null);
  const [kind, setKind] = useState<AccountEmailKind>('confirmation');
  const [advanced, setAdvanced] = useState(false);
  const [busy, setBusy] = useState<'retry' | 'save' | 'test' | 'domain' | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const polls = useRef(0);
  useBusy('email', busy !== null);

  const refreshDetails = async () => {
    if (projectId) setInfo(await AccountEmailService.details(projectId));
  };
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

  // «Verificando…» se mira solo cada 10 s (sin tocar lo que el usuario está editando) hasta que Resend verifique.
  const pending = (info?.candidates ?? []).filter((c) => c.state === 'pending').map((c) => c.domain);
  const pendingKey = pending.join(',');
  useEffect(() => {
    if (!projectId || !pendingKey) { polls.current = 0; return; }
    if (polls.current >= MAX_POLLS) return;
    const timer = setTimeout(async () => {
      polls.current += 1;
      for (const d of pendingKey.split(',')) await AccountEmailService.domain(projectId, 'check', d);
      await refreshDetails();
    }, 10000);
    return () => clearTimeout(timer);
  }, [projectId, pendingKey, info]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!projectId) return null;
  if (!info) return <div className="bg-card border border-border p-5"><Working label={t('email.acct.loading')} /></div>;
  if (info.state === 'none') return <div className="bg-card border border-border p-5 text-sm text-muted-foreground">{t('email.acct.none')}</div>;

  const start = (kindOfBusy: NonNullable<typeof busy>, key: ForgeKey) => { setBusy(kindOfBusy); setWorking(t(key)); setNote(null); };
  const stop = () => { setBusy(null); setWorking(null); };

  const setup = async () => {
    start('retry', 'email.acct.working.retry');
    const ok = await AccountEmailService.activate(projectId);
    await refresh();
    setNote(t(ok ? 'email.acct.activated' : 'email.acct.retryFailed'));
    stop();
  };
  // Enviar desde el dominio propio. none → «Preparar» (Resend + registros en Cloudflare); pending/failed → «Revisar»;
  // verified → «Usar este dominio» (cambia el remitente y rota la llave de este proyecto).
  const domainAction = async (domain: string, state: string) => {
    start('domain', state === 'verified' ? 'email.acct.working.use' : state === 'none' ? 'email.acct.working.prepare' : 'email.acct.working.check');
    if (state === 'verified') {
      const ok = await AccountEmailService.activate(projectId, domain);
      await refreshDetails();
      setNote(ok ? t('email.acct.domain.switched', { domain }) : t('email.acct.retryFailed'));
    } else {
      polls.current = 0;
      const r = await AccountEmailService.domain(projectId, state === 'none' ? 'prepare' : 'check', domain);
      if ('error' in r) setNote(r.error);
      else {
        await refreshDetails();
        setNote(t(r.state === 'verified' ? 'email.acct.domain.verified' : 'email.acct.domain.pending'));
      }
    }
    stop();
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
    start('save', 'email.acct.working.save');
    const code = await AccountEmailService.saveText(projectId, kind, mine.subject, advanced || !mine.design ? { html: mine.html } : { design: mine.design });
    setNote(code ? t(`email.acct.err.${code}` as ForgeKey) : t('email.acct.saved'));
    if (!code) await refresh();
    stop();
  };
  const test = async () => {
    start('test', 'email.acct.testing');
    const r = await AccountEmailService.sendTest(projectId, kind);
    setNote(t(`email.acct.test.${r}` as ForgeKey));
    stop();
  };

  const active = info.state === 'active';
  const cur = texts?.[kind];
  const d = cur?.design ?? null;
  const preview = cur ? (advanced || !d ? previewAdvanced(cur.html) : previewHtml(renderDesign(d))) : '';

  return (
    <div className="bg-card p-5 border border-border space-y-4">
      <div className="flex items-center justify-between gap-3 pb-3 border-b border-border">
        <span className="inline-flex items-center gap-2 text-sm font-medium text-foreground">
          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${active ? 'bg-[#4CC38A]' : 'bg-muted-foreground/40'}`} aria-hidden="true" />
          <span>
            {t('email.acct.label')}: {t(active ? 'email.acct.active' : info.state === 'inactive' ? 'email.acct.inactive' : 'email.acct.unknown')}
            {active && info.domain ? ` · ${info.domain}` : ''}
          </span>
        </span>
        {!active && <button type="button" onClick={setup} disabled={busy !== null} className="nebu-cta h-8 px-3 text-xs font-semibold">{t('email.acct.retry')}</button>}
      </div>

      {active && (
        <div className="space-y-2 pb-3 border-b border-border">
          <p className={label}>{t('email.acct.domain.title')}</p>
          {info.candidates.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t('email.acct.domain.none')}</p>
          ) : (
            info.candidates.map((c) => (
              <div key={c.domain} className="flex items-center gap-3 text-sm">
                <span className="flex-1 font-mono text-foreground">{c.domain}{c.domain === info.domain ? ` · ${t('email.acct.domain.current')}` : ''}</span>
                {c.state === 'pending' ? (
                  <span className="flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-300"><LoadingSquares size={12} /><span>{t('email.acct.domain.state.pending')}</span></span>
                ) : (
                  <span className="text-xs text-muted-foreground">{t(`email.acct.domain.state.${c.state}` as ForgeKey)}</span>
                )}
                {c.domain !== info.domain && (
                  <button type="button" onClick={() => void domainAction(c.domain, c.state)} disabled={busy !== null} className={btn}>
                    {t(`email.acct.domain.action.${c.state}` as ForgeKey)}
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {active && !cur && <Working label={t('email.acct.loading')} />}

      {active && cur && (
        <>
          <div className="flex gap-1 border-b border-border pb-px">
            {(['confirmation', 'recovery'] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => pick(k)}
                className={`px-3 py-2 text-xs font-medium border-b-2 -mb-px transition-colors ${
                  kind === k ? 'border-primary text-foreground font-semibold' : 'border-transparent text-muted-foreground hover:text-foreground'
                }`}
              >
                {t(`email.acct.kind.${k}` as ForgeKey)}
              </button>
            ))}
          </div>

          <div className="grid gap-5 xl:grid-cols-2 items-start">
            <div className="space-y-3 min-w-0">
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
                    {d && <button type="button" onClick={() => setAdvanced(false)} className={btn}>{t('email.acct.simple')}</button>}
                    {!d && <button type="button" onClick={restore} className={btn}>{t('email.acct.restore')}</button>}
                  </div>
                </>
              ) : (
                <>
                  <Field text={t('email.acct.titleLabel')}><input className={input} value={d.title} onChange={(e) => patchDesign({ title: e.target.value })} /></Field>
                  <Field text={t('email.acct.messageLabel')}><textarea className={`${input} resize-y`} rows={3} value={d.message} onChange={(e) => patchDesign({ message: e.target.value })} /></Field>
                  <Field text={t('email.acct.buttonLabel')}><input className={input} value={d.button} onChange={(e) => patchDesign({ button: e.target.value })} /></Field>
                  <Field text={t('email.acct.noteLabel')}><input className={input} value={d.note} onChange={(e) => patchDesign({ note: e.target.value })} /></Field>
                  <div className="pt-2 border-t border-border space-y-3">
                    <p className="text-xs font-semibold text-foreground">{t('email.acct.styleLabel')}</p>
                    <div className="grid grid-cols-2 gap-3">
                      <Field text={t('email.acct.bandLabel')}>
                        <input type="color" className="h-9 w-full bg-muted border border-border" value={d.band} onChange={(e) => patchTheme({ band: e.target.value })} />
                      </Field>
                      <Field text={t('email.acct.accentLabel')}>
                        <input type="color" className="h-9 w-full bg-muted border border-border" value={d.accent} onChange={(e) => patchTheme({ accent: e.target.value })} />
                      </Field>
                    </div>
                    <LogoField projectId={projectId} logo={d.logo} onChange={(url) => patchTheme({ logo: url })} />
                    <Field text={t('email.acct.footerLabel')}><input className={input} value={d.footer} onChange={(e) => patchTheme({ footer: e.target.value })} /></Field>
                    <p className="text-xs text-muted-foreground">{t('email.acct.varCorreo')}</p>
                    <button type="button" onClick={() => setAdvanced(true)} className={btn}>{t('email.acct.advanced')}</button>
                  </div>
                </>
              )}

              <div className="flex items-center gap-2.5 flex-wrap pt-2">
                <button type="button" onClick={save} disabled={busy !== null} className="nebu-cta h-9 px-4 text-sm font-semibold disabled:opacity-50">{t('common.save')}</button>
                <button type="button" onClick={test} disabled={busy !== null} className="inline-flex items-center h-9 px-3.5 text-sm font-medium bg-secondary/40 hover:bg-accent text-foreground border border-border hover:border-foreground/50 transition-colors disabled:opacity-50">{t('email.acct.sendTest')}</button>
              </div>
              {working && <Working label={working} />}
              {note && !working && <p role="status" className="text-xs text-muted-foreground">{note}</p>}
            </div>

            <div className="space-y-1.5 min-w-0 xl:sticky xl:top-0">
              <p className={label}>{t('email.acct.previewLabel')}</p>
              <iframe title={t('email.acct.previewLabel')} sandbox="" srcDoc={preview} className="w-full h-[460px] border border-border bg-white" />
            </div>
          </div>
        </>
      )}
      {!cur && working && <Working label={working} />}
      {!cur && note && !working && <p role="status" className="text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}
