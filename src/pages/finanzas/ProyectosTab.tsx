import { openFileViewer } from '@/components/ui/fileViewer';
import { useCachedState } from '@/utils/dataCache';
import { wyrdConfirm } from '@/components/ui/wyrdDialog';
import { InlineEdit } from '@/components/crm/InlineEdit';
import { DatePicker } from '@/components/ui/DatePicker';
import { useBusyKey } from '@/hooks/useBusyKey';
import { Select } from '@/components/ui/Select';
import PageLoading from '@/components/brand/PageLoading';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/Skeleton';
import { useLanguage } from '@/contexts/LanguageContext';
import {
  getFinanceProjects, getUnlinkedPayments, getForgeProjectsToLink, getFinanceSettings, saveFinanceSettings, linkForgeProject, assignPayment,
  getProjectCosts, addProjectCost, deleteProjectCost, updateProjectCost, updateCharge, cancelCharge, getCharges, createChargeRequest,
  getBankInfo, setBankInfo, ensurePlanCharges, getProofs, getProofUrl, confirmTransfer, rejectProof, recordPaidCharge,
  type BankInfo, type TransferProof, type FinanceSettings, type ProjectCostRow, type UnlinkedPayment, type ChargeRow,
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
  invoiceTag: { en: 'Requires invoice', es: 'Requiere factura' },
  bankEdit: { en: 'click to view or edit', es: 'clic para ver o editar' },
  reviewTag: { en: 'Receipt in review', es: 'Comprobante en revisión' },
  viewProof: { en: 'View receipt', es: 'Ver comprobante' },
  confirm: { en: 'Confirm payment', es: 'Confirmar pago' },
  reject: { en: 'Reject', es: 'Rechazar' },
  markTransfer: { en: 'Mark paid (transfer)', es: 'Marcar pagado (transferencia)' },
  confirmed: { en: 'Payment confirmed.', es: 'Pago confirmado.' },
  recordTitle: { en: 'Record a payment received (not sent to the client)', es: 'Anotar un pago recibido (no se le manda al cliente)' },
  recordConcept: { en: 'What was it (e.g. Advance by transfer)', es: 'Qué fue (ej. Anticipo por transferencia)' },
  record: { en: 'Record payment', es: 'Anotar pago' },
  recorded: { en: 'Payment recorded. The client sees it as paid.', es: 'Pago anotado. El cliente lo ve como pagado.' },
  bankTitle: { en: 'Your bank details for receiving transfers', es: 'Tus datos para recibir transferencias' },
  bankEmpty: { en: 'No details yet: clients cannot see where to transfer. Fill in the boxes and press Save.', es: 'Aún no hay datos: los clientes no ven a dónde transferir. Llena las cajas y pulsa Guardar.' },
  bankPh: { en: 'e.g. 18-digit CLABE', es: 'Escribe aquí' },
  bankNote: { en: 'Clients see this when they choose to pay by transfer.', es: 'Los clientes ven esto cuando eligen pagar por transferencia.' },
  bBank: { en: 'Bank', es: 'Banco' }, bHolder: { en: 'Account holder', es: 'Titular' }, bAccount: { en: 'Account number', es: 'Número de cuenta' },
  bCard: { en: 'Card number', es: 'Número de tarjeta' }, bClabe: { en: 'CLABE', es: 'CLABE interbancaria' }, bHint: { en: 'Concept the client should write', es: 'Concepto que debe escribir el cliente' },
  paidTag: { en: 'Paid', es: 'Pagado' },
  edit: { en: 'Edit', es: 'Editar' },
  cancelCharge: { en: 'Cancel charge', es: 'Cancelar cobro' },
  cancelConfirm: { en: 'Cancel this charge? The client will no longer see it.', es: '¿Cancelar este cobro? El cliente ya no lo verá.' },
  keep: { en: 'Keep it', es: 'Conservarlo' },
  chargeSaved: { en: 'Charge updated.', es: 'Cobro actualizado.' },
  chargeCanceled: { en: 'Charge canceled.', es: 'Cobro cancelado.' },
  alreadyPaid: { en: 'That charge is already paid, so it cannot be changed.', es: 'Ese cobro ya está pagado, así que no se puede cambiar.' },
  hasProof: { en: 'The client already sent a receipt: confirm or reject it first.', es: 'El cliente ya mandó un comprobante: primero confírmalo o recházalo.' },
  due: { en: 'due', es: 'vence' },
  loadFail: { en: 'Could not load the projects.', es: 'No se pudieron cargar los proyectos.' },
  error: { en: 'Something went wrong. Your data is still here.', es: 'Algo salió mal. Tus datos siguen aquí.' },
  noClient: { en: 'This project has no client yet: invite them first from Clients.', es: 'Este proyecto aún no tiene cliente: invítalo primero desde Clientes.' },
};

const money = (n: number, lang: Lang) => new Intl.NumberFormat(lang === 'es' ? 'es-MX' : 'en-US', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 }).format(n);
const field = 'rounded-md border border-border bg-background px-3 py-1.5 text-sm';

export const ProyectosTab = () => {
  const { lang } = useLanguage();
  const [projects, setProjects] = useCachedState<ProjectRow[] | null>('finanzas:projects', null);
  const [settings, setSettings] = useCachedState<FinanceSettings | null>('finanzas:settings', null);
  const [costs, setCosts] = useCachedState<ProjectCostRow[]>('finanzas:pcosts', []);
  const [unlinked, setUnlinked] = useCachedState<UnlinkedPayment[]>('finanzas:unlinked', []);
  const [charges, setCharges] = useCachedState<ChargeRow[]>('finanzas:charges', []);
  const [forge, setForge] = useCachedState<{ id: string; name: string }[]>('finanzas:forge', []);
  const [failed, setFailed] = useState(false);
  const [fx, setFx] = useState('');
  const [pct, setPct] = useState('');

  const load = useCallback(async () => {
    // Los cobros del plan salen solos de la forma de pago ganada: se crean (una sola vez) antes de leerlos.
    const first = await getFinanceProjects();
    if (first) await Promise.all(first.map((x) => ensurePlanCharges(x.group_id)));
    const [p, s, c, u, f, ch] = await Promise.all([Promise.resolve(first), getFinanceSettings(), getProjectCosts(), getUnlinkedPayments(), getForgeProjectsToLink(), getCharges()]);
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
      <BankInfoForm lang={lang} />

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
  const { busy, run } = useBusyKey();
  const [proofs, setProofs] = useCachedState<TransferProof[]>(`finanzas:proofs:${p.group_id}`, []);
  const [recConcept, setRecConcept] = useState('');
  const [recAmount, setRecAmount] = useState('');
  useEffect(() => { getProofs(p.group_id).then((r) => r && setProofs(r)); }, [p.group_id, setProofs, charges.length]);
  const proofOf = (chargeId: string) => proofs.find((x) => x.charge_id === chargeId && x.status === 'en_revision');
  const viewProof = async (pf: TransferProof) => {
    const path = pf.path;
    if (path) openFileViewer({ name: pf.file_name, url: () => getProofUrl(path) }); else toast.error(t.error[lang]);
  };
  const confirmCharge = async (chargeId: string) => {
    if (!(await confirmTransfer(chargeId))) return void toast.error(t.error[lang]);
    toast.success(t.confirmed[lang]); onChange();
  };
  const rejectOne = async (proofId: string) => {
    if (!(await rejectProof(proofId))) return void toast.error(t.error[lang]);
    getProofs(p.group_id).then((r) => r && setProofs(r));
  };
  const recordOne = async () => {
    const r = await recordPaidCharge(p.group_id, Number(recAmount), recConcept.trim());
    if (r === 'NO_CLIENT') return void toast.error(t.noClient[lang]);
    if (!r) return void toast.error(t.error[lang]);
    toast.success(t.recorded[lang]); setRecConcept(''); setRecAmount(''); onChange();
  };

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
  const [editing, setEditing] = useState<string | null>(null);
  const moneyMsg = (r: 'ok' | 'paid' | 'proof' | 'error') => (r === 'paid' ? t.alreadyPaid[lang] : r === 'proof' ? t.hasProof[lang] : t.error[lang]);
  const saveCharge = async (c: ChargeRow, v: Record<string, string>) => {
    const amount = Number(v.amount);
    if (!(amount > 0)) { toast.error(t.error[lang]); return false; }
    const r = await updateCharge(c.id, amount, v.concept.trim(), v.due || null);
    if (r !== 'ok') { toast.error(moneyMsg(r)); return false; }
    toast.success(t.chargeSaved[lang]); onChange();
    return true;
  };
  const cancelOne = async (c: ChargeRow) => {
    if (!(await wyrdConfirm({ title: c.concept, message: t.cancelConfirm[lang], confirmLabel: t.cancelCharge[lang], cancelLabel: t.keep[lang], danger: true }))) return;
    const r = await cancelCharge(c.id);
    if (r !== 'ok') return void toast.error(moneyMsg(r));
    toast.success(t.chargeCanceled[lang]); onChange();
  };
  const saveCost = async (id: string, v: Record<string, string>) => {
    const amount = Number(v.amount);
    if (!(amount > 0) || !(await updateProjectCost(id, v.concept.trim(), amount))) { toast.error(t.error[lang]); return false; }
    onChange();
    return true;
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
        {!p.forge_project_id && <div className="flex flex-wrap gap-2">
          <Select aria-label={`${t.wyrd[lang]} ${p.name}`} value={wyrd} onChange={(e) => setWyrd(e.target.value)} className={field}>
            <option value="">{t.pickWyrd[lang]}</option>
            {forge.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </Select>
          <Button size="sm" variant="outline" onClick={() => run('link', link)} loading={busy === 'link'} disabled={!wyrd || busy !== null}>{t.link[lang]}</Button>
        </div>}
      </div>

      <div className="space-y-1">
        {costs.map((c) => editing === 'k' + c.id ? (
          <InlineEdit key={c.id} lang={lang} fields={[{ key: 'concept', label: t.concept[lang], max: 200 }, { key: 'amount', label: t.amount[lang], type: 'number' }]} values={{ concept: c.concept, amount: String(c.amount) }} onSave={(v) => saveCost(c.id, v)} onCancel={() => setEditing(null)} />
        ) : (
          <div key={c.id} className="flex items-center justify-between gap-2 text-sm">
            <span className="text-foreground">{c.concept}</span>
            <span className="flex items-center gap-2"><b>{money(c.amount, lang)}</b><Button size="sm" variant="outline" disabled={busy !== null} onClick={() => setEditing('k' + c.id)}>{t.edit[lang]}</Button><Button size="sm" variant="outline" loading={busy === 'd' + c.id} disabled={busy !== null} onClick={() => run('d' + c.id, () => remove(c.id))}>{t.del[lang]}</Button></span>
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
        {charges.map((c) => editing === 'c' + c.id ? (
          <InlineEdit key={c.id} lang={lang} fields={[{ key: 'concept', label: t.recordConcept[lang], max: 200 }, { key: 'amount', label: t.chargeAmount[lang], type: 'number' }, { key: 'due', label: t.chargeDue[lang], type: 'date', optional: true }]} values={{ concept: c.concept, amount: String(c.amount), due: c.due_date ?? '' }} onSave={(v) => saveCharge(c, v)} onCancel={() => setEditing(null)} />
        ) : (
          <div key={c.id} className="flex items-center justify-between gap-2 text-sm">
            <span className="text-foreground">{c.concept}{c.status === 'pending' && c.due_date ? <span className="text-xs text-muted-foreground"> · {t.due[lang]} {c.due_date}</span> : null}</span>
            <span className="flex flex-wrap items-center justify-end gap-2">
              <b>{money(c.amount, lang)}</b>
              <span className={c.status === 'paid' ? 'text-xs text-emerald-500' : 'text-xs text-amber-500'}>{c.status === 'paid' ? t.paidTag[lang] : proofOf(c.id) ? t.reviewTag[lang] : t.pendingTag[lang]}</span>
              {c.status === 'pending' && proofOf(c.id)?.needs_invoice && (
                <details className="w-full text-xs text-foreground">
                  <summary className="cursor-pointer font-semibold text-amber-500">{t.invoiceTag[lang]}</summary>
                  {(() => { const i = proofOf(c.id)!.invoice; return i ? <p className="select-all">{i.rfc} · {i.razon_social} · CP {i.cp} · {i.regimen} · {i.uso_cfdi} · {i.email}</p> : null; })()}
                </details>
              )}
              {c.status === 'pending' && proofOf(c.id) && (
                <>
                  <Button size="sm" variant="outline" loading={busy === 'v' + c.id} disabled={busy !== null} onClick={() => run('v' + c.id, () => viewProof(proofOf(c.id)!))}>{t.viewProof[lang]}</Button>
                  <Button size="sm" loading={busy === 'c' + c.id} disabled={busy !== null} onClick={() => run('c' + c.id, () => confirmCharge(c.id))}>{t.confirm[lang]}</Button>
                  <Button size="sm" variant="outline" loading={busy === 'r' + c.id} disabled={busy !== null} onClick={() => run('r' + c.id, () => rejectOne(proofOf(c.id)!.id))}>{t.reject[lang]}</Button>
                </>
              )}
              {c.status === 'pending' && !proofOf(c.id) && <><Button size="sm" variant="outline" disabled={busy !== null} onClick={() => setEditing('c' + c.id)}>{t.edit[lang]}</Button><Button size="sm" variant="outline" loading={busy === 'x' + c.id} disabled={busy !== null} onClick={() => run('x' + c.id, () => cancelOne(c))}>{t.cancelCharge[lang]}</Button></>}
              {c.status === 'pending' && !proofOf(c.id) && <Button size="sm" variant="outline" loading={busy === 'c' + c.id} disabled={busy !== null} onClick={() => run('c' + c.id, () => confirmCharge(c.id))}>{t.markTransfer[lang]}</Button>}
            </span>
          </div>
        ))}
        <div className="flex flex-wrap items-end gap-2 pt-1">
          <p className="w-full text-xs text-muted-foreground">{t.recordTitle[lang]}</p>
          <input aria-label={`${t.recordConcept[lang]} ${p.name}`} placeholder={t.recordConcept[lang]} value={recConcept} onChange={(e) => setRecConcept(e.target.value)} maxLength={200} className={`${field} flex-1 min-w-[10rem]`} />
          <input aria-label={`${t.chargeAmount[lang]} ${p.name} (${t.record[lang]})`} placeholder={t.chargeAmount[lang]} type="number" min="0" step="0.01" value={recAmount} onChange={(e) => setRecAmount(e.target.value)} className={`${field} w-40`} />
          <Button size="sm" variant="outline" loading={busy === 'rec'} disabled={busy !== null || !recConcept.trim() || !(Number(recAmount) > 0)} onClick={() => run('rec', recordOne)}>{t.record[lang]}</Button>
        </div>
        <div className="flex flex-wrap items-end gap-2 pt-1">
          <Select aria-label={`${t.chargeKind[lang]} ${p.name}`} value={kind} onChange={(e) => setKind(e.target.value as 'mensualidad' | 'unico')} className={field}>
            <option value="mensualidad">{t.monthlyFee[lang]}</option><option value="unico">{t.single[lang]}</option>
          </Select>
          {kind === 'mensualidad'
            ? <input aria-label={`${t.chargeMonth[lang]} ${p.name}`} type="month" value={chargeMonth} onChange={(e) => setChargeMonth(e.target.value)} className={field} />
            : <input aria-label={`${t.chargeConcept[lang]} ${p.name}`} placeholder={t.chargeConcept[lang]} value={chargeConcept} onChange={(e) => setChargeConcept(e.target.value)} maxLength={200} className={`${field} flex-1 min-w-[10rem]`} />}
          <input aria-label={`${t.chargeAmount[lang]} ${p.name}`} placeholder={t.chargeAmount[lang]} type="number" min="0" step="0.01" value={chargeAmount} onChange={(e) => setChargeAmount(e.target.value)} className={`${field} w-40`} />
          <DatePicker aria-label={`${t.chargeDue[lang]} ${p.name}`} lang={lang} clearable value={chargeDue} onChange={(e) => setChargeDue(e.target.value)} />
          <Button size="sm" onClick={createCharge} disabled={creating || !(Number(chargeAmount) > 0) || (kind === 'unico' && !chargeConcept.trim()) || (kind === 'mensualidad' && !chargeMonth)}>{t.createCharge[lang]}</Button>
        </div>
      </div>
    </article>
  );
};

const UnlinkedRow = ({ u, projects, lang, onChange }: { u: UnlinkedPayment; projects: ProjectRow[]; lang: Lang; onChange: () => void }) => {
  const [group, setGroup] = useState('');
  const { busy, run } = useBusyKey();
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
        <Button size="sm" variant="outline" onClick={() => run('a', assign)} loading={busy === 'a'} disabled={!group}>{t.assign[lang]}</Button>
      </span>
    </div>
  );
};

const EMPTY_BANK: BankInfo = { bank: '', holder: '', account: '', card: '', clabe: '', concept_hint: '' };

/** Datos bancarios que ven los clientes al pagar por transferencia. Los captura admin o finanzas; no viven en el código. */
const BankInfoForm = ({ lang }: { lang: Lang }) => {
  const [saved, setSaved] = useCachedState<BankInfo | null>('finanzas:bank', null);
  const [form, setForm] = useState<BankInfo>(saved ?? EMPTY_BANK);
  const { busy, run } = useBusyKey();
  useEffect(() => { getBankInfo().then((b) => { if (b) { setSaved(b); setForm(b); } }); }, [setSaved]);
  const set = (k: keyof BankInfo) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const fields: [keyof BankInfo, string][] = [['bank', t.bBank[lang]], ['holder', t.bHolder[lang]], ['account', t.bAccount[lang]], ['card', t.bCard[lang]], ['clabe', t.bClabe[lang]], ['concept_hint', t.bHint[lang]]];
  const changed = !saved || fields.some(([k]) => form[k] !== saved[k]);
  const save = async () => {
    if (!(await setBankInfo(form))) return void toast.error(t.error[lang]);
    setSaved(form); toast.success(t.saved[lang]);
  };
  return (
    <details className="rounded-lg border border-border bg-card p-4">
    <summary className="cursor-pointer text-sm font-semibold text-foreground">{t.bankTitle[lang]} <span className="text-xs font-normal text-muted-foreground">· {t.bankEdit[lang]}</span></summary>
    <section className="space-y-2 pt-2">
      <p className="text-xs text-muted-foreground">{t.bankNote[lang]}</p>
      {saved && !saved.clabe && !saved.account && !saved.card && <p className="text-xs font-medium text-amber-500">{t.bankEmpty[lang]}</p>}
      {saved === null ? <Skeleton lines={2} /> : (
        <div className="grid gap-2 sm:grid-cols-2">
          {fields.map(([k, label]) => (
            <label key={k} className="text-xs text-muted-foreground space-y-1 block">{label}
              <input aria-label={label} placeholder={t.bankPh[lang]} value={form[k]} onChange={set(k)} maxLength={k === 'holder' || k === 'concept_hint' ? 200 : 40} className={`${field} w-full block border-neutral-400 dark:border-neutral-500`} />
            </label>
          ))}
        </div>
      )}
      <Button size="sm" loading={busy === 'bank'} disabled={!changed || busy !== null || saved === null} onClick={() => run('bank', save)}>{t.save[lang]}</Button>
    </section>
    </details>
  );
};
