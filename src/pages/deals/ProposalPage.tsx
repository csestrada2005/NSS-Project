import PageLoading from '@/components/brand/PageLoading';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { ChevronLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useLanguage } from '@/contexts/LanguageContext';
import { wyrdConfirm } from '@/components/ui/wyrdDialog';
import {
  getDealForProposal, getProposal, saveProposal, sendProposalRequest, draftProposalRequest, fetchProposalPdf,
  type ProposalDeal, type ProposalFields, type ProposalRow,
} from '@/services/data/supabaseData';
import {
  COMPONENTS, DEFAULT_COMPONENTS, DEFAULT_LIST_MONTHLY, DEFAULT_PROMO_MONTHLY, DEFAULT_VALID_DAYS, SCHEME_KEYS, addBusinessDays, proposalPricing,
  type SchemeKey,
} from '@/utils/proposalPricing.js';

type Lang = 'en' | 'es';

const t = {
  back: { en: 'Back to Deals', es: 'Volver a Deals' },
  title: { en: 'Proposal', es: 'Propuesta' },
  intro: { en: 'Plan NEBU. Everything is MXN plus VAT. Save it as you go; when it is ready, send it to the client.', es: 'Plan NEBU. Todo en pesos (MXN) más IVA. Guarda mientras avanzas; cuando esté lista, envíala al cliente.' },
  transcript: { en: '1. Call transcript or your notes', es: '1. Transcript de la llamada o tus notas' },
  transcriptHint: { en: 'Paste the call or write what was said. It stays with the deal.', es: 'Pega la llamada o escribe a mano lo que se habló. Se queda con el deal.' },
  data: { en: '2. Client data', es: '2. Datos del cliente' },
  contact: { en: 'Contact (who decides)', es: 'Contacto (quien decide)' },
  company: { en: 'Company', es: 'Empresa' },
  email: { en: 'Client email', es: 'Correo del cliente' },
  validDays: { en: 'Validity (business days)', es: 'Vigencia (días hábiles)' },
  validPreview: { en: 'If you send it today it is valid until', es: 'Si la envías hoy es válida hasta el' },
  prices: { en: '3. Price', es: '3. Precio' },
  promo: { en: 'Promo monthly (MXN + VAT)', es: 'Mensualidad promo (MXN + IVA)' },
  list: { en: 'List monthly (MXN + VAT)', es: 'Mensualidad de lista (MXN + IVA)' },
  form: { en: 'Way to pay', es: 'Forma de pago' },
  colPromo: { en: 'Within validity', es: 'Dentro de la vigencia' },
  colList: { en: 'After', es: 'Después' },
  tres: { en: '3 monthly payments', es: '3 pagos mensuales' },
  dos: { en: '2 payments (half at closing, half in month 3)', es: '2 pagos (mitad al cerrar, mitad al mes 3)' },
  contado: { en: 'Upfront (20% off)', es: 'De contado (20% de descuento)' },
  perPayment: { en: 'each', es: 'c/u' },
  saves: { en: 'You save paying upfront', es: 'Ahorro de contado' },
  pieces: { en: '4. Pieces of the plan', es: '4. Piezas del plan' },
  piecesHint: { en: 'The client only sees what you leave included. Report, monthly meeting and hosting always go.', es: 'El cliente solo ve lo que dejes incluido. Reporte, junta mensual y hosting siempre van.' },
  texts: { en: '5. Texts of the proposal', es: '5. Textos de la propuesta' },
  aiBtn: { en: 'Write with AI', es: 'Redactar con IA' },
  aiBusy: { en: 'Writing', es: 'Redactando' },
  aiHint: { en: 'The AI reads only the transcript above and writes a draft of these four texts. Always read it and fix it before sending.', es: 'La IA lee solo el transcript de arriba y escribe un borrador de estos cuatro textos. Léelo y corrígelo siempre antes de enviar.' },
  aiNeedTranscript: { en: 'Paste the call transcript or your notes first.', es: 'Primero pega el transcript de la llamada o tus notas.' },
  aiOverwrite: { en: 'These texts already have content. The AI draft will replace what is written in the four boxes. Continue?', es: 'Estos textos ya tienen contenido. El borrador de la IA reemplazará lo que está escrito en las cuatro cajas. ¿Continuar?' },
  aiReplace: { en: 'Replace', es: 'Reemplazar' },
  aiDone: { en: 'Draft ready. Read it and fix it before sending.', es: 'Borrador listo. Léelo y corrígelo antes de enviar.' },
  said: { en: 'What they told us (one point per line)', es: 'Lo que nos platicaste (un punto por línea)' },
  analysis: { en: 'What we analyzed (one point per line)', es: 'Lo que analizamos (un punto por línea)' },
  ads: { en: 'Ad plan (one point per line, optional)', es: 'Plan de Ads (un punto por línea, opcional)' },
  agency: { en: 'Their current agency (optional)', es: 'Su agencia actual (opcional)' },
  save: { en: 'Save draft', es: 'Guardar borrador' },
  send: { en: 'Send proposal', es: 'Enviar propuesta' },
  pdf: { en: 'View PDF', es: 'Ver PDF' },
  pdfBusy: { en: 'Building PDF…', es: 'Armando PDF…' },
  pdfHint: { en: 'The PDF goes attached to the email, with these same numbers.', es: 'El PDF va adjunto en el correo, con estos mismos números.' },
  resend: { en: 'Send again', es: 'Enviar otra vez' },
  saved: { en: 'Proposal saved.', es: 'Propuesta guardada.' },
  sent: { en: 'Proposal sent. The deal is now in Negotiation.', es: 'Propuesta enviada. El deal pasó a Negociación.' },
  sentInfo: { en: 'Sent to', es: 'Enviada a' },
  validUntil: { en: 'valid until', es: 'vigente hasta' },
  closedDeal: { en: 'This deal is already closed: the proposal is read-only.', es: 'Este deal ya está cerrado: la propuesta solo se puede ver.' },
  pdfBlocked: { en: 'Your browser blocked the PDF window. Allow pop-ups for this site and try again.', es: 'Tu navegador bloqueó la ventana del PDF. Permite las ventanas emergentes de este sitio e intenta de nuevo.' },
  failSave: { en: 'Could not save. Try again.', es: 'No se pudo guardar. Intenta de nuevo.' },
  failLoad: { en: 'Could not load the proposal.', es: 'No se pudo cargar la propuesta.' },
  notFound: { en: 'We could not find that deal.', es: 'No se encontró ese deal.' },
  badPrice: { en: 'Prices must be numbers greater than zero.', es: 'Los precios deben ser números mayores que cero.' },
};

const mxn = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;
const dayLabel = (iso: string, lang: Lang) => new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString(lang === 'es' ? 'es-MX' : 'en-US', { day: 'numeric', month: 'long', year: 'numeric' });

type Form = { [K in keyof ProposalFields]: K extends 'promo_monthly' | 'list_monthly' | 'valid_days' ? string : ProposalFields[K] };

const fromRow = (r: ProposalRow): Form => ({ ...r, promo_monthly: String(r.promo_monthly), list_monthly: String(r.list_monthly), valid_days: String(r.valid_days) });
const blank = (deal: ProposalDeal): Form => ({
  transcript: '', client_contact: deal.contacts?.name ?? '', client_company: deal.contacts?.company?.trim() || deal.contacts?.name || deal.title,
  client_email: deal.contacts?.email ?? '', promo_monthly: String(DEFAULT_PROMO_MONTHLY), list_monthly: String(DEFAULT_LIST_MONTHLY),
  valid_days: String(DEFAULT_VALID_DAYS), components: { ...DEFAULT_COMPONENTS }, diagnosis_said: '', diagnosis_analysis: '', ads_plan: '', agency_note: '',
});

const ProposalPage = () => {
  const { lang } = useLanguage();
  const { dealId } = useParams<{ dealId: string }>();
  const navigate = useNavigate();
  const [deal, setDeal] = useState<ProposalDeal | null>(null);
  const [row, setRow] = useState<ProposalRow | null>(null);
  const [f, setF] = useState<Form | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'missing' | 'failed'>('loading');
  const [busy, setBusy] = useState<'save' | 'send' | 'ai' | 'pdf' | null>(null);

  useEffect(() => {
    if (!dealId) return void setState('missing');
    let alive = true;
    Promise.all([getDealForProposal(dealId), getProposal(dealId)]).then(([d, p]) => {
      if (!alive) return;
      if (!d) return void setState('missing');
      if (!p.ok) return void setState('failed');
      setDeal(d); setRow(p.row); setF(p.row ? fromRow(p.row) : blank(d)); setState('ready');
    });
    return () => { alive = false; };
  }, [dealId]);

  const promo = Number(f?.promo_monthly);
  const list = Number(f?.list_monthly);
  const pricesOk = Number.isFinite(promo) && promo > 0 && Number.isFinite(list) && list > 0;
  const pricing = useMemo(() => (pricesOk ? proposalPricing({ promo, list }) : null), [pricesOk, promo, list]);
  const days = Math.min(60, Math.max(1, Math.floor(Number(f?.valid_days) || DEFAULT_VALID_DAYS)));

  if (state === 'loading') return <PageLoading />;
  if (state === 'missing') return <p className="text-sm text-muted-foreground py-10 text-center">{t.notFound[lang]}</p>;
  if (state === 'failed' || !deal || !f) return <p className="text-sm text-muted-foreground py-10 text-center">{t.failLoad[lang]}</p>;

  const closed = deal.stage === 'closed_won' || deal.stage === 'closed_lost';
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((p) => (p ? { ...p, [k]: e.target.value } : p));
  const toFields = (): ProposalFields | null => (pricesOk
    ? { ...f, promo_monthly: promo, list_monthly: list, valid_days: days }
    : null);

  const save = async (): Promise<boolean> => {
    const fields = toFields();
    if (!fields) { toast.error(t.badPrice[lang]); return false; }
    if (!(await saveProposal(deal.id, fields))) { toast.error(t.failSave[lang]); return false; }
    const again = await getProposal(deal.id);
    if (again.ok) setRow(again.row);
    return true;
  };

  const onSave = async () => { setBusy('save'); if (await save()) toast.success(t.saved[lang]); setBusy(null); };

  const onPdf = async () => {
    // La pestaña se abre YA (dentro del clic) para que el navegador no bloquee la ventana; el PDF se le pone cuando llega.
    const tab = window.open('', '_blank');
    setBusy('pdf');
    if (closed || (await save())) {
      const r = await fetchProposalPdf(deal.id);
      if (r.ok && tab) tab.location.href = URL.createObjectURL(r.blob);
      else { tab?.close(); toast.error(r.ok ? t.pdfBlocked[lang] : r.message); }
    } else tab?.close();
    setBusy(null);
  };

  const onDraft = async () => {
    if (f.transcript.trim().length === 0) return void toast.error(t.aiNeedTranscript[lang]);
    if ([f.diagnosis_said, f.diagnosis_analysis, f.ads_plan, f.agency_note].some((x) => x.trim()) && !(await wyrdConfirm({ message: t.aiOverwrite[lang], confirmLabel: t.aiReplace[lang], danger: true }))) return;
    setBusy('ai');
    // El servidor lee el transcript GUARDADO: se guarda primero para que lea lo que ves.
    if (await save()) {
      const r = await draftProposalRequest(deal.id);
      if (r.ok) { setF((p) => (p ? { ...p, ...r.draft } : p)); toast.success(t.aiDone[lang]); } else toast.error(r.message);
    }
    setBusy(null);
  };

  const onSend = async () => {
    setBusy('send');
    if (await save()) {
      const r = await sendProposalRequest(deal.id);
      if (r.ok) {
        toast.success(t.sent[lang]);
        setDeal({ ...deal, stage: 'negotiation' });
        const again = await getProposal(deal.id);
        if (again.ok) setRow(again.row);
      } else toast.error(r.message);
    }
    setBusy(null);
  };

  const area = (k: keyof Form, label: string, rows = 4) => (
    <div className="space-y-1">
      <label htmlFor={`proposal-${k}`} className="text-sm font-medium text-foreground">{label}</label>
      <textarea id={`proposal-${k}`} value={String(f[k])} onChange={set(k)} disabled={closed || busy !== null} rows={rows} className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary" />
    </div>
  );
  const input = (k: keyof Form, label: string, type = 'text') => (
    <div className="space-y-1">
      <label htmlFor={`proposal-${k}`} className="text-sm font-medium text-foreground">{label}</label>
      <Input id={`proposal-${k}`} type={type} value={String(f[k])} onChange={set(k)} disabled={closed || busy !== null} />
    </div>
  );
  const card = 'rounded-lg border border-border bg-card p-4 space-y-3';
  const cell = (key: SchemeKey, s: { payments: number; each: number }) => (key === 'contado' ? mxn(s.each) : `${s.payments} × ${mxn(s.each)}`);

  return (
    <div className="space-y-5 max-w-3xl">
      <button onClick={() => navigate('/deals')} className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft size={16} />{t.back[lang]}</button>
      <div>
        <h1 className="text-2xl font-bold text-foreground">{t.title[lang]} · {deal.title}</h1>
        <p className="text-sm text-muted-foreground mt-1">{t.intro[lang]}</p>
        {closed && <p className="text-sm text-amber-500 mt-2">{t.closedDeal[lang]}</p>}
        {row?.sent_at && <p className="text-sm text-foreground mt-2">{t.sentInfo[lang]} <b>{row.sent_to}</b> · {dayLabel(row.sent_at, lang)}{row.valid_until ? ` · ${t.validUntil[lang]} ${dayLabel(row.valid_until, lang)}` : ''}</p>}
      </div>

      <section className={card}>
        <h2 className="text-sm font-semibold text-foreground">{t.transcript[lang]}</h2>
        <p className="text-xs text-muted-foreground">{t.transcriptHint[lang]}</p>
        <textarea aria-label={t.transcript[lang]} value={f.transcript} onChange={set('transcript')} disabled={closed || busy !== null} rows={10} className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary" />
      </section>

      <section className={card}>
        <h2 className="text-sm font-semibold text-foreground">{t.data[lang]}</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {input('client_contact', t.contact[lang])}
          {input('client_company', t.company[lang])}
          {input('client_email', t.email[lang], 'email')}
          {input('valid_days', t.validDays[lang], 'number')}
        </div>
        <p className="text-xs text-muted-foreground">{t.validPreview[lang]} {dayLabel(addBusinessDays(new Date(), days), lang)}.</p>
      </section>

      <section className={card}>
        <h2 className="text-sm font-semibold text-foreground">{t.prices[lang]}</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {input('promo_monthly', t.promo[lang], 'number')}
          {input('list_monthly', t.list[lang], 'number')}
        </div>
        {pricing ? (
          <div className="overflow-x-auto rounded-md border border-border">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-muted-foreground border-b border-border"><th className="px-3 py-2 font-medium">{t.form[lang]}</th><th className="px-3 py-2 font-medium">{t.colPromo[lang]}</th><th className="px-3 py-2 font-medium">{t.colList[lang]}</th></tr></thead>
              <tbody>
                {SCHEME_KEYS.map((k) => (
                  <tr key={k} className="border-b border-border last:border-0"><td className="px-3 py-2">{t[k][lang]}</td><td className="px-3 py-2 font-medium">{cell(k, pricing.promo[k])}</td><td className="px-3 py-2">{cell(k, pricing.list[k])}</td></tr>
                ))}
                <tr><td className="px-3 py-2 text-muted-foreground">{t.saves[lang]}</td><td className="px-3 py-2 text-primary font-medium">{mxn(pricing.promo.contado.saves ?? 0)}</td><td className="px-3 py-2 text-muted-foreground">{mxn(pricing.list.contado.saves ?? 0)}</td></tr>
              </tbody>
            </table>
          </div>
        ) : <p className="text-sm text-amber-500">{t.badPrice[lang]}</p>}
      </section>

      <section className={card}>
        <h2 className="text-sm font-semibold text-foreground">{t.pieces[lang]}</h2>
        <p className="text-xs text-muted-foreground">{t.piecesHint[lang]}</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {COMPONENTS.filter((c) => !c.legacy).map((c) => (
            <label key={c.key} className="np-check text-sm" data-on={f.components[c.key] !== false} data-disabled={closed || busy !== null}>
              <input type="checkbox" checked={f.components[c.key] !== false} disabled={closed || busy !== null} onChange={(e) => setF((p) => (p ? { ...p, components: { ...p.components, [c.key]: e.target.checked } } : p))} />
              {c.es}
            </label>
          ))}
        </div>
      </section>

      <section className={card}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-foreground">{t.texts[lang]}</h2>
          {!closed && <Button size="sm" variant="outline" onClick={onDraft} loading={busy === 'ai'} disabled={busy !== null}>{busy === 'ai' ? t.aiBusy[lang] : t.aiBtn[lang]}</Button>}
        </div>
        {!closed && <p className="text-xs text-muted-foreground">{t.aiHint[lang]}</p>}
        {area('diagnosis_said', t.said[lang])}
        {area('diagnosis_analysis', t.analysis[lang])}
        {area('ads_plan', t.ads[lang], 3)}
        {area('agency_note', t.agency[lang], 3)}
      </section>

      <div className="flex flex-wrap items-center gap-2">
        {!closed && <Button variant="outline" onClick={onSave} disabled={busy !== null}>{t.save[lang]}</Button>}
        <Button variant="outline" onClick={onPdf} disabled={busy !== null || (!closed && !pricesOk)}>{busy === 'pdf' ? t.pdfBusy[lang] : t.pdf[lang]}</Button>
        {!closed && <Button onClick={onSend} disabled={busy !== null || !pricesOk}>{row?.sent_at ? t.resend[lang] : t.send[lang]}</Button>}
      </div>
      {!closed && <p className="text-xs text-muted-foreground">{t.pdfHint[lang]}</p>}
    </div>
  );
};

export default ProposalPage;
