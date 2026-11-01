import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarClock, Flame, ListChecks, Repeat, Snowflake } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import { getSellerRaw } from '@/services/data/supabaseData';
import { buildSellerView, type SellerRaw, type TodayItem } from '@/utils/sellerDashboard';
import NebuLoader from '@/components/brand/NebuLoader';

type Lang = 'en' | 'es';

const MONTHS: Record<Lang, string[]> = {
  es: ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'],
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
};

const t = {
  title: { en: 'My month', es: 'Mi mes' },
  leads: { en: 'Active leads', es: 'Leads activos' },
  open: { en: 'Open deals', es: 'Deals abiertos' },
  closed: { en: 'Closed this month', es: 'Cerrado este mes' },
  paid: { en: 'Collected this month', es: 'Cobrado este mes' },
  goal: { en: 'Monthly goal', es: 'Meta del mes' },
  noGoal: { en: 'No goal set yet', es: 'Sin meta todavía' },
  today: { en: 'For today', es: 'Para hoy' },
  allClear: { en: 'Nothing urgent. Take a lead from the Pool or move a deal forward.', es: 'Nada urgente. Toma un lead del Pool o avanza un deal.' },
  chart: { en: 'Closed, last 6 months', es: 'Cerrado, últimos 6 meses' },
  collect: { en: 'Monthly fees to collect', es: 'Mensualidades por cobrar' },
  noCollect: { en: 'No won deals with a monthly fee yet.', es: 'Aún no hay deals ganados con mensualidad.' },
  loadFail: { en: 'Could not load your numbers.', es: 'No se pudieron cargar tus números.' },
};

const money = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;

const describe = (it: TodayItem, lang: Lang): string => {
  const es = lang === 'es';
  if (it.kind === 'deal_deadline') {
    if (it.days < 0) return es ? `Deadline vencido hace ${-it.days} d` : `Deadline ${-it.days} d overdue`;
    return it.days === 0 ? (es ? 'Deadline hoy' : 'Deadline today') : es ? `Deadline en ${it.days} d` : `Deadline in ${it.days} d`;
  }
  if (it.kind === 'lead_stale') return es ? `Lead sin tocar hace ${it.days} d` : `Lead untouched for ${it.days} d`;
  if (it.days === null) return es ? 'Tarea' : 'Task';
  return it.days < 0 ? (es ? `Tarea vencida hace ${-it.days} d` : `Task ${-it.days} d overdue`) : es ? `Tarea en ${it.days} d` : `Task due in ${it.days} d`;
};

const SellerDashboard = () => {
  const { lang } = useLanguage();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [raw, setRaw] = useState<SellerRaw | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!user) return;
    getSellerRaw(user.id).then(setRaw).catch(() => setFailed(true));
  }, [user]);

  const view = useMemo(() => (raw ? buildSellerView(raw, new Date(), MONTHS[lang]) : null), [raw, lang]);

  if (failed) return <p className="text-sm text-muted-foreground py-10 text-center">{t.loadFail[lang]}</p>;
  if (!view) return <div className="flex items-center justify-center py-20"><NebuLoader size={64} /></div>;

  const go = (it: TodayItem) => navigate(it.kind === 'deal_deadline' ? `/deals?open=${it.id}` : it.kind === 'lead_stale' ? '/leads' : '/tasks');
  const iconOf = (it: TodayItem) => (it.kind === 'deal_deadline' ? <CalendarClock size={15} /> : it.kind === 'lead_stale' ? <Snowflake size={15} /> : <ListChecks size={15} />);
  const max = Math.max(1, ...view.months.map((m) => m.total));

  const card = (label: string, value: string, onClick?: () => void) => (
    <button key={label} onClick={onClick} disabled={!onClick} className="rounded-lg border border-border bg-card p-4 text-left disabled:cursor-default enabled:hover:border-primary/50 transition-colors">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-xl font-bold text-foreground mt-1">{value}</p>
    </button>
  );

  return (
    <div className="space-y-6 max-w-5xl">
      <h1 className="text-2xl font-bold text-foreground">{t.title[lang]}</h1>

      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        {card(t.leads[lang], String(view.activeLeads), () => navigate('/leads'))}
        {card(t.open[lang], `${view.openDeals} · ${money(view.openValue)}`, () => navigate('/deals'))}
        {card(t.closed[lang], money(view.closedThisMonth))}
        {card(t.paid[lang], money(view.paidThisMonth))}
      </div>

      <div className="rounded-lg border border-border bg-card p-4 space-y-2">
        <div className="flex items-center justify-between text-sm">
          <span className="font-medium text-foreground">{t.goal[lang]}</span>
          <span className="text-muted-foreground">{view.target ? `${money(view.closedThisMonth)} / ${money(view.target)}` : t.noGoal[lang]}</span>
        </div>
        <div className="h-2 rounded bg-muted overflow-hidden" role="progressbar" aria-valuenow={Math.round((view.progress ?? 0) * 100)} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full bg-primary transition-all" style={{ width: `${Math.round((view.progress ?? 0) * 100)}%` }} />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-lg border border-border bg-card p-4 space-y-2">
          <h2 className="text-sm font-semibold text-foreground flex items-center gap-2"><Flame size={15} className="text-primary" />{t.today[lang]}</h2>
          {view.today.length === 0 && <p className="text-sm text-muted-foreground py-2">{t.allClear[lang]}</p>}
          {view.today.map((it) => (
            <button key={`${it.kind}-${it.id}`} onClick={() => go(it)} className="w-full flex items-center gap-3 rounded-md px-2 py-2 text-left hover:bg-accent transition-colors">
              <span className={it.kind !== 'lead_stale' && it.days !== null && it.days < 0 ? 'text-red-500' : 'text-muted-foreground'}>{iconOf(it)}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm text-foreground truncate">{it.title}</span>
                <span className="block text-xs text-muted-foreground">{describe(it, lang)}</span>
              </span>
            </button>
          ))}
        </section>

        <section className="rounded-lg border border-border bg-card p-4 space-y-3">
          <h2 className="text-sm font-semibold text-foreground">{t.chart[lang]}</h2>
          <div className="flex items-end gap-2 h-32">
            {view.months.map((m) => (
              <div key={m.key} className="flex-1 flex flex-col items-center justify-end gap-1 h-full" title={money(m.total)}>
                <div className="w-full rounded-sm bg-primary/80" style={{ height: `${Math.max(m.total ? 4 : 0, (m.total / max) * 100)}%` }} />
                <span className="text-[10px] text-muted-foreground">{m.label}</span>
              </div>
            ))}
          </div>
        </section>
      </div>

      <section className="rounded-lg border border-border bg-card p-4 space-y-2">
        <h2 className="text-sm font-semibold text-foreground flex items-center gap-2"><Repeat size={15} />{t.collect[lang]}</h2>
        {view.monthlyToCollect.length === 0 && <p className="text-sm text-muted-foreground py-2">{t.noCollect[lang]}</p>}
        {view.monthlyToCollect.map((m) => (
          <button key={m.id} onClick={() => navigate(`/deals?open=${m.id}`)} className="w-full flex items-center justify-between rounded-md px-2 py-2 text-sm hover:bg-accent transition-colors">
            <span className="text-foreground truncate">{m.title}</span>
            <span className="text-muted-foreground shrink-0">{money(m.monthly)}/{lang === 'es' ? 'mes' : 'mo'}</span>
          </button>
        ))}
      </section>
    </div>
  );
};

export default SellerDashboard;
