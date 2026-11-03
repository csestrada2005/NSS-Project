import { useCachedState } from '@/utils/dataCache';
import { Select } from '@/components/ui/Select';
import PageLoading from '@/components/brand/PageLoading';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/contexts/LanguageContext';
import {
  getFinanceProjects, getUnlinkedPayments, getForgeProjectsToLink, getFinanceSettings, saveFinanceSettings, linkForgeProject, assignPayment,
  getProjectCosts, addProjectCost, deleteProjectCost, getCharges, createChargeRequest,
  type FinanceSettings, type ProjectCostRow, type UnlinkedPayment, type ChargeRow,
} from '@/services/data/supabaseData';
import { projectFigures, COMMISSION_MONTHS, type ProjectRow } from '@/utils/finance';
import { formatCredits } from '@/lib/creditDisplay';

type Lang = 'en' | 'es';

const t = {
  rates: { en: 'Rates', es: 'Ajustes' },
  fx: { en: 'Exchange rate (MXN per USD)', es: 'Tipo de cambio (MXN por USD)' },
  alertPct: { en: 'Warn when costs pass this % of what was collected', es: 'Avisar cuando los costos pasen este % de lo cobrado' },
  save: { en: 'Save', es: 'Guardar' },
  saved: { en: 'Saved.', es: 'Guardado.' },
  empty: { en: 'There are no won projects yet.', es: 'Aún no hay proyectos ganados.' },
  seller: { en: 'Salesperson', es: 'Vendedor' },
  monthly: { en: 'monthly', es: 'mensualidad' },
  collected: { en: 'Collected', es: 'Cobrado' },
  credits: { en: 'Forge credits', es: 'Créditos de Forge' },
  extras: { en: 'Extra costs', es: 'Gastos extra' },
  commission: { en: 'Commission (estimate)', es: 'Comisión (estimada)' },
  margin: { en: 'Margin', es: 'Margen' },
  warn: { en: 'Costs are', es: 'Los costos son' },
  warnOf: { en: 'of what was collected', es: 'de lo cobrado' },
  warnNone: { en: 'Costs but nothing collected yet', es: 'Hay costos y aún no se cobra nada' },
  commissionNote: { en: `10% of the monthly fee x ${COMMISSION_MONTHS} months`, es: `10% de la mensualidad x ${COMMISSION_MONTHS} meses` },
  wyrd: { en: 'Wyrd project', es: 'Proyecto de Wyrd' },
  notLinked: { en: 'Not linked: credits show as 0', es: 'Por iniciar: aún no hay proyecto en Wyrd, los créditos salen en 0' },
  pickWyrd: { en: 'Choose a Wyrd project…', es: 'Elige un proyecto de Wyrd…' },
  link: { en: 'Link', es: 'Ligar' },
  linked: { en: 'Linked.', es: 'Ligado.' },
  concept: { en: 'What was it', es: 'Qué fue' },
  amount: { en: 'Amount (MXN)', es: 'Monto (MXN)' },
  addExtra: { en: 'Add extra cost', es: 'Agregar gasto extra' },
  del: { en: 'Delete', es: 'Borrar' },
  unlinked: { en: 'Paid payments without a project', es: 'Pagos cobrados sin proyecto' },
  unlinkedNote: { en: 'Assign each one so it counts in its project.', es: 'Asigna cada uno para que cuente en su proyecto.' },
  pickProject: { en: 'Choose a project…', es: 'Elige un proyecto…' },
  assign: { en: 'Assign', es: 'Asignar' },
  noneUnlinked: { en: 'Every paid payment already has a project.', es: 'Todos los pagos cobrados ya tienen proyecto.' },
  charges: { en: 'Charges', es: 'Cobros' },
  noCharges: { en: 'No charges yet.', es: 'Aún no hay cobros.' },
  chargeKind: { en: 'Charge type', es: 'Tipo de cobro' },
  monthlyFee: { en: 'Monthly fee', es: 'Mensualidad' },
  single: { en: 'One-time payment', es: 'Pago único' },
  chargeMonth: { en: 'Month', es: 'Mes' },
  chargeConcept: { en: 'What is it for', es: 'Concepto' },
  chargeAmount: { en: 'Amount to charge (MXN)', es: 'Monto a cobrar (MXN)' },
  chargeDue: { en: 'Due date (optional)', es: 'Fecha límite (opcional)' },
  createCharge: { en: 'Create charge', es: 'Crear cobro' },
  chargeCreated: { en: 'Charge created. The client will see it in their payments.', es: 'Cobro creado. El cliente lo verá en sus pagos.' },
  pendingTag: { en: 'Pending', es: 'Pendiente' },
  paidTag: { en: 'Paid', es: 'Pagado' },
  due: { en: 'due', es: 'vence' },
  loadFail: { en: 'Could not load the projects.', es: 'No se pudieron cargar los proyectos.' },
  error: { en: 'Something went wrong. Your data is still here.', es: 'Algo salió mal. Tus datos siguen aquí.' },
};

const money = (n: number, lang: Lang) => new Intl.NumberFormat(lang === 'es' ? 'es-MX' : 'en-US', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 }).format(n);
const field = 'rounded-md border border-border bg-background px-3 py-1.5 text-sm';

export const ProyectosTab = () => {
  const { lang } = useLanguage();
  const [projects, setProjects] = useCachedState<ProjectRow[] | null>('finanzas:projects', null);
  const [settings, setSettings] = useCachedState<FinanceSettings | null>('finanzas:settings', null);
  const [costs, setCosts] = useState<ProjectCostRow[]>([]);
  const [unlinked, setUnlinked] = useState<UnlinkedPayment[]>([]);
  const [charges, setCharges] = useState<ChargeRow[]>([]);
  const [forge, setForge] = useState<{ id: string; name: string }[]>([]);
  const [failed, setFailed] = useState(false);
  const [fx, setFx] = useState('');
  const [pct, setPct] = useState('');

  const load = useCallback(async () => {
    const [p, s, c, u, f, ch] = await Promise.all([getFinanceProjects(), getFinanceSettings(), getProjectCosts(), getUnlinkedPayments(), getForgeProjectsToLink(), getCharges()]);
    if (!p || !s) return void setFailed(true);
    setProjects(p); setSettings(s); setCosts(c ?? []); setUnlinked(u ?? []); setForge(f); setCharges(ch ?? []);
    setFx(String(s.usd_mxn)); setPct(String(s.alert_pct));
  }, []);
  useEffect(() => { load(); }, [load]);

  if (failed) return <p className="text-sm text-muted-foreground py-10 text-center">{t.loadFail[lang]}</p>;
  if (!projects || !settings) return <PageLoading />;

  const saveRates = async () => {
    const next = { usd_mxn: Number(fx), alert_pct: Math.round(Number(pct)) };
    if (!(next.usd_mxn > 0) || !(next.alert_pct >= 1 && next.alert_pct <= 100)) return void toast.error(t.error[lang]);
    if (!(await saveFinanceSettings(next))) return void toast.error(t.error[lang]);
    setSettings(next);
    toast.success(t.saved[lang]);
  };

  const ratesChanged = Number(fx) !== settings.usd_mxn || Math.round(Number(pct)) !== settings.alert_pct;

  return (
    <div className="space-y-8">
      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-foreground">{t.rates[lang]}</h2>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs text-muted-foreground space-y-1 block">{t.fx[lang]}
            <input aria-label={t.fx[lang]} type="number" min="0" step="0.01" value={fx} onChange={(e) => setFx(e.target.value)} className={`${field} w-32 block`} />
          </label>
          <label className="text-xs text-muted-foreground space-y-1 block">{t.alertPct[lang]}
            <input aria-label={t.alertPct[lang]} type="number" min="1" max="100" value={pct} onChange={(e) => setPct(e.target.value)} className={`${field} w-24 block`} />
          </label>
          <Button size="sm" onClick={saveRates} disabled={!ratesChanged}>{t.save[lang]}</Button>
        </div>
      </section>

      {projects.length === 0 && <p className="text-sm text-muted-foreground py-6 text-center">{t.empty[lang]}</p>}
      {projects.map((p) => <ProjectCard key={p.group_id} p={p} settings={settings} costs={costs.filter((c) => c.group_id === p.group_id)} charges={charges.filter((c) => c.group_id === p.group_id)} forge={forge} lang={lang} onChange={load} />)}

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-foreground">{t.unlinked[lang]}</h2>
        <p className="text-xs text-muted-foreground">{t.unlinkedNote[lang]}</p>
        {unlinked.length === 0 && <p className="text-xs text-muted-foreground">{t.noneUnlinked[lang]}</p>}
        {unlinked.map((u) => <UnlinkedRow key={u.id} u={u} projects={projects} lang={lang} onChange={load} />)}
      </section>
    </div>
  );
};

const ProjectCard = ({ p, settings, costs, charges, forge, lang, onChange }: { p: ProjectRow; settings: FinanceSettings; costs: ProjectCostRow[]; charges: ChargeRow[]; forge: { id: string; name: string }[]; lang: Lang; onChange: () => void }) => {
  const f = projectFigures(p, settings.usd_mxn, settings.alert_pct);
  const [wyrd, setWyrd] = useState('');
  const [concept, setConcept] = useState('');
  const [amount, setAmount] = useState('');
  const linkedName = forge.find((x) => x.id === p.forge_project_id)?.name;
  const [kind, setKind] = useState<'mensualidad' | 'unico'>(p.monthly_amount > 0 ? 'mensualidad' : 'unico');
  const [chargeMonth, setChargeMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [chargeConcept, setChargeConcept] = useState('');
  const [chargeAmount, setChargeAmount] = useState(p.monthly_amount > 0 ? String(p.monthly_amount) : '');
  const [chargeDue, setChargeDue] = useState('');
  const [creating, setCreating] = useState(false);

  const link = async () => {
    if (!wyrd) return;
    if (!(await linkForgeProject(p.group_id, wyrd))) return void toast.error(t.error[lang]);
    toast.success(t.linked[lang]); setWyrd(''); onChange();
  };
  const add = async () => {
    const value = Number(amount);
    if (!concept.trim() || !(value > 0)) return;
    if (!(await addProjectCost(p.group_id, concept.trim(), value))) return void toast.error(t.error[lang]);
    setConcept(''); setAmount(''); onChange();
  };
  const createCharge = async () => {
    const amount = Number(chargeAmount);
    if (!(amount > 0) || creating || (kind === 'unico' && !chargeConcept.trim())) return;
    setCreating(true);
    const res = await createChargeRequest({ groupId: p.group_id, kind, amount, ...(kind === 'mensualidad' ? { period: chargeMonth } : { concept: chargeConcept.trim() }), ...(chargeDue ? { dueDate: chargeDue } : {}) });
    setCreating(false);
    if (!res.ok) return void toast.error(res.message);
    toast.success(t.chargeCreated[lang]);
    if (kind === 'unico') { setChargeConcept(''); setChargeAmount(''); }
    setChargeDue('');
    onChange();
  };
  const remove = async (id: string) => {
    if (!(await deleteProjectCost(id))) return void toast.error(t.error[lang]);
    onChange();
  };

  const Fig = ({ label, value, tone, note }: { label: string; value: string; tone?: string; note?: string }) => (
    <div><p className="text-xs text-muted-foreground">{label}</p><p className={`text-base font-bold ${tone ?? 'text-foreground'}`}>{value}</p>{note && <p className="text-[11px] text-muted-foreground">{note}</p>}</div>
  );

  return (
    <article className="rounded-lg border border-border bg-card p-4 space-y-4">
      <div>
        <p className="text-lg font-semibold text-foreground">{p.name}</p>
        <p className="text-xs text-muted-foreground">{t.seller[lang]}: {p.seller ?? '—'} · {money(p.deal_value, lang)}{p.monthly_amount > 0 ? ` + ${money(p.monthly_amount, lang)} ${t.monthly[lang]}` : ''}</p>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <Fig label={t.collected[lang]} value={money(p.collected, lang)} />
        <Fig label={t.credits[lang]} value={money(f.creditsMxn, lang)} note={`${formatCredits(p.credits_units)} ${lang === 'es' ? 'créditos' : 'credits'}`} />
        <Fig label={t.extras[lang]} value={money(p.extras, lang)} />
        <Fig label={t.commission[lang]} value={money(f.commission, lang)} note={t.commissionNote[lang]} />
        <Fig label={t.margin[lang]} value={money(f.margin, lang)} tone={f.margin < 0 ? 'text-red-500' : 'text-emerald-500'} />
      </div>
      {f.alert && (
        <p className="text-sm text-amber-500">⚠ {f.spentPct === null ? t.warnNone[lang] : `${t.warn[lang]} ${Math.round(f.spentPct)}% ${t.warnOf[lang]}`}</p>
      )}

      <div className="space-y-1">
        <p className="text-xs font-semibold text-foreground">{t.wyrd[lang]}: <span className="font-normal text-muted-foreground">{p.forge_project_id ? (linkedName ?? p.forge_project_id.slice(0, 8)) : t.notLinked[lang]}</span></p>
        <div className="flex flex-wrap gap-2">
          <Select aria-label={`${t.wyrd[lang]} ${p.name}`} value={wyrd} onChange={(e) => setWyrd(e.target.value)} className={field}>
            <option value="">{t.pickWyrd[lang]}</option>
            {forge.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </Select>
          <Button size="sm" variant="outline" onClick={link} disabled={!wyrd}>{t.link[lang]}</Button>
        </div>
      </div>

      <div className="space-y-1">
        {costs.map((c) => (
          <div key={c.id} className="flex items-center justify-between gap-2 text-sm">
            <span className="text-foreground">{c.concept}</span>
            <span className="flex items-center gap-2"><b>{money(c.amount, lang)}</b><Button size="sm" variant="outline" onClick={() => remove(c.id)}>{t.del[lang]}</Button></span>
          </div>
        ))}
        <div className="flex flex-wrap gap-2 pt-1">
          <input aria-label={`${t.concept[lang]} ${p.name}`} placeholder={t.concept[lang]} value={concept} onChange={(e) => setConcept(e.target.value)} maxLength={200} className={`${field} flex-1 min-w-[10rem]`} />
          <input aria-label={`${t.amount[lang]} ${p.name}`} placeholder={t.amount[lang]} type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${field} w-32`} />
          <Button size="sm" variant="outline" onClick={add} disabled={!concept.trim() || !(Number(amount) > 0)}>{t.addExtra[lang]}</Button>
        </div>
      </div>

      <div className="space-y-2 border-t border-border pt-3">
        <p className="text-xs font-semibold text-foreground">{t.charges[lang]}</p>
        {charges.length === 0 && <p className="text-xs text-muted-foreground">{t.noCharges[lang]}</p>}
        {charges.map((c) => (
          <div key={c.id} className="flex items-center justify-between gap-2 text-sm">
            <span className="text-foreground">{c.concept}{c.status === 'pending' && c.due_date ? <span className="text-xs text-muted-foreground"> · {t.due[lang]} {c.due_date}</span> : null}</span>
            <span className="flex items-center gap-2"><b>{money(c.amount, lang)}</b><span className={c.status === 'paid' ? 'text-xs text-emerald-500' : 'text-xs text-amber-500'}>{c.status === 'paid' ? t.paidTag[lang] : t.pendingTag[lang]}</span></span>
          </div>
        ))}
        <div className="flex flex-wrap items-end gap-2 pt-1">
          <Select aria-label={`${t.chargeKind[lang]} ${p.name}`} value={kind} onChange={(e) => setKind(e.target.value as 'mensualidad' | 'unico')} className={field}>
            <option value="mensualidad">{t.monthlyFee[lang]}</option><option value="unico">{t.single[lang]}</option>
          </Select>
          {kind === 'mensualidad'
            ? <input aria-label={`${t.chargeMonth[lang]} ${p.name}`} type="month" value={chargeMonth} onChange={(e) => setChargeMonth(e.target.value)} className={field} />
            : <input aria-label={`${t.chargeConcept[lang]} ${p.name}`} placeholder={t.chargeConcept[lang]} value={chargeConcept} onChange={(e) => setChargeConcept(e.target.value)} maxLength={200} className={`${field} flex-1 min-w-[10rem]`} />}
          <input aria-label={`${t.chargeAmount[lang]} ${p.name}`} placeholder={t.chargeAmount[lang]} type="number" min="0" step="0.01" value={chargeAmount} onChange={(e) => setChargeAmount(e.target.value)} className={`${field} w-40`} />
          <input aria-label={`${t.chargeDue[lang]} ${p.name}`} type="date" value={chargeDue} onChange={(e) => setChargeDue(e.target.value)} className={field} />
          <Button size="sm" onClick={createCharge} disabled={creating || !(Number(chargeAmount) > 0) || (kind === 'unico' && !chargeConcept.trim()) || (kind === 'mensualidad' && !chargeMonth)}>{t.createCharge[lang]}</Button>
        </div>
      </div>
    </article>
  );
};

const UnlinkedRow = ({ u, projects, lang, onChange }: { u: UnlinkedPayment; projects: ProjectRow[]; lang: Lang; onChange: () => void }) => {
  const [group, setGroup] = useState('');
  const assign = async () => {
    if (!group) return;
    if (!(await assignPayment(u.id, group))) return void toast.error(t.error[lang]);
    onChange();
  };
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm">
      <span className="min-w-0 truncate text-foreground">{u.description || u.invoice_number || '—'} · <b>{money(u.amount, lang)}</b></span>
      <span className="flex gap-2">
        <Select aria-label={`${t.pickProject[lang]} ${u.id}`} value={group} onChange={(e) => setGroup(e.target.value)} className={field}>
          <option value="">{t.pickProject[lang]}</option>
          {projects.map((p) => <option key={p.group_id} value={p.group_id}>{p.name}</option>)}
        </Select>
        <Button size="sm" variant="outline" onClick={assign} disabled={!group}>{t.assign[lang]}</Button>
      </span>
    </div>
  );
};
