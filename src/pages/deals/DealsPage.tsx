import { useCachedState, hasCached } from '@/utils/dataCache';
import PageLoading from '@/components/brand/PageLoading';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { X, CalendarClock, Repeat, TrendingUp, Award, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DatePicker } from '@/components/ui/DatePicker';
import { useLanguage } from '@/contexts/LanguageContext';
import { wyrdConfirm } from '@/components/ui/wyrdDialog';
import { AuditList } from '@/components/crm/AuditHistory';
import type { AuditEntry } from '@/utils/auditFormat';
import { getMyDeals, patchDeal, deleteDeal, getDealStageHistory, getAuditFor, getProposal, markDealWon, type DealRow, type ProposalRow } from '@/services/data/supabaseData';
import { proposalPricing, SCHEME_KEYS, type SchemeKey } from '@/utils/proposalPricing.js';
import type { Deal, DealStageChange } from '@/types';
import ReassignControl, { personName } from '@/components/crm/ReassignControl';
import { AdminService, type TeamProfile } from '@/services/AdminService';
import { useAuth } from '@/contexts/AuthContext';

type Lang = 'en' | 'es';
type Stage = 'proposal' | 'negotiation' | 'closed_won' | 'closed_lost';

// Etapas simples (bloque 2b-2). La probabilidad se pone sola: el vendedor no la maneja.
const STAGES: Stage[] = ['proposal', 'negotiation', 'closed_won', 'closed_lost'];
const PROBABILITY: Record<Stage, number> = { proposal: 40, negotiation: 70, closed_won: 100, closed_lost: 0 };
const stageLabel: Record<Stage, Record<Lang, string>> = {
  proposal: { en: 'Proposal', es: 'Propuesta' },
  negotiation: { en: 'Negotiation', es: 'Negociación' },
  closed_won: { en: 'Won', es: 'Ganado' },
  closed_lost: { en: 'Lost', es: 'Perdido' },
};
const stageOf = (d: Deal): Stage => (STAGES as string[]).includes(d.stage) ? (d.stage as Stage) : 'proposal';

const t = {
  other: { en: 'Other services (anything beyond site, system and ads)', es: 'Otros servicios (algo más que página, sistema y ads)' },
  otherQuoted: { en: 'Quoted to the client ($)', es: 'Cotizado al cliente ($)' },
  otherMonthly: { en: 'Nebu keeps per month ($)', es: 'Nebu se queda al mes ($)' },
  otherNote: { en: 'Informational: it does not add to the monthly fee or the commission. If there is a real payment, create it in Finance.', es: 'Informativo: no suma a la mensualidad ni a la comisión. Si hay un pago real, créalo en Finanzas.' },
  title: { en: 'Deals', es: 'Deals' },
  subtitle: { en: 'Every deal comes from a lead. Open one to build its proposal, send it, and mark it won or lost.', es: 'Cada deal nace de un lead. Ábrelo para armar su propuesta, enviarla y marcarlo ganado o perdido.' },
  open: { en: 'Open pipeline', es: 'Pipeline abierto' },
  monthly: { en: 'Monthly (won)', es: 'Mensual (ganados)' },
  won: { en: 'Won', es: 'Ganado' },
  empty: { en: 'No deals yet. Mark a lead as “Interested” to create one.', es: 'Aún no hay deals. Marca un lead como «Interesado» para crear uno.' },
  none: { en: 'Nothing here', es: 'Nada aquí' },
  price: { en: 'Price (MXN)', es: 'Precio (MXN)' },
  monthlyFee: { en: 'Monthly fee (MXN, empty = none)', es: 'Mensualidad (MXN, vacío = sin mensualidad)' },
  deadline: { en: 'Delivery deadline', es: 'Deadline de entrega' },
  scope: { en: 'Scope', es: 'Alcance' },
  timeline: { en: 'Timeline notes', es: 'Notas de plazos' },
  titleField: { en: 'Name', es: 'Nombre' },
  lostReason: { en: 'Why was it lost?', es: '¿Por qué se perdió?' },
  stage: { en: 'Stage', es: 'Etapa' },
  save: { en: 'Save', es: 'Guardar' },
  saved: { en: 'Deal saved.', es: 'Deal guardado.' },
  error: { en: 'Could not save. Try again.', es: 'No se pudo guardar. Intenta de nuevo.' },
  history: { en: 'History', es: 'Historial' },
  depositNote: { en: 'The deposit is 50% of the price and is charged when the client accepts.', es: 'El anticipo es el 50% del precio y se cobra cuando el cliente acepta.' },
  loadFail: { en: 'Could not load deals.', es: 'No se pudieron cargar los deals.' },
  lead: { en: 'Lead', es: 'Lead' },
  openProposal: { en: 'Open proposal', es: 'Abrir propuesta' },
  markWon: { en: 'Mark as won', es: 'Marcar ganado' },
  markLost: { en: 'Mark as lost', es: 'Marcar perdido' },
  manual: { en: 'Manual edit (admin)', es: 'Edición manual (admin)' },
  value: { en: 'Contract value', es: 'Valor del contrato' },
  noProposal: { en: 'No proposal yet.', es: 'Aún no hay propuesta.' },
  notSent: { en: 'Proposal not sent yet.', es: 'La propuesta aún no se ha enviado.' },
  sentTo: { en: 'Proposal sent to', es: 'Propuesta enviada a' },
  needProposal: { en: 'To mark it won, first build the proposal (it sets the price options).', es: 'Para marcarlo ganado, primero arma la propuesta (de ahí salen las opciones de precio).' },
  wonTitle: { en: 'Which way to pay did the client agree to?', es: '¿Con qué forma de pago quedó el cliente?' },
  priceKind: { en: 'Price', es: 'Precio' },
  promo: { en: 'Promo', es: 'Promo' },
  list: { en: 'List', es: 'Lista' },
  tres: { en: '3 monthly payments', es: '3 pagos mensuales' },
  dos: { en: '2 payments', es: '2 pagos' },
  contado: { en: 'Upfront (20% off)', es: 'De contado (20% menos)' },
  vat: { en: 'MXN + VAT', es: 'MXN + IVA' },
  wonNote: { en: 'The monthly fee after the first 3 months is renegotiated.', es: 'La mensualidad después de los 3 primeros meses se renegocia.' },
  confirmWon: { en: 'Confirm: won', es: 'Confirmar: ganado' },
  confirmLost: { en: 'Confirm: lost', es: 'Confirmar: perdido' },
  cancel: { en: 'Cancel', es: 'Cancelar' },
  editData: { en: 'Edit details', es: 'Editar datos' },
  del: { en: 'Delete deal', es: 'Borrar deal' },
  delConfirm: { en: 'Delete this deal and its proposal draft? This cannot be undone.', es: '¿Borrar este deal y el borrador de su propuesta? No se puede deshacer.' },
  deleted: { en: 'Deal deleted.', es: 'Deal borrado.' },
  delOnlyProposal: { en: 'Only a deal still in “Proposal” can be deleted.', es: 'Sólo se puede borrar un deal que sigue en «Propuesta».' },
};

const money = (n: number | null | undefined) => (n ? `$${Number(n).toLocaleString('en-US')}` : '—');
const day = (iso: string | null | undefined, lang: Lang) => (iso ? new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString(lang === 'es' ? 'es-MX' : 'en-US', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

const STAGE_DOT: Record<Stage, string> = {
  proposal: 'bg-muted-foreground',
  negotiation: 'bg-amber-500',
  closed_won: 'bg-[#4CC38A]',
  closed_lost: 'bg-[#D62828]',
};

const DealsPage = () => {
  const { lang } = useLanguage();
  const navigate = useNavigate();
  const location = useLocation();
  const [deals, setDeals] = useCachedState<DealRow[]>('deals:list', []);
  const [loading, setLoading] = useState(() => !hasCached('deals:list'));
  const [failed, setFailed] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const { profile } = useAuth();
  const isAdmin = profile?.role === 'admin';
  const [team, setTeam] = useState<TeamProfile[]>([]);
  useEffect(() => { if (isAdmin) AdminService.getTeam().then(setTeam).catch(() => setTeam([])); }, [isAdmin]);

  const load = useCallback(async () => {
    const rows = await getMyDeals();
    if (rows) setDeals(rows);
    setFailed(rows === null);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  // /deals?open=<id> (viene de Leads al crear el deal)
  useEffect(() => {
    const id = new URLSearchParams(location.search).get('open');
    if (id) setOpenId(id);
  }, [location.search]);

  const stats = useMemo(() => {
    const openDeals = deals.filter((d) => ['proposal', 'negotiation'].includes(stageOf(d)));
    const won = deals.filter((d) => stageOf(d) === 'closed_won');
    return {
      pipeline: openDeals.reduce((s, d) => s + Number(d.value || 0), 0),
      monthly: won.reduce((s, d) => s + Number(d.monthly_amount || 0), 0),
      won: won.reduce((s, d) => s + Number(d.value || 0), 0),
    };
  }, [deals]);

  const current = deals.find((d) => d.id === openId) ?? null;

  if (loading) return <PageLoading />;

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <header>
        <h1 className="text-2xl sm:text-3xl text-foreground">{t.title[lang]}</h1>
        <p className="text-sm text-muted-foreground mt-1">{t.subtitle[lang]}</p>
      </header>

      {failed && <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">{t.loadFail[lang]}</div>}

      <div className="grid gap-4 sm:grid-cols-3">
        {[
          { label: t.open, value: stats.pipeline, icon: TrendingUp, accent: 'text-foreground' },
          { label: t.monthly, value: stats.monthly, icon: RefreshCw, accent: 'text-emerald-600 dark:text-[#4CC38A]' },
          { label: t.won, value: stats.won, icon: Award, accent: 'text-emerald-600 dark:text-[#4CC38A]' },
        ].map(({ label, value, icon: Icon, accent }) => (
          <div key={label.en} className="rounded-xl border border-border bg-card p-5 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{label[lang]}</p>
              <p className={`text-2xl sm:text-3xl font-bold tracking-tight mt-1.5 tabular-nums ${accent}`}>
                {money(value) === '—' ? '$0' : money(value)}
              </p>
            </div>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Icon size={17} aria-hidden="true" />
            </span>
          </div>
        ))}
      </div>

      {deals.length === 0 && !failed ? (
        <p className="text-sm text-muted-foreground py-12 text-center rounded-xl border border-dashed border-border">{t.empty[lang]}</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4 items-start">
          {STAGES.map((s) => {
            const inStage = deals.filter((d) => stageOf(d) === s);
            const stageTotal = inStage.reduce((sum, d) => sum + Number(d.value || 0), 0);
            return (
              <div key={s} className="rounded-xl border border-border/70 bg-muted/35 p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2 px-1">
                  <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    <span className={`h-2 w-2 rounded-full shrink-0 ${STAGE_DOT[s]}`} aria-hidden="true" />
                    {stageLabel[s][lang]} · {inStage.length}
                  </p>
                  {stageTotal > 0 && (
                    <span className="text-xs font-semibold text-muted-foreground tabular-nums">{money(stageTotal)}</span>
                  )}
                </div>
                {inStage.length === 0 && <p className="text-xs text-muted-foreground/70 py-6 text-center">{t.none[lang]}</p>}
                {inStage.map((d) => {
                  const late = d.deadline && !['closed_won', 'closed_lost'].includes(s) && new Date(`${d.deadline}T23:59:59`) < new Date();
                  return (
                    <button key={d.id} onClick={() => setOpenId(d.id)} className="w-full text-left rounded-xl border border-border bg-card p-3.5 space-y-1.5 hover:border-primary/50 transition-colors">
                      <p className="font-semibold text-foreground text-sm truncate">{d.title}</p>
                      {d.contacts?.name && <p className="text-xs text-muted-foreground truncate">{d.contacts.name}</p>}
                      {isAdmin && <p className="text-xs text-muted-foreground truncate">{personName(team, d.user_id, lang)}</p>}
                      <div className="flex items-center justify-between gap-2 pt-1 text-sm">
                        <span className="font-semibold text-foreground tabular-nums">{money(d.value)}</span>
                        {d.monthly_amount ? <span className="text-xs text-muted-foreground flex items-center gap-1 tabular-nums"><Repeat size={11} />{money(d.monthly_amount)}/mo</span> : null}
                      </div>
                      {d.deadline && <p className={`text-xs flex items-center gap-1 tabular-nums ${late ? 'text-red-500 font-medium' : 'text-muted-foreground'}`}><CalendarClock size={11} />{day(d.deadline, lang)}</p>}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}

      {current && (
        <DealPanel
          key={current.id}
          deal={current}
          lang={lang}
          isAdmin={isAdmin}
          reassign={isAdmin ? <ReassignControl kind="deal" id={current.id} currentOwnerId={current.user_id} team={team} lang={lang} onDone={load} /> : null}
          onClose={() => { setOpenId(null); if (location.search) navigate('/deals', { replace: true }); }}
          // Al guardar la propuesta la ventana lateral se cierra sola (Samuel, check 5).
          onDeleted={(id) => { setDeals((prev) => prev.filter((x) => x.id !== id)); setOpenId(null); if (location.search) navigate('/deals', { replace: true }); }}
          onSaved={(d) => { setDeals((prev) => prev.map((x) => (x.id === d.id ? { ...x, ...d } : x))); setOpenId(null); if (location.search) navigate('/deals', { replace: true }); }}
        />
      )}
    </div>
  );
};

const ManualForm = ({ deal, lang, onSaved }: { deal: DealRow; lang: Lang; onSaved: (d: Deal) => void }) => {
  const [f, setF] = useState({
    title: deal.title,
    value: String(deal.value ?? ''),
    monthly: deal.monthly_amount != null ? String(deal.monthly_amount) : '',
    deadline: deal.deadline ?? '',
    scope: deal.scope_description ?? '',
    timeline: deal.timeline ?? '',
    lost: deal.lost_reason ?? '',
    other: deal.other_services ?? '',
    otherQuoted: deal.other_quoted != null ? String(deal.other_quoted) : '',
    otherMonthly: deal.other_monthly != null ? String(deal.other_monthly) : '',
    stage: stageOf(deal),
  });
  const [saving, setSaving] = useState(false);
  const [history, setHistory] = useState<AuditEntry[]>([]);
  // Historial del deal = cambios registrados + etapas, juntos (lo arma la base). Si no se puede leer, quedan sólo las etapas de antes.
  const loadHistory = () => getAuditFor('deal', deal.id).then(async (rows) => setHistory(rows ?? (await getDealStageHistory(deal.id)).map((h: DealStageChange) => (
    { id: h.id, at: h.created_at, actor_id: h.changed_by, actor_name: null, action: 'stage_changed', old_value: { stage: h.from_stage }, new_value: { stage: h.to_stage }, reason: null }))));
  useEffect(() => { loadHistory(); }, [deal.id, deal.stage]);

  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((p) => ({ ...p, [k]: e.target.value }));

  const save = async () => {
    const value = Number(f.value);
    const monthly = f.monthly.trim() === '' ? null : Number(f.monthly);
    if (!f.title.trim() || !Number.isFinite(value) || value < 0 || (monthly !== null && (!Number.isFinite(monthly) || monthly < 0))) return void toast.error(t.error[lang]);
    const oq = f.otherQuoted.trim() === '' ? null : Number(f.otherQuoted);
    const om = f.otherMonthly.trim() === '' ? null : Number(f.otherMonthly);
    if ((oq !== null && (!Number.isFinite(oq) || oq < 0)) || (om !== null && (!Number.isFinite(om) || om < 0))) return void toast.error(t.error[lang]);
    setSaving(true);
    const saved = await patchDeal(deal.id, {
      title: f.title.trim(),
      value,
      monthly_amount: monthly,
      deadline: f.deadline || null,
      other_services: f.other.trim() || null,
      other_quoted: f.other.trim() ? oq : null,
      other_monthly: f.other.trim() ? om : null,
      scope_description: f.scope.trim() || null,
      timeline: f.timeline.trim() || null,
      lost_reason: f.stage === 'closed_lost' ? f.lost.trim() || null : null,
      stage: f.stage,
      probability: PROBABILITY[f.stage],
    });
    setSaving(false);
    if (!saved) return void toast.error(t.error[lang]);
    toast.success(t.saved[lang]);
    onSaved(saved);
    loadHistory();
  };

  const field = (k: 'title' | 'value' | 'monthly' | 'deadline' | 'otherQuoted' | 'otherMonthly', label: string, type = 'text') => (
    <div className="space-y-1">
      <label className="text-sm font-medium text-foreground">{label}</label>
      <Input type={type} value={f[k]} onChange={set(k)} disabled={saving} />
    </div>
  );

  return (
    <div className="space-y-4">
        <div className="space-y-1">
          <p className="text-sm font-medium text-foreground">{t.stage[lang]}</p>
          <div className="flex flex-wrap gap-1">
            {STAGES.map((s) => (
              <button key={s} onClick={() => setF((p) => ({ ...p, stage: s }))} className={`px-2.5 py-1 rounded text-xs border transition-colors ${f.stage === s ? 'bg-primary text-primary-foreground border-primary' : 'border-border text-muted-foreground hover:text-foreground'}`}>
                {stageLabel[s][lang]}
              </button>
            ))}
          </div>
        </div>

        {field('title', t.titleField[lang])}
        {field('value', t.price[lang], 'number')}
        <p className="text-xs text-muted-foreground -mt-2">{t.depositNote[lang]}</p>
        {field('monthly', t.monthlyFee[lang], 'number')}
        {field('deadline', t.deadline[lang], 'date')}

        {(['scope', 'timeline'] as const).map((k) => (
          <div key={k} className="space-y-1">
            <label className="text-sm font-medium text-foreground">{t[k][lang]}</label>
            <textarea value={f[k]} onChange={set(k)} disabled={saving} rows={3} className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary" />
          </div>
        ))}

        <div className="space-y-1">
          <label className="text-sm font-medium text-foreground">{t.other[lang]}</label>
          <textarea value={f.other} onChange={set('other')} disabled={saving} rows={2} className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary" />
          {f.other.trim() && (
            <>
              {field('otherQuoted', t.otherQuoted[lang], 'number')}
              {field('otherMonthly', t.otherMonthly[lang], 'number')}
              <p className="text-xs text-muted-foreground">{t.otherNote[lang]}</p>
            </>
          )}
        </div>

        {f.stage === 'closed_lost' && (
          <div className="space-y-1">
            <label className="text-sm font-medium text-foreground">{t.lostReason[lang]}</label>
            <textarea value={f.lost} onChange={set('lost')} disabled={saving} rows={2} className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary" />
          </div>
        )}

        <Button onClick={save} loading={saving} className="w-full">{t.save[lang]}</Button>

        {history.length > 0 && (
          <div className="space-y-1 pt-2 border-t border-border">
            <p className="text-sm font-medium text-foreground">{t.history[lang]}</p>
            <AuditList entries={history} lang={lang} />
          </div>
        )}

    </div>
  );
};

/** Corregir lo básico de un deal abierto (nombre, deadline, alcance). El precio sale de la propuesta; el admin tiene la edición manual completa. */
const BasicForm = ({ deal, lang, onSaved, onCancel }: { deal: DealRow; lang: Lang; onSaved: (d: Deal) => void; onCancel: () => void }) => {
  const [f, setF] = useState({ title: deal.title, deadline: deal.deadline ?? '', scope: deal.scope_description ?? '' });
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (!f.title.trim()) return void toast.error(t.error[lang]);
    setSaving(true);
    const saved = await patchDeal(deal.id, { title: f.title.trim(), deadline: f.deadline || null, scope_description: f.scope.trim() || null });
    setSaving(false);
    if (!saved) return void toast.error(t.error[lang]);
    toast.success(t.saved[lang]);
    onSaved(saved);
  };
  return (
    <div className="space-y-3 rounded-md border border-border p-3">
      <div className="space-y-1">
        <label className="text-sm font-medium text-foreground">{t.titleField[lang]}</label>
        <Input value={f.title} onChange={(e) => setF((p) => ({ ...p, title: e.target.value }))} disabled={saving} />
      </div>
      <div className="space-y-1">
        <label className="text-sm font-medium text-foreground">{t.deadline[lang]}</label>
        <DatePicker lang={lang} clearable value={f.deadline} onChange={(e) => setF((p) => ({ ...p, deadline: e.target.value }))} disabled={saving} className="w-full" />
      </div>
      <div className="space-y-1">
        <label className="text-sm font-medium text-foreground">{t.scope[lang]}</label>
        <textarea value={f.scope} onChange={(e) => setF((p) => ({ ...p, scope: e.target.value }))} disabled={saving} rows={3} className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary" />
      </div>
      <div className="flex gap-2">
        <Button size="sm" loading={saving} onClick={save}>{t.save[lang]}</Button>
        <Button size="sm" variant="ghost" disabled={saving} onClick={onCancel}>{t.cancel[lang]}</Button>
      </div>
    </div>
  );
};

/** «Ganado»: la forma de pago que acordó el cliente. De ahí sale el valor del contrato (sin IVA). */
const WonChooser = ({ proposal, lang, busy, onConfirm, onCancel }: { proposal: ProposalRow; lang: Lang; busy: boolean; onConfirm: (w: { scheme: SchemeKey; price: 'promo' | 'lista'; total: number }) => void; onCancel: () => void }) => {
  const today = new Date().toISOString().slice(0, 10);
  const inTime = !proposal.sent_at || !proposal.valid_until || today <= proposal.valid_until;
  const [price, setPrice] = useState<'promo' | 'lista'>(inTime ? 'promo' : 'lista');
  const [scheme, setScheme] = useState<SchemeKey>('tres');
  const p = proposalPricing({ promo: proposal.promo_monthly, list: proposal.list_monthly });
  const schemes = price === 'promo' ? p.promo : p.list;
  const pill = (on: boolean) => `px-2.5 py-1 rounded text-xs border transition-colors ${on ? 'bg-primary text-primary-foreground border-primary' : 'border-border text-muted-foreground hover:text-foreground'}`;
  return (
    <div className="rounded-lg border border-border bg-background p-3 space-y-3">
      <p className="text-sm font-medium text-foreground">{t.wonTitle[lang]}</p>
      <div className="flex items-center gap-1">
        <span className="text-xs text-muted-foreground mr-1">{t.priceKind[lang]}:</span>
        {(['promo', 'lista'] as const).map((k) => <button key={k} onClick={() => setPrice(k)} className={pill(price === k)}>{k === 'promo' ? t.promo[lang] : t.list[lang]}</button>)}
      </div>
      <div className="space-y-1">
        {SCHEME_KEYS.map((k) => (
          <label key={k} className="flex items-center justify-between gap-2 text-sm text-foreground cursor-pointer">
            <span className="flex items-center gap-2"><input type="radio" name="scheme" checked={scheme === k} onChange={() => setScheme(k)} />{t[k][lang]}</span>
            <span className="text-muted-foreground">{k === 'contado' ? money(schemes[k].each) : `${schemes[k].payments} × ${money(schemes[k].each)}`} {t.vat[lang]}</span>
          </label>
        ))}
      </div>
      <p className="text-sm text-foreground">{t.value[lang]}: <b>{money(schemes[scheme].total)}</b> {t.vat[lang]}</p>
      <p className="text-xs text-muted-foreground">{t.wonNote[lang]}</p>
      <div className="flex gap-2">
        <Button size="sm" loading={busy} onClick={() => onConfirm({ scheme, price, total: schemes[scheme].total })}>{t.confirmWon[lang]}</Button>
        <Button size="sm" variant="ghost" loading={busy} onClick={onCancel}>{t.cancel[lang]}</Button>
      </div>
    </div>
  );
};

const DealPanel = ({ deal, lang, onClose, onSaved, onDeleted, reassign, isAdmin }: { deal: DealRow; lang: Lang; onClose: () => void; onSaved: (d: Deal) => void; onDeleted: (id: string) => void; reassign?: React.ReactNode; isAdmin: boolean }) => {
  const navigate = useNavigate();
  const [mode, setMode] = useState<'view' | 'won' | 'lost' | 'manual' | 'edit'>('view');
  const [proposal, setProposal] = useState<ProposalRow | null | undefined>(undefined);   // undefined = cargando
  const [lost, setLost] = useState('');
  const [busy, setBusy] = useState(false);
  const stage = stageOf(deal);
  const open = stage === 'proposal' || stage === 'negotiation';
  useEffect(() => { getProposal(deal.id).then((r) => setProposal(r.ok ? r.row : null)); }, [deal.id]);

  const confirmWon = async (w: { scheme: SchemeKey; price: 'promo' | 'lista'; total: number }) => {
    setBusy(true);
    const ok = await markDealWon(deal.id, w);
    setBusy(false);
    if (!ok) return void toast.error(t.error[lang]);
    toast.success(t.saved[lang]);
    onSaved({ ...deal, stage: 'closed_won', probability: 100, value: w.total, monthly_amount: null });
  };

  const confirmLost = async () => {
    setBusy(true);
    const saved = await patchDeal(deal.id, { stage: 'closed_lost', probability: 0, lost_reason: lost.trim() || null });
    setBusy(false);
    if (!saved) return void toast.error(t.error[lang]);
    toast.success(t.saved[lang]);
    onSaved(saved);
  };

  const removeDeal = async () => {
    if (!(await wyrdConfirm({ title: deal.title, message: t.delConfirm[lang], confirmLabel: t.del[lang], cancelLabel: t.cancel[lang], danger: true }))) return;
    setBusy(true);
    const ok = await deleteDeal(deal.id);
    setBusy(false);
    if (!ok) return void toast.error(t.error[lang]);
    toast.success(t.deleted[lang]);
    onDeleted(deal.id);
  };

  const row = (label: string, value: React.ReactNode) => (
    <div className="flex justify-between gap-3 text-sm"><span className="text-muted-foreground">{label}</span><span className="text-foreground text-right">{value}</span></div>
  );

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/80 backdrop-blur-md" onClick={onClose}>
      <div className="nebu-modal h-full w-full max-w-md overflow-y-auto bg-card border-l border-border shadow-2xl p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-foreground truncate">{deal.title}</h2>
            {deal.contacts?.name && <p className="text-xs text-muted-foreground">{t.lead[lang]}: {deal.contacts.name}</p>}
          </div>
          <button onClick={onClose} aria-label="close" className="p-1 text-muted-foreground hover:text-foreground"><X size={18} /></button>
        </div>

        {reassign}

        <div className="space-y-2">
          {row(t.stage[lang], stageLabel[stage][lang])}
          {row(t.value[lang], money(deal.value))}
          {row(t.deadline[lang], day(deal.deadline, lang))}
          {deal.scope_description && <p className="text-xs text-muted-foreground whitespace-pre-wrap">{deal.scope_description}</p>}
          <p className="text-xs text-muted-foreground">
            {proposal === undefined ? '' : proposal === null ? t.noProposal[lang] : proposal.sent_at ? `${t.sentTo[lang]} ${proposal.sent_to} · ${day(proposal.sent_at, lang)}` : t.notSent[lang]}
          </p>
        </div>

        <Button className="w-full" onClick={() => navigate(`/deals/${deal.id}/proposal`)}>{t.openProposal[lang]}</Button>

        {open && mode === 'view' && (
          <div className="flex gap-2">
            <Button variant="outline" className="flex-1" onClick={() => setMode('edit')}>{t.editData[lang]}</Button>
          </div>
        )}

        {open && mode === 'edit' && <BasicForm deal={deal} lang={lang} onSaved={onSaved} onCancel={() => setMode('view')} />}

        {open && mode === 'view' && (
          <div className="flex gap-2">
            <Button variant="outline" className="flex-1" onClick={() => setMode('won')}>{t.markWon[lang]}</Button>
            <Button variant="outline" className="flex-1" onClick={() => setMode('lost')}>{t.markLost[lang]}</Button>
          </div>
        )}

        {open && mode === 'won' && (proposal ? (
          <WonChooser proposal={proposal} lang={lang} busy={busy} onConfirm={confirmWon} onCancel={() => setMode('view')} />
        ) : (
          <div className="space-y-2">
            <p className="text-sm text-amber-500">{t.needProposal[lang]}</p>
            <Button size="sm" variant="ghost" onClick={() => setMode('view')}>{t.cancel[lang]}</Button>
          </div>
        ))}

        {open && mode === 'lost' && (
          <div className="space-y-2">
            <label className="text-sm font-medium text-foreground">{t.lostReason[lang]}</label>
            <textarea value={lost} onChange={(e) => setLost(e.target.value)} disabled={busy} rows={2} className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary" />
            <div className="flex gap-2">
              <Button size="sm" loading={busy} onClick={confirmLost}>{t.confirmLost[lang]}</Button>
              <Button size="sm" variant="ghost" loading={busy} onClick={() => setMode('view')}>{t.cancel[lang]}</Button>
            </div>
          </div>
        )}

        {stage === 'proposal' && (
          <Button variant="outline" className="w-full" loading={busy} onClick={removeDeal}>{t.del[lang]}</Button>
        )}

        {isAdmin && (
          <div className="pt-2 border-t border-border space-y-3">
            <button onClick={() => setMode(mode === 'manual' ? 'view' : 'manual')} className="text-xs text-muted-foreground underline hover:text-foreground">{t.manual[lang]}</button>
            {mode === 'manual' && <ManualForm deal={deal} lang={lang} onSaved={onSaved} />}
          </div>
        )}
      </div>
    </div>
  );
};

export default DealsPage;
