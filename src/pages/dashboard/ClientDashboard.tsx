import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { CreditCard, FolderOpen } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/Skeleton';
import { useLanguage } from '@/contexts/LanguageContext';
import { useCachedState } from '@/utils/dataCache';
import { PLAN_NAME, STATE_LABEL, stateClass } from '@/components/crm/PlanPanel';
import {
  getMyGroups, getPlan, getCharges, getProjectUpdates, ensurePlanCharges,
  type CrmGroup, type PlanView, type ChargeRow, type ProjectUpdate,
} from '@/services/data/supabaseData';

type Lang = 'en' | 'es';

const t = {
  title: { en: 'Summary', es: 'Resumen' },
  subtitle: { en: 'Where your project stands and what is left to pay.', es: 'Cómo va tu proyecto y qué te falta por pagar.' },
  empty: { en: 'You have no projects yet. An admin adds you when a deal is won.', es: 'Aún no tienes proyectos. El admin te agrega cuando se gana un deal.' },
  loadFail: { en: 'Could not load your summary.', es: 'No se pudo cargar tu resumen.' },
  payTitle: { en: 'Payments', es: 'Pagos' },
  toPay: { en: 'To pay', es: 'Por pagar' },
  upToDate: { en: 'You are up to date. Nothing to pay.', es: 'Estás al corriente. No tienes nada por pagar.' },
  paid: { en: 'Paid so far', es: 'Pagado hasta ahora' },
  due: { en: 'due', es: 'vence' },
  seePayments: { en: 'See payments / pay', es: 'Ver pagos / pagar' },
  month: { en: 'Month', es: 'Mes' },
  lastUpdate: { en: 'Latest update', es: 'Último avance' },
  noUpdates: { en: 'No updates yet.', es: 'Aún no hay avances.' },
  open: { en: 'Open my project', es: 'Abrir mi proyecto' },
  started: { en: 'Started on', es: 'Arrancó el' },
};

const ORDER = ['web', 'sistema', 'anuncios', 'mejoras', 'capacitacion'] as const;
const money = (n: number, lang: Lang) => new Intl.NumberFormat(lang === 'es' ? 'es-MX' : 'en-US', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 }).format(n);
const day = (iso: string, lang: Lang) => new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString(lang === 'es' ? 'es-MX' : 'en-US', { day: 'numeric', month: 'short', year: 'numeric' });

/**
 * Resumen del cliente. Sale de los MISMOS datos que «Mi proyecto» y «Pagos» (grupos del CRM, plan y cobros), no de la tabla vieja de
 * proyectos: antes decía «sin proyectos» aunque «Mi proyecto» sí lo mostraba. Solo muestra lo que el cliente compró (la base ya lo filtra).
 */
const ClientDashboard = () => {
  const { lang } = useLanguage();
  const [groups, setGroups] = useCachedState<CrmGroup[] | null>('portal:projects', null);
  const [charges, setCharges] = useCachedState<ChargeRow[] | null>('clientdash:charges', null);
  const [failed, setFailed] = useCachedState<boolean>('clientdash:failed', false);

  useEffect(() => {
    getMyGroups().then(async (rows) => {
      if (rows === null) { setFailed(true); getCharges().then((c) => c && setCharges(c)); return; }
      const mine = rows.filter((g) => g.kind === 'project');
      setFailed(false); setGroups(mine);
      // Los cobros del plan salen solos de la forma de pago ganada (una sola vez); luego se leen.
      await Promise.all(mine.map((g) => ensurePlanCharges(g.id)));
      getCharges().then((c) => c && setCharges(c));
    });
  }, [setGroups, setCharges, setFailed]);

  if (failed && !groups) return <p className="text-sm text-muted-foreground py-10 text-center">{t.loadFail[lang]}</p>;
  if (!groups) return <div className="space-y-6 max-w-4xl"><h1 className="text-2xl font-bold text-foreground">{t.title[lang]}</h1><Skeleton lines={4} /></div>;

  if (groups.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-20 gap-3 text-center">
        <div className="w-14 h-14 rounded-2xl flex items-center justify-center bg-muted"><FolderOpen size={24} className="text-muted-foreground" /></div>
        <p className="text-sm text-muted-foreground max-w-xs">{t.empty[lang]}</p>
      </div>
    );
  }

  return (
    <div className="space-y-8 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold text-foreground">{t.title[lang]}</h1>
        <p className="text-sm text-muted-foreground mt-1">{t.subtitle[lang]}</p>
      </div>
      <PaymentsCard charges={charges} lang={lang} />
      {groups.map((g) => <ProjectCard key={g.id} group={g} lang={lang} />)}
    </div>
  );
};

const PaymentsCard = ({ charges, lang }: { charges: ChargeRow[] | null; lang: Lang }) => {
  const navigate = useNavigate();
  const pending = (charges ?? []).filter((c) => c.status === 'pending');
  const owed = pending.reduce((a, c) => a + c.amount, 0);
  const paid = (charges ?? []).filter((c) => c.status === 'paid').reduce((a, c) => a + c.amount, 0);
  return (
    <section className="rounded-lg border border-border bg-card p-4 space-y-3">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground"><CreditCard size={15} className="text-muted-foreground" />{t.payTitle[lang]}</h2>
      {charges === null ? <Skeleton lines={2} /> : (
        <>
          <div className="grid gap-3 grid-cols-2">
            <div><p className="text-xs text-muted-foreground">{t.toPay[lang]}</p><p className={`text-xl font-bold ${owed > 0 ? 'text-foreground' : 'text-emerald-500'}`}>{money(owed, lang)}</p></div>
            <div><p className="text-xs text-muted-foreground">{t.paid[lang]}</p><p className="text-xl font-bold text-foreground">{money(paid, lang)}</p></div>
          </div>
          {pending.length === 0 ? <p className="text-xs text-muted-foreground">{t.upToDate[lang]}</p> : (
            <ul className="divide-y divide-border">
              {pending.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                  <span className="min-w-0 truncate text-foreground">{c.concept}{c.due_date ? <span className="text-xs text-muted-foreground"> · {t.due[lang]} {day(c.due_date, lang)}</span> : null}</span>
                  <b className="shrink-0 text-foreground">{money(c.amount, lang)}</b>
                </li>
              ))}
            </ul>
          )}
          <Button size="sm" variant={pending.length > 0 ? 'default' : 'outline'} onClick={() => navigate('/finance')}>{t.seePayments[lang]}</Button>
        </>
      )}
    </section>
  );
};

const ProjectCard = ({ group, lang }: { group: CrmGroup; lang: Lang }) => {
  const navigate = useNavigate();
  // Mismas claves que usan PlanPanel y «Mi proyecto»: lo que se vio en una pantalla aparece al instante en la otra.
  const [plan, setPlan] = useCachedState<PlanView | null | undefined>(`crm:plan:${group.id}`, undefined);
  const [updates, setUpdates] = useCachedState<ProjectUpdate[] | null>(`portal:upd:${group.id}`, null);

  useEffect(() => {
    getPlan(group.id).then(setPlan);
    getProjectUpdates(group.id).then((u) => u && setUpdates(u));
  }, [group.id, setPlan, setUpdates]);

  const items = plan ? ORDER.map((k) => plan.items.find((i) => i.component === k)).filter((i): i is NonNullable<typeof i> => !!i && i.included) : [];
  const last = updates?.[0];

  return (
    <section className="rounded-lg border border-border bg-card p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-foreground">{group.name}</h2>
        {plan && <span className="text-xs text-muted-foreground">{t.month[lang]} {plan.month} · {t.started[lang]} {day(plan.start_date, lang)}</span>}
      </div>

      {plan === undefined ? <Skeleton lines={2} /> : items.length > 0 && (
        <ul className="grid gap-2 sm:grid-cols-2">
          {items.map((i) => (
            <li key={i.component} className="flex items-center justify-between gap-2 rounded-md border border-border bg-background px-3 py-2">
              <span className="text-sm text-foreground">{PLAN_NAME[i.component][lang]}</span>
              <span className={`rounded-full px-2 py-0.5 text-xs ${stateClass(i.state)}`}>{STATE_LABEL[i.state]?.[lang] ?? i.state}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="space-y-1">
        <h3 className="text-xs font-semibold text-muted-foreground">{t.lastUpdate[lang]}</h3>
        {updates === null ? <Skeleton lines={1} /> : last ? (
          <>
            <p className="text-sm text-foreground whitespace-pre-wrap">{last.body}</p>
            <p className="text-xs text-muted-foreground">{day(last.created_at, lang)}</p>
          </>
        ) : <p className="text-xs text-muted-foreground">{t.noUpdates[lang]}</p>}
      </div>

      <Button size="sm" onClick={() => navigate('/portal')}>{t.open[lang]}</Button>
    </section>
  );
};

export default ClientDashboard;
