import { useCachedState } from '@/utils/dataCache';
import { InlineEdit } from '@/components/crm/InlineEdit';
import { Select } from '@/components/ui/Select';
import PageLoading from '@/components/brand/PageLoading';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/contexts/LanguageContext';
import { getFinanceOverview, getCosts, addCost, endCost, deleteCost, getTeamPayouts, updateCost, type FinanceOverview, type TeamPayout } from '@/services/data/supabaseData';
import { monthKey, addMonths, lastMonths, costAppliesTo, monthTotals, profit, coverage, type CostRow } from '@/utils/finance';
import { useBusyKey } from '@/hooks/useBusyKey';
import { ProyectosTab } from './ProyectosTab';
import StaffFinance from '../finance/StaffFinance';
import TeamPayouts from '../finance/TeamPayouts';

type Lang = 'en' | 'es';

const t = {
  title: { en: 'Finance', es: 'Finanzas' },
  subtitle: { en: 'The month in pesos: what came in, what it cost and what is left.', es: 'El mes en pesos: lo que entró, lo que costó y lo que queda.' },
  prev: { en: 'Previous month', es: 'Mes anterior' },
  next: { en: 'Next month', es: 'Mes siguiente' },
  collected: { en: 'Collected', es: 'Cobrado' },
  fixed: { en: 'Fixed costs', es: 'Costos fijos' },
  variable: { en: 'Variable costs', es: 'Costos variables' },
  team: { en: 'Team payments', es: 'Pagos al equipo' },
  edit: { en: 'Edit', es: 'Editar' },
  editHint: { en: 'A fixed cost changes in every month it applies to.', es: 'Un costo fijo cambia en todos los meses en que aplica.' },
  profit: { en: 'Profit', es: 'Ganancia' },
  recurring: { en: 'Monthly fees (recurring income)', es: 'Mensualidades (ingreso recurrente)' },
  coverage: { en: 'cover of the fixed costs', es: 'de los costos fijos cubiertas' },
  noFixed: { en: 'There are no fixed costs this month.', es: 'No hay costos fijos este mes.' },
  history: { en: 'Last 6 months', es: 'Últimos 6 meses' },
  month: { en: 'Month', es: 'Mes' },
  costs: { en: 'Costs', es: 'Costos' },
  kind: { en: 'Type', es: 'Tipo' },
  fijo: { en: 'Fixed (repeats every month)', es: 'Fijo (se repite cada mes)' },
  variable1: { en: 'Variable (only this month)', es: 'Variable (solo este mes)' },
  name: { en: 'What is it', es: 'Qué es' },
  amount: { en: 'Amount (MXN)', es: 'Monto (MXN)' },
  add: { en: 'Add cost', es: 'Agregar costo' },
  added: { en: 'Cost added.', es: 'Costo agregado.' },
  noCosts: { en: 'No costs this month.', es: 'Sin costos este mes.' },
  stop: { en: 'Stop from this month', es: 'Terminar desde este mes' },
  del: { en: 'Delete', es: 'Borrar' },
  card: { en: 'card', es: 'tarjeta' },
  receivable: { en: 'To collect', es: 'Por cobrar' },
  pending: { en: 'Pending', es: 'Pendiente' },
  overdue: { en: 'Overdue', es: 'Vencido' },
  none: { en: 'Nothing to collect.', es: 'Nada por cobrar.' },
  due: { en: 'due', es: 'vence' },
  loadFail: { en: 'Could not load Finance.', es: 'No se pudo cargar Finanzas.' },
  error: { en: 'Something went wrong. Your data is still here.', es: 'Algo salió mal. Tus datos siguen aquí.' },
};

const money = (n: number, lang: Lang) => new Intl.NumberFormat(lang === 'es' ? 'es-MX' : 'en-US', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 }).format(n);
const monthLabel = (key: string, lang: Lang) => new Date(`${key}T12:00:00`).toLocaleDateString(lang === 'es' ? 'es-MX' : 'en-US', { month: 'long', year: 'numeric' });

const MesTab = () => {
  const { lang } = useLanguage();
  const [month, setMonth] = useState(() => monthKey(new Date()));
  const [overview, setOverview] = useCachedState<FinanceOverview | null>(`finanzas:overview:${month}`, null);
  const [costs, setCosts] = useCachedState<CostRow[] | null>('finanzas:costs', null);
  const [payouts, setPayouts] = useCachedState<TeamPayout[] | null>('finanzas:payouts', null);
  const [failed, setFailed] = useState(false);
  const [kind, setKind] = useState<'fijo' | 'variable'>('fijo');
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [saving, setSaving] = useState(false);

  const months = useMemo(() => lastMonths(month, 6), [month]);

  useEffect(() => { getCosts().then((c) => (c === null ? setFailed(true) : setCosts(c))); }, []);
  useEffect(() => { getTeamPayouts().then((r) => r && setPayouts(r)); }, []);   // si falla, el mes se ve sin esa línea
  useEffect(() => {
    getFinanceOverview(months[0], month).then((o) => (o === null ? setFailed(true) : setOverview(o)));
  }, [months, month]);

  const reloadCosts = useCallback(() => { getCosts().then((c) => c && setCosts(c)); }, []);

  const save = async () => {
    const value = Number(amount);
    if (!name.trim() || !(value > 0) || saving) return;
    setSaving(true);
    const ok = await addCost({ kind, name: name.trim(), amount: value, start_month: month });
    setSaving(false);
    if (!ok) return void toast.error(t.error[lang]);
    toast.success(t.added[lang]);
    setName(''); setAmount('');
    reloadCosts();
  };

  const { busy, run } = useBusyKey();
  const stop = async (c: CostRow) => {
    if (!(await endCost(c.id, addMonths(month, -1)))) return void toast.error(t.error[lang]);
    reloadCosts();
  };
  const [editing, setEditing] = useState<string | null>(null);
  const saveCost = async (c: CostRow, v: Record<string, string>) => {
    const value = Number(v.amount);
    if (!(value > 0) || !(await updateCost(c.id, v.name.trim(), value))) { toast.error(t.error[lang]); return false; }
    reloadCosts();
    return true;
  };
  const remove = async (c: CostRow) => {
    if (!(await deleteCost(c.id))) return void toast.error(t.error[lang]);
    reloadCosts();
  };

  if (failed) return <p className="text-sm text-muted-foreground py-10 text-center">{t.loadFail[lang]}</p>;
  if (!overview || !costs) return <PageLoading />;

  const paidOf = (m: string) => overview.income_by_month.find((r) => r.month === m)?.paid ?? 0;
  // Lo ya pagado al equipo cuenta en el mes en que se pagó (los «por pagar» y «solicitado» todavía no salieron de la caja).
  const teamOf = (m: string) => (payouts ?? []).filter((p) => p.status === 'pagado' && p.paid_at && monthKey(new Date(p.paid_at)) === m).reduce((a, p) => a + p.amount, 0);
  const totals = monthTotals(costs, month);
  const income = paidOf(month);
  const gain = profit(income, totals) - teamOf(month);
  const cover = coverage(overview.mrr, totals.fijos);
  const monthCosts = costs.filter((c) => costAppliesTo(c, month));
  const field = 'rounded-md border border-border bg-background px-3 py-1.5 text-sm';

  const Card = ({ label, value, tone }: { label: string; value: number; tone?: string }) => (
    <div className="rounded-lg border border-border bg-card p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`text-xl font-bold ${tone ?? 'text-foreground'}`}>{money(value, lang)}</p>
    </div>
  );

  return (
    <div className="space-y-8 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold text-foreground">{t.title[lang]}</h1>
        <p className="text-sm text-muted-foreground mt-1">{t.subtitle[lang]}</p>
      </div>

      <div className="flex items-center gap-3">
        <Button size="sm" variant="outline" aria-label={t.prev[lang]} onClick={() => setMonth(addMonths(month, -1))}>‹</Button>
        <p className="text-lg font-semibold text-foreground capitalize min-w-[10rem] text-center">{monthLabel(month, lang)}</p>
        <Button size="sm" variant="outline" aria-label={t.next[lang]} onClick={() => setMonth(addMonths(month, 1))}>›</Button>
      </div>

      <div className="grid gap-3 grid-cols-2 md:grid-cols-5">
        <Card label={t.collected[lang]} value={income} />
        <Card label={t.fixed[lang]} value={totals.fijos} />
        <Card label={t.variable[lang]} value={totals.variables} />
        <Card label={t.team[lang]} value={teamOf(month)} />
        <Card label={t.profit[lang]} value={gain} tone={gain < 0 ? 'text-red-500' : 'text-emerald-500'} />
      </div>

      <p className="text-sm text-muted-foreground">
        {t.recurring[lang]}: <b className="text-foreground">{money(overview.mrr, lang)}</b> ·{' '}
        {cover === null ? t.noFixed[lang] : <><b className="text-foreground">{Math.round(cover * 100)}%</b> {t.coverage[lang]}</>}
      </p>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-foreground">{t.history[lang]}</h2>
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground"><tr className="text-left">
              <th className="p-2">{t.month[lang]}</th><th className="p-2">{t.collected[lang]}</th><th className="p-2">{t.fixed[lang]}</th><th className="p-2">{t.variable[lang]}</th><th className="p-2">{t.team[lang]}</th><th className="p-2">{t.profit[lang]}</th>
            </tr></thead>
            <tbody>
              {months.map((m) => {
                const mt = monthTotals(costs, m);
                const g = profit(paidOf(m), mt) - teamOf(m);
                return (
                  <tr key={m} className="border-t border-border">
                    <td className="p-2 capitalize">{monthLabel(m, lang)}</td><td className="p-2">{money(paidOf(m), lang)}</td>
                    <td className="p-2">{money(mt.fijos, lang)}</td><td className="p-2">{money(mt.variables, lang)}</td><td className="p-2">{money(teamOf(m), lang)}</td>
                    <td className={`p-2 font-medium ${g < 0 ? 'text-red-500' : ''}`}>{money(g, lang)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-foreground">{t.costs[lang]} · <span className="capitalize">{monthLabel(month, lang)}</span></h2>
        <div className="flex flex-wrap gap-2">
          <Select aria-label={t.kind[lang]} value={kind} onChange={(e) => setKind(e.target.value as 'fijo' | 'variable')} className={field}>
            <option value="fijo">{t.fijo[lang]}</option><option value="variable">{t.variable1[lang]}</option>
          </Select>
          <input aria-label={t.name[lang]} placeholder={t.name[lang]} value={name} onChange={(e) => setName(e.target.value)} maxLength={200} className={`${field} flex-1 min-w-[10rem]`} />
          <input aria-label={t.amount[lang]} placeholder={t.amount[lang]} type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${field} w-36`} />
          <Button size="sm" onClick={save} disabled={saving || !name.trim() || !(Number(amount) > 0)}>{t.add[lang]}</Button>
        </div>
        {monthCosts.length === 0 && <p className="text-xs text-muted-foreground">{t.noCosts[lang]}</p>}
        {monthCosts.map((c) => editing === c.id ? (
          <InlineEdit key={c.id} lang={lang} fields={[{ key: 'name', label: t.name[lang], max: 120 }, { key: 'amount', label: t.amount[lang], type: 'number' }]} values={{ name: c.name, amount: String(c.amount) }} hint={c.kind === 'fijo' ? t.editHint[lang] : undefined} onSave={(v) => saveCost(c, v)} onCancel={() => setEditing(null)} />
        ) : (
          <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2">
            <div className="min-w-0">
              <p className="text-sm font-medium text-foreground">{c.name}</p>
              <p className="text-xs text-muted-foreground">{c.kind === 'fijo' ? t.fixed[lang] : t.variable[lang]}{c.source === 'tarjeta' ? ` · ${t.card[lang]}` : ''}</p>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-foreground">{money(c.amount, lang)}</span>
              <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => setEditing(c.id)}>{t.edit[lang]}</Button>
              {c.kind === 'fijo' && c.start_month < month && <Button size="sm" variant="outline" loading={busy === 's' + c.id} disabled={busy !== null} onClick={() => run('s' + c.id, () => stop(c))}>{t.stop[lang]}</Button>}
              <Button size="sm" variant="outline" loading={busy === 'd' + c.id} disabled={busy !== null} onClick={() => run('d' + c.id, () => remove(c))}>{t.del[lang]}</Button>
            </div>
          </div>
        ))}
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-foreground">{t.receivable[lang]}</h2>
        <p className="text-sm text-muted-foreground">{t.pending[lang]}: <b className="text-foreground">{money(overview.pending_total, lang)}</b> · {t.overdue[lang]}: <b className="text-red-500">{money(overview.overdue_total, lang)}</b></p>
        {overview.receivables.length === 0 && <p className="text-xs text-muted-foreground">{t.none[lang]}</p>}
        {overview.receivables.map((r) => (
          <div key={r.id} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm">
            <span className="min-w-0 truncate text-foreground">{r.description || r.invoice_number || '—'}{r.due_date ? <span className="text-xs text-muted-foreground"> · {t.due[lang]} {r.due_date}</span> : null}</span>
            <span className={r.status === 'overdue' ? 'font-semibold text-red-500' : 'font-semibold text-foreground'}>{money(r.amount, lang)}</span>
          </div>
        ))}
      </section>
    </div>
  );
};

const FinanzasPage = () => {
  const { lang } = useLanguage();
  const [tab, setTab] = useState<'mes' | 'proyectos' | 'pagos' | 'devs'>('mes');
  const tabs: { id: 'mes' | 'proyectos' | 'pagos' | 'devs'; label: string }[] = [
    { id: 'mes', label: lang === 'es' ? 'El mes' : 'The month' },
    { id: 'proyectos', label: lang === 'es' ? 'Proyectos' : 'Projects' },
    { id: 'pagos', label: lang === 'es' ? 'Pagos' : 'Payments' },
    { id: 'devs', label: lang === 'es' ? 'Pagos al equipo' : 'Team payments' },
  ];
  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex gap-1 border-b border-border">
        {tabs.map((x) => (
          <button key={x.id} onClick={() => setTab(x.id)} className={`px-4 py-2 text-sm font-medium -mb-px border-b-2 transition-colors ${tab === x.id ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>{x.label}</button>
        ))}
      </div>
      {tab === 'mes' ? <MesTab /> : tab === 'pagos' ? <StaffFinance /> : tab === 'devs' ? <TeamPayouts manage /> : (
        <>
          <div>
            <h1 className="text-2xl font-bold text-foreground">{t.title[lang]}</h1>
            <p className="text-sm text-muted-foreground mt-1">{lang === 'es' ? 'Cuánto deja cada proyecto: lo cobrado menos créditos de Forge, gastos extra y comisión.' : 'What each project leaves: collected minus Forge credits, extra costs and commission.'}</p>
          </div>
          <ProyectosTab />
        </>
      )}
    </div>
  );
};

export default FinanzasPage;
