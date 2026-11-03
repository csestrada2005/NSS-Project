import { useCachedState } from '@/utils/dataCache';
import { useBusyKey } from '@/hooks/useBusyKey';
import { Select } from '@/components/ui/Select';
import PageLoading from '@/components/brand/PageLoading';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/contexts/LanguageContext';
import { getCreditsOverview, grantProjectCredits, type CreditsOverview, type CreditRow, type CreditRequest } from '@/services/data/supabaseData';
import { parseCreditsInput, showCredits } from '@/utils/projectCredits';

type Lang = 'en' | 'es';

const t = {
  title: { en: 'Credits', es: 'Créditos' },
  subtitle: { en: 'Each developer only spends the credits you give them for each project. Amounts are in credits, as they see them.', es: 'Cada desarrollador solo gasta los créditos que le des en cada proyecto. Los montos son en créditos, como los ven ellos.' },
  requests: { en: 'Requests', es: 'Peticiones' },
  noRequests: { en: 'No pending requests.', es: 'Sin peticiones pendientes.' },
  asks: { en: 'asks for credits on', es: 'pide créditos en' },
  give: { en: 'Give', es: 'Otorgar' },
  amount: { en: 'Credits', es: 'Créditos' },
  newGrant: { en: 'Give credits', es: 'Dar créditos' },
  project: { en: 'Project', es: 'Proyecto' },
  developer: { en: 'Developer', es: 'Desarrollador' },
  pickProject: { en: 'Choose a project…', es: 'Elige un proyecto…' },
  pickDev: { en: 'Choose a developer…', es: 'Elige un desarrollador…' },
  table: { en: 'Balances', es: 'Saldos' },
  granted: { en: 'Given', es: 'Otorgado' },
  used: { en: 'Used', es: 'Usado' },
  left: { en: 'Left', es: 'Disponible' },
  add: { en: 'Add', es: 'Agregar' },
  remove: { en: 'Remove', es: 'Quitar' },
  empty: { en: 'No credits given yet.', es: 'Aún no has dado créditos.' },
  done: { en: 'Done.', es: 'Listo.' },
  badAmount: { en: 'Write a positive amount (up to 2 decimals).', es: 'Escribe un monto positivo (hasta 2 decimales).' },
  loadFail: { en: 'Could not load the credits.', es: 'No se pudieron cargar los créditos.' },
  error: { en: 'Something went wrong. Nothing was changed.', es: 'Algo salió mal. No se cambió nada.' },
};

const field = 'rounded-md border border-border bg-background px-3 py-1.5 text-sm';

const CreditsPage = () => {
  const { lang } = useLanguage();
  const [data, setData] = useCachedState<CreditsOverview | null>('credits:data', null);
  const [failed, setFailed] = useState(false);
  const [project, setProject] = useState('');
  const [dev, setDev] = useState('');
  const [amount, setAmount] = useState('');

  const load = useCallback(() => { getCreditsOverview().then((o) => (o === null ? setFailed(true) : setData(o))); }, []);
  useEffect(() => { load(); }, [load]);

  // Una sola ruta para otorgar/quitar: valida el monto, llama a la base y recarga.
  const apply = async (projectId: string, devId: string, text: string, sign: 1 | -1): Promise<boolean> => {
    const units = parseCreditsInput(text);
    if (units === null) { toast.error(t.badAmount[lang]); return false; }
    if (!(await grantProjectCredits(projectId, devId, sign * units))) { toast.error(t.error[lang]); return false; }
    toast.success(t.done[lang]);
    load();
    return true;
  };

  if (failed) return <p className="text-sm text-muted-foreground py-10 text-center">{t.loadFail[lang]}</p>;
  if (!data) return <PageLoading />;

  const giveNew = async () => {
    if (!project || !dev) return;
    if (await apply(project, dev, amount, 1)) { setProject(''); setDev(''); setAmount(''); }
  };

  return (
    <div className="space-y-8 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold text-foreground">{t.title[lang]}</h1>
        <p className="text-sm text-muted-foreground mt-1">{t.subtitle[lang]}</p>
      </div>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-foreground">{t.requests[lang]}</h2>
        {data.requests.length === 0 && <p className="text-xs text-muted-foreground">{t.noRequests[lang]}</p>}
        {data.requests.map((r) => <RequestRow key={r.id} r={r} lang={lang} onGive={(text) => apply(r.project_id, r.developer_id, text, 1)} />)}
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-foreground">{t.newGrant[lang]}</h2>
        <div className="flex flex-wrap gap-2">
          <Select aria-label={t.project[lang]} value={project} onChange={(e) => setProject(e.target.value)} className={field}>
            <option value="">{t.pickProject[lang]}</option>
            {data.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
          <Select aria-label={t.developer[lang]} value={dev} onChange={(e) => setDev(e.target.value)} className={field}>
            <option value="">{t.pickDev[lang]}</option>
            {data.developers.map((d) => <option key={d.id} value={d.id}>{d.name ?? d.id.slice(0, 8)}</option>)}
          </Select>
          <input aria-label={t.amount[lang]} placeholder={t.amount[lang]} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${field} w-28`} />
          <Button size="sm" onClick={giveNew} disabled={!project || !dev || !amount.trim()}>{t.give[lang]}</Button>
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-foreground">{t.table[lang]}</h2>
        {data.rows.length === 0 && <p className="text-xs text-muted-foreground">{t.empty[lang]}</p>}
        {data.rows.map((r) => <BalanceRow key={`${r.project_id}:${r.developer_id}`} r={r} lang={lang} onApply={(text, sign) => apply(r.project_id, r.developer_id, text, sign)} />)}
      </section>
    </div>
  );
};

const RequestRow = ({ r, lang, onGive }: { r: CreditRequest; lang: Lang; onGive: (text: string) => Promise<boolean> }) => {
  const [text, setText] = useState('');
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-card px-3 py-2">
      <div className="min-w-0">
        <p className="text-sm text-foreground"><b>{r.developer_name ?? '—'}</b> {t.asks[lang]} <b>{r.project_name}</b></p>
        {r.note && <p className="text-xs text-muted-foreground whitespace-pre-wrap">{r.note}</p>}
      </div>
      <span className="flex gap-2">
        <input aria-label={`${t.amount[lang]} ${r.project_name} ${r.developer_name ?? ''}`.trim()} placeholder={t.amount[lang]} inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} className={`${field} w-24`} />
        <Button size="sm" onClick={async () => { if (await onGive(text)) setText(''); }} disabled={!text.trim()}>{t.give[lang]}</Button>
      </span>
    </div>
  );
};

const BalanceRow = ({ r, lang, onApply }: { r: CreditRow; lang: Lang; onApply: (text: string, sign: 1 | -1) => Promise<boolean> }) => {
  const [text, setText] = useState('');
  const { busy, run: runBusy } = useBusyKey();
  const run = (sign: 1 | -1) => runBusy(sign > 0 ? '+' : '-', async () => { if (await onApply(text, sign)) setText(''); });
  const low = r.balance === 0;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2">
      <div className="min-w-0">
        <p className="text-sm font-medium text-foreground">{r.project_name}</p>
        <p className="text-xs text-muted-foreground">{r.developer_name ?? '—'} · {t.granted[lang]} {showCredits(r.granted)} · {t.used[lang]} {showCredits(r.used)} · <b className={low ? 'text-red-500' : 'text-foreground'}>{t.left[lang]} {showCredits(r.balance)}</b></p>
      </div>
      <span className="flex gap-2">
        <input aria-label={`${t.amount[lang]} ${r.project_name} ${r.developer_name ?? ''}`.trim()} placeholder={t.amount[lang]} inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} className={`${field} w-24`} />
        <Button size="sm" variant="outline" onClick={() => run(1)} loading={busy === '+'} disabled={!text.trim() || busy !== null}>{t.add[lang]}</Button>
        <Button size="sm" variant="outline" onClick={() => run(-1)} loading={busy === '-'} disabled={!text.trim() || r.balance === 0 || busy !== null}>{t.remove[lang]}</Button>
      </span>
    </div>
  );
};

export default CreditsPage;
