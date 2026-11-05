import { useCallback, useEffect, useState } from 'react';
import { InlineEdit } from '@/components/crm/InlineEdit';
import { Checkbox } from '@/components/ui/Checkbox';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/Select';
import PageLoading from '@/components/brand/PageLoading';
import { useLanguage } from '@/contexts/LanguageContext';
import { useBusyKey } from '@/hooks/useBusyKey';
import { useCachedState } from '@/utils/dataCache';
import { AdminService } from '@/services/AdminService';
import { addTeamPayout, deleteTeamPayout, getTeamPayouts, requestTeamPayout, setTeamPayoutStatus, updateTeamPayout, type TeamPayout, type TeamPayoutStatus } from '@/services/data/supabaseData';

type Lang = 'en' | 'es';

// $2,000 por proyecto, por adelantado: es la cifra que se propone al capturar; se puede cambiar.
const DEFAULT_AMOUNT = '2000';

const t = {
  title: { en: 'Team payments', es: 'Pagos al equipo' },
  subtitleOwn: { en: 'What Nebu has paid you and what it owes you.', es: 'Lo que Nebu te ha pagado y lo que te debe.' },
  subtitleAdmin: { en: 'What each developer ($2,000 per project, upfront) and salesperson (commission) has been paid and what is owed.', es: 'Lo que se le ha pagado a cada dev ($2,000 por proyecto, por adelantado) y vendedor (comisión) y lo que se les debe.' },
  paid: { en: 'Paid', es: 'Pagado' },
  owed: { en: 'Owed', es: 'Por pagar' },
  requested: { en: 'Requested', es: 'Solicitado' },
  empty: { en: 'Nothing here yet.', es: 'Aún no hay nada.' },
  concept: { en: 'Project or concept', es: 'Proyecto o concepto' },
  amount: { en: 'Amount (MXN)', es: 'Monto (MXN)' },
  dev: { en: 'Person', es: 'Persona' },
  pickDev: { en: 'Pick a person', es: 'Elige a quién' },
  ask: { en: 'Request payment', es: 'Pedir pago' },
  asking: { en: 'Sending…', es: 'Enviando…' },
  askHelp: { en: 'Say a project is owed to you. An admin reviews it before it counts.', es: 'Avisa que se te debe un proyecto. Un admin lo revisa antes de que cuente.' },
  askDone: { en: 'Request sent. An admin will review it.', es: 'Solicitud enviada. Un admin la revisará.' },
  add: { en: 'Add payment', es: 'Agregar pago' },
  adding: { en: 'Saving…', es: 'Guardando…' },
  alreadyPaid: { en: 'Already paid', es: 'Ya pagado' },
  approve: { en: 'Approve', es: 'Aprobar' },
  markPaid: { en: 'Mark paid', es: 'Marcar pagado' },
  del: { en: 'Delete', es: 'Borrar' },
  edit: { en: 'Edit', es: 'Editar' },
  paidLocked: { en: 'That payment is already paid, so it cannot be changed.', es: 'Ese pago ya está pagado, así que no se puede cambiar.' },
  saved: { en: 'Saved.', es: 'Guardado.' },
  error: { en: 'Something went wrong. Your data is still here.', es: 'Algo salió mal. Tus datos siguen aquí.' },
  loadFail: { en: 'Could not load the payments.', es: 'No se pudieron cargar los pagos.' },
};

const money = (n: number, lang: Lang) => new Intl.NumberFormat(lang === 'es' ? 'es-MX' : 'en-US', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 }).format(n);
const field = 'rounded-md border border-border bg-background px-3 py-1.5 text-sm';
const STATUS_LABEL: Record<TeamPayoutStatus, 'paid' | 'owed' | 'requested'> = { pagado: 'paid', por_pagar: 'owed', solicitado: 'requested' };

/** `manage` (admin o finanzas): ve y registra todo. Sin `manage`: ve sólo lo suyo; `canRequest` (el dev) además puede pedir un pago. */
const TeamPayouts = ({ manage, canRequest = false }: { manage: boolean; canRequest?: boolean }) => {
  const { lang } = useLanguage();
  const [rows, setRows] = useCachedState<TeamPayout[] | null>('teampayouts:list', null);
  const [failed, setFailed] = useState(false);
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [devId, setDevId] = useState('');
  const [concept, setConcept] = useState('');
  const [amount, setAmount] = useState(DEFAULT_AMOUNT);
  const [asPaid, setAsPaid] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => { getTeamPayouts().then((r) => (r === null ? setFailed(true) : setRows(r))); }, [setRows]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!manage) return;
    AdminService.getTeam().then((team) => setPeople(team.filter((p) => p.role === 'dev' || p.role === 'vendedor').map((p) => ({ id: p.id, name: `${p.full_name || p.email || '—'} (${p.role === 'dev' ? 'dev' : lang === 'es' ? 'vendedor' : 'sales'})` })))).catch(() => undefined);
  }, [manage, lang]);

  const value = Number(amount);
  const valid = concept.trim().length > 0 && value > 0 && (!manage || !!devId);

  const submit = async () => {
    if (!valid || busy) return;
    setBusy(true);
    const ok = manage ? await addTeamPayout(devId, value, concept.trim(), asPaid) : await requestTeamPayout(value, concept.trim());
    setBusy(false);
    if (!ok) return void toast.error(t.error[lang]);
    toast.success(manage ? t.saved[lang] : t.askDone[lang]);
    setConcept(''); setAmount(DEFAULT_AMOUNT);
    load();
  };

  const [editing, setEditing] = useState<string | null>(null);
  const saveEdit = async (r: TeamPayout, v: Record<string, string>) => {
    const amount = Number(v.amount);
    if (!(amount > 0)) { toast.error(t.error[lang]); return false; }
    const res = await updateTeamPayout(r.id, amount, v.concept.trim());
    if (res !== 'ok') { toast.error(res === 'paid' ? t.paidLocked[lang] : t.error[lang]); return false; }
    toast.success(t.saved[lang]); load();
    return true;
  };

  const { busy: working, run } = useBusyKey();
  const act = (key: string, fn: () => Promise<boolean>) => run(key, async () => {
    if (!(await fn())) return void toast.error(t.error[lang]);
    load();
  });
  const bp = (key: string) => ({ loading: working === key, disabled: working !== null });

  if (failed) return <p className="text-sm text-muted-foreground py-10 text-center">{t.loadFail[lang]}</p>;
  if (!rows) return <PageLoading />;

  const sum = (s: TeamPayoutStatus) => rows.filter((r) => r.status === s).reduce((a, r) => a + r.amount, 0);

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold text-foreground">{t.title[lang]}</h1>
        <p className="text-sm text-muted-foreground mt-1">{(manage ? t.subtitleAdmin : t.subtitleOwn)[lang]}</p>
      </div>

      <div className="grid gap-3 grid-cols-2 md:grid-cols-3">
        {(manage || canRequest ? ['pagado', 'por_pagar', 'solicitado'] as const : ['pagado', 'por_pagar'] as const).map((s) => (
          <div key={s} className="rounded-lg border border-border bg-card p-4">
            <p className="text-xs text-muted-foreground">{t[STATUS_LABEL[s]][lang]}</p>
            <p className="text-xl font-bold text-foreground">{money(sum(s), lang)}</p>
          </div>
        ))}
      </div>

      <section className="space-y-2">
        {canRequest && <p className="text-xs text-muted-foreground">{t.askHelp[lang]}</p>}
        {(manage || canRequest) && <div className="flex flex-wrap gap-2 items-center">
          {manage && (
            <Select aria-label={t.dev[lang]} value={devId} onChange={(e) => setDevId(e.target.value)} className={field}>
              <option value="">{t.pickDev[lang]}</option>
              {people.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Select>
          )}
          <input aria-label={t.concept[lang]} placeholder={t.concept[lang]} value={concept} onChange={(e) => setConcept(e.target.value)} maxLength={200} className={`${field} flex-1 min-w-[10rem]`} />
          <input aria-label={t.amount[lang]} placeholder={t.amount[lang]} type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${field} w-32`} />
          {manage && (
            <Checkbox checked={asPaid} onChange={(e) => setAsPaid(e.target.checked)} className="text-foreground">{t.alreadyPaid[lang]}</Checkbox>
          )}
          <Button size="sm" onClick={submit} disabled={!valid || busy}>
            {busy ? (manage ? t.adding : t.asking)[lang] : (manage ? t.add : t.ask)[lang]}
          </Button>
        </div>}
      </section>

      <section className="space-y-2">
        {rows.length === 0 && <p className="text-xs text-muted-foreground">{t.empty[lang]}</p>}
        {rows.map((r) => editing === r.id ? (
          <InlineEdit key={r.id} lang={lang} fields={[{ key: 'concept', label: t.concept[lang], max: 200 }, { key: 'amount', label: t.amount[lang], type: 'number' }]} values={{ concept: r.concept, amount: String(r.amount) }} onSave={(v) => saveEdit(r, v)} onCancel={() => setEditing(null)} />
        ) : (
          <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2">
            <div className="min-w-0">
              <p className="text-sm font-medium text-foreground truncate">{r.concept}</p>
              <p className="text-xs text-muted-foreground">
                {manage ? `${r.person_name} · ` : ''}{t[STATUS_LABEL[r.status]][lang]} · {new Date(r.paid_at ?? r.created_at).toLocaleDateString(lang === 'es' ? 'es-MX' : 'en-US')}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-foreground">{money(r.amount, lang)}</span>
              {manage && r.status === 'solicitado' && <Button size="sm" variant="outline" {...bp('ap' + r.id)} onClick={() => act('ap' + r.id, () => setTeamPayoutStatus(r.id, 'por_pagar'))}>{t.approve[lang]}</Button>}
              {manage && r.status !== 'pagado' && <Button size="sm" variant="outline" {...bp('pd' + r.id)} onClick={() => act('pd' + r.id, () => setTeamPayoutStatus(r.id, 'pagado'))}>{t.markPaid[lang]}</Button>}
              {manage && r.status !== 'pagado' && <Button size="sm" variant="outline" disabled={working !== null} onClick={() => setEditing(r.id)}>{t.edit[lang]}</Button>}
              {manage && r.status !== 'pagado' && <Button size="sm" variant="outline" {...bp('dl' + r.id)} onClick={() => act('dl' + r.id, () => deleteTeamPayout(r.id))}>{t.del[lang]}</Button>}
            </div>
          </div>
        ))}
      </section>
    </div>
  );
};

export default TeamPayouts;
