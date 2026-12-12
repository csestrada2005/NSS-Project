import { useEffect, useState } from 'react';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import type { ForgeKey } from '@/i18n/forge/en';
import { SupabaseService } from '@/services/SupabaseService';
import { useBusy } from '@/utils/busyRegistry';
import { DEFAULT_BAND, DEFAULT_BG, MAIL_EVENTS, MAIL_LIMITS, MAIL_VARS, renderSiteMail, unknownVars, type MailEvent, type SiteLook, type SiteMailTemplate } from '@/utils/siteMailTemplate.js';
import { Working } from './Working';

const input = 'w-full bg-muted border border-border rounded px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none';
const btn = 'px-3 py-1.5 bg-secondary hover:bg-accent text-foreground border border-border rounded text-sm transition-colors disabled:opacity-50';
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
  const [note, setNote] = useState<string | null>(null);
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

  if (data === 'off') return null;
  if (!data) return <Working label={t('email.buyer.loading')} />;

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
      setNote(t(r.body.payUpdated ? 'email.buyer.savedPay' : 'email.buyer.saved'));
    } else setNote(errText(r.body));
    setBusy(null);
  };
  const test = async () => {
    setBusy('test'); setNote(null);
    const r = await call(`${base}/${event}/test`, { method: 'POST', body: JSON.stringify(d) }).catch(() => ({ ok: false, body: {} }));
    setNote(r.ok ? t(r.body.via === 'gmail' ? 'email.buyer.testGmail' : 'email.buyer.testNoreply') : errText(r.body.code ? r.body : { code: 'TEST_FAILED' }));
    setBusy(null);
  };

  return (
    <div className="bg-background/50 rounded-lg p-4 border border-border border-l-4 border-l-primary space-y-3">
      <div>
        <p className="text-sm text-foreground">{t('email.buyer.title')}</p>
        <p className="text-xs text-muted-foreground">{t('email.buyer.sender')}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {MAIL_EVENTS.map((e) => (
          <button key={e} onClick={() => { setEvent(e); setNote(null); }} className={`${btn} ${event === e ? 'border-primary' : ''} ${data.uses[e] ? '' : 'opacity-60'}`}>{t(`email.buyer.event.${e}` as ForgeKey)}</button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">{t(`email.buyer.when.${event}` as ForgeKey)}{data.saved[event] ? '' : ` ${t(event === 'booking_confirmed' ? 'email.buyer.unsavedBooking' : 'email.buyer.unsaved')}`}</p>
      {locked ? (
        <div className="rounded border border-dashed border-border p-3 space-y-1">
          <p className="text-xs text-foreground">{t(`email.buyer.unused.${event}` as ForgeKey)}</p>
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
            <textarea className={`${input} resize-y`} rows={8} maxLength={MAIL_LIMITS.body} value={d.body} onChange={(e) => patch({ body: e.target.value })} />
          </label>
          <p className="text-xs text-muted-foreground">{t('email.buyer.vars', { vars: MAIL_VARS.map((v) => `{{${v}}}`).join(' ') })}</p>
          {bad.length > 0 && <p role="alert" className="text-xs text-red-600">{t('email.buyer.err.UNKNOWN_VARIABLE', { vars: bad.join(', ') })}</p>}

          <p className="text-xs font-medium text-foreground pt-1">{t('email.buyer.style')}</p>
          <div className="flex flex-wrap gap-3">
            <label className="block space-y-1 w-[12rem]">
              <span className={label}>{t('email.buyer.band')}</span>
              <input type="color" className="h-9 w-full bg-muted border border-border rounded" value={d.band} onChange={(e) => patchStyle({ band: e.target.value })} />
            </label>
            <label className="block space-y-1 w-[12rem]">
              <span className={label}>{t('email.buyer.bg')}</span>
              <input type="color" className="h-9 w-full bg-muted border border-border rounded" value={d.bg} onChange={(e) => patchStyle({ bg: e.target.value })} />
            </label>
          </div>
          <p className="text-xs text-muted-foreground">{t('email.buyer.logoAuto')}</p>
        </>
      )}

      <div className={`grid gap-3 ${owner ? 'md:grid-cols-2' : ''}`}>
        <div className="space-y-1 min-w-0">
          <p className={label}>{owner ? t('email.buyer.previewClient') : t('email.buyer.preview')} · {mail.subject}</p>
          <iframe title={t('email.buyer.previewClient')} sandbox="" srcDoc={mail.html} className="w-full h-[480px] rounded border border-border bg-white" />
        </div>
        {owner && (
          <div className="space-y-1 min-w-0">
            <p className={label}>{t('email.buyer.previewOwner')} · {owner.subject}</p>
            <iframe title={t('email.buyer.previewOwner')} sandbox="" srcDoc={owner.html} className="w-full h-[480px] rounded border border-border bg-white" />
          </div>
        )}
      </div>

      {!locked && (
        <div className="flex gap-2">
          <button onClick={save} disabled={busy !== null || bad.length > 0} className={btn}>{t('common.save')}</button>
          <button onClick={test} disabled={busy !== null || bad.length > 0} className={btn}>{t('email.buyer.sendTest')}</button>
        </div>
      )}
      {busy && <Working label={t(busy === 'save' ? 'email.buyer.saving' : 'email.buyer.testing')} />}
      {note && !busy && <p role="status" className="text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}
