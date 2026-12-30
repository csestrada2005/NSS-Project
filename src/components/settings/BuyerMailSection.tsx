import { useEffect, useState } from 'react';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import type { ForgeKey } from '@/i18n/forge/en';
import { SupabaseService } from '@/services/SupabaseService';
import { useBusy } from '@/utils/busyRegistry';
import { DEFAULT_BAND, DEFAULT_BG, MAIL_EVENTS, MAIL_LIMITS, MAIL_VARS, renderSiteMail, unknownVars, type MailEvent, type SiteLook, type SiteMailTemplate } from '@/utils/siteMailTemplate.js';
import { Working } from './Working';

const input = 'w-full bg-muted border border-border px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none';
const label = 'text-xs font-medium text-muted-foreground';

type Draft = Omit<SiteMailTemplate, 'event'>;
interface Loaded { negocio: string; look: SiteLook; owner: { subject: string; html: string } | null; sample: Record<MailEvent, Record<string, string>>; uses: Record<MailEvent, boolean>; saved: Record<MailEvent, boolean>; drafts: Record<MailEvent, Draft> }

async function call(path: string, init: RequestInit = {}) {
  const { Authorization } = await SupabaseService.getInstance().getAuthHeader();
  const r = await fetch(path, { ...init, headers: { 'Content-Type': 'application/json', Authorization } });
  return { ok: r.ok, body: await r.json().catch(() => ({})) };
}

/** WNN2 · Ajustes → Correo: los correos fijos al comprador (pedido pagado, acuse, cita). Solo con SITE_MAIL_EVENTS_ENABLED. */
export function BuyerMailSection({ projectId }: { projectId: string }) {
  const { t } = useForgeLang();
  const [data, setData] = useState<Loaded | null | 'off'>(null);
  const [event, setEvent] = useState<MailEvent>('order_paid');
  const [busy, setBusy] = useState<'save' | 'test' | null>(null);
  const [note, setNote] = useState<{ text: string; ok: boolean } | null>(null);
  useBusy('email', busy !== null);
  const base = `/api/projects/${projectId}/site-mail`;

  const load = async () => {
    const r = await call(base).catch(() => null);
    if (!r?.ok || !r.body.on) { setData('off'); return; }
    const b = r.body;
    const drafts = {} as Record<MailEvent, Draft>;
    const saved = {} as Record<MailEvent, boolean>;
    const style = MAIL_EVENTS.map((e) => b.templates[e]).find(Boolean);
    for (const e of MAIL_EVENTS) {
      const s = b.templates[e];
      saved[e] = Boolean(s);
      drafts[e] = s
        ? { subject: s.subject, body: s.body, band: s.band, bg: s.bg ?? style?.bg ?? DEFAULT_BG, logo: s.logo, enabled: s.enabled }
        : { ...b.defaults[e], band: style?.band ?? DEFAULT_BAND, bg: style?.bg ?? DEFAULT_BG, logo: style?.logo ?? '', enabled: e !== 'form_ack' };
    }
    const uses = (b.uses ?? Object.fromEntries(MAIL_EVENTS.map((e) => [e, true]))) as Record<MailEvent, boolean>;
    setEvent(MAIL_EVENTS.find((e) => uses[e]) ?? 'order_paid');
    setData({ negocio: b.negocio, look: b.look ?? {}, owner: b.ownerPreview ?? null, sample: b.sample, uses, saved, drafts });
  };
  useEffect(() => { void load(); }, [projectId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (data === 'off') {
    return (
      <div className="bg-card border border-border p-5 text-sm text-muted-foreground">
        {t('email.buyer.err.OFF')}
      </div>
    );
  }
  if (!data) return <div className="bg-card border border-border p-5"><Working label={t('email.buyer.loading')} /></div>;

  const d = data.drafts[event];
  const patch = (p: Partial<Draft>) => setData({ ...data, drafts: { ...data.drafts, [event]: { ...d, ...p } } });
  // El color es del sitio: se ve igual en los tres correos (el servidor también lo reparte al guardar).
  const patchStyle = (p: Partial<Pick<Draft, 'band' | 'bg'>>) =>
    setData({ ...data, drafts: Object.fromEntries(MAIL_EVENTS.map((e) => [e, { ...data.drafts[e], ...p }])) as Record<MailEvent, Draft> });
  const bad = [...new Set([...unknownVars(d.subject), ...unknownVars(d.body)])];
  const mail = renderSiteMail({ ...d, event }, { ...data.sample[event], negocio: data.negocio }, event === 'booking_confirmed' ? { label: 'Entrar a Google Meet', url: 'https://meet.google.com/' } : null, data.look);
  // Sin preparar desde el chat (el sitio no usa este correo) no se edita: solo se ve.
  const locked = !data.uses[event];
  const owner = event === 'form_ack' ? data.owner : null;
  const errText = (b: { code?: string; detail?: string }) =>
    b.code === 'UNKNOWN_VARIABLE' ? t('email.buyer.err.UNKNOWN_VARIABLE', { vars: b.detail ?? '' }) : t(`email.buyer.err.${b.code ?? 'SAVE_FAILED'}` as ForgeKey);

  const save = async () => {
    setBusy('save'); setNote(null);
    const r = await call(`${base}/${event}`, { method: 'PUT', body: JSON.stringify(d) }).catch(() => ({ ok: false, body: {} }));
    if (r.ok) {
      setData({ ...data, saved: { ...data.saved, [event]: true }, drafts: { ...data.drafts, [event]: { ...d, logo: r.body.template?.logo ?? d.logo } } });
      setNote({ text: t(r.body.payUpdated ? 'email.buyer.savedPay' : 'email.buyer.saved'), ok: true });
    } else setNote({ text: errText(r.body), ok: false });
    setBusy(null);
  };
  const test = async () => {
    setBusy('test'); setNote(null);
    const r = await call(`${base}/${event}/test`, { method: 'POST', body: JSON.stringify(d) }).catch(() => ({ ok: false, body: {} }));
    setNote({
      text: r.ok ? t(r.body.via === 'gmail' ? 'email.buyer.testGmail' : 'email.buyer.testNoreply') : errText(r.body.code ? r.body : { code: 'TEST_FAILED' }),
      ok: r.ok,
    });
    setBusy(null);
  };

  return (
    <div className="bg-card p-5 border border-border space-y-4">
      <div>
        <p className="text-sm font-semibold text-foreground">{t('email.buyer.title')}</p>
        <p className="text-xs text-muted-foreground mt-0.5">{t('email.buyer.sender')}</p>
      </div>
      <div className="flex flex-wrap gap-1 border-b border-border pb-px">
        {MAIL_EVENTS.map((e) => (
          <button
            key={e}
            type="button"
            onClick={() => { setEvent(e); setNote(null); }}
            className={`px-3 py-2 text-xs font-medium border-b-2 -mb-px transition-colors ${
              event === e ? 'border-primary text-foreground font-semibold' : 'border-transparent text-muted-foreground hover:text-foreground'
            } ${data.uses[e] ? '' : 'opacity-60'}`}
          >
            {t(`email.buyer.event.${e}` as ForgeKey)}
          </button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">{t(`email.buyer.when.${event}` as ForgeKey)}{data.saved[event] ? '' : ` ${t(event === 'booking_confirmed' ? 'email.buyer.unsavedBooking' : 'email.buyer.unsaved')}`}</p>

      <div className={`grid gap-5 items-start ${!locked && !owner ? 'xl:grid-cols-2' : ''}`}>
        <div className="space-y-3 min-w-0">
          {locked ? (
            <div className="border border-dashed border-border p-4 space-y-1">
              <p className="text-xs font-medium text-foreground">{t(`email.buyer.unused.${event}` as ForgeKey)}</p>
              <p className="text-xs text-muted-foreground">{t('email.buyer.locked')}</p>
            </div>
          ) : (
            <>
              {event === 'form_ack' && (
                <label className="flex items-center gap-2 text-sm text-foreground">
                  <input type="checkbox" checked={d.enabled} onChange={(e) => patch({ enabled: e.target.checked })} />
                  {t('email.buyer.ackOn')}
                </label>
              )}
              <label className="block space-y-1">
                <span className={label}>{t('email.buyer.subject')} ({d.subject.length}/{MAIL_LIMITS.subject})</span>
                <input className={input} maxLength={MAIL_LIMITS.subject} value={d.subject} onChange={(e) => patch({ subject: e.target.value })} />
              </label>
              <label className="block space-y-1">
                <span className={label}>{t('email.buyer.body')} ({d.body.length}/{MAIL_LIMITS.body})</span>
                <textarea className={`${input} resize-y`} rows={7} maxLength={MAIL_LIMITS.body} value={d.body} onChange={(e) => patch({ body: e.target.value })} />
              </label>
              <p className="text-xs text-muted-foreground">{t('email.buyer.vars', { vars: MAIL_VARS.map((v) => `{{${v}}}`).join(' ') })}</p>
              {bad.length > 0 && <p role="alert" className="text-xs text-red-700 dark:text-red-400">{t('email.buyer.err.UNKNOWN_VARIABLE', { vars: bad.join(', ') })}</p>}

              <div className="pt-2 border-t border-border space-y-2.5">
                <p className="text-xs font-semibold text-foreground">{t('email.buyer.style')}</p>
                <div className="grid grid-cols-2 gap-3 max-w-sm">
                  <label className="block space-y-1">
                    <span className={label}>{t('email.buyer.band')}</span>
                    <input type="color" className="h-9 w-full bg-muted border border-border" value={d.band} onChange={(e) => patchStyle({ band: e.target.value })} />
                  </label>
                  <label className="block space-y-1">
                    <span className={label}>{t('email.buyer.bg')}</span>
                    <input type="color" className="h-9 w-full bg-muted border border-border" value={d.bg} onChange={(e) => patchStyle({ bg: e.target.value })} />
                  </label>
                </div>
                <p className="text-xs text-muted-foreground">{t('email.buyer.logoAuto')}</p>
              </div>

              <div className="flex items-center gap-2.5 flex-wrap pt-2">
                <button type="button" onClick={save} disabled={busy !== null || bad.length > 0} className="nebu-cta h-9 px-4 text-sm font-semibold disabled:opacity-50">
                  {t('common.save')}
                </button>
                <button type="button" onClick={test} disabled={busy !== null || bad.length > 0} className="inline-flex items-center h-9 px-3.5 text-sm font-medium bg-secondary/40 hover:bg-accent text-foreground border border-border hover:border-foreground/50 transition-colors disabled:opacity-50">
                  {t('email.buyer.sendTest')}
                </button>
              </div>
              {busy && <Working label={t(busy === 'save' ? 'email.buyer.saving' : 'email.buyer.testing')} />}
              {note && !busy && (
                <p role="status" className={`text-xs ${note.ok ? 'text-emerald-700 dark:text-[#4CC38A]' : 'text-red-700 dark:text-red-400'}`}>
                  {note.text}
                </p>
              )}
            </>
          )}
        </div>

        <div className={`grid gap-3 min-w-0 ${owner ? 'md:grid-cols-2' : 'xl:sticky xl:top-0'}`}>
          <div className="space-y-1.5 min-w-0">
            <p className={`${label} truncate`}>{owner ? t('email.buyer.previewClient') : t('email.buyer.preview')} · {mail.subject}</p>
            <iframe title={t('email.buyer.previewClient')} sandbox="" srcDoc={mail.html} className="w-full h-[460px] border border-border bg-white" />
          </div>
          {owner && (
            <div className="space-y-1.5 min-w-0">
              <p className={`${label} truncate`}>{t('email.buyer.previewOwner')} · {owner.subject}</p>
              <iframe title={t('email.buyer.previewOwner')} sandbox="" srcDoc={owner.html} className="w-full h-[460px] border border-border bg-white" />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
