import { useCachedState } from '@/utils/dataCache';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowUpRight,
  Bell,
  Building2,
  Code2,
  CreditCard,
  FolderOpen,
  Hammer,
  ListChecks,
  Megaphone,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Users,
  Wallet,
  Zap,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { useNotifications } from '@/hooks/useNotifications';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/Skeleton';
import { cardsFor, type ResumenCardDef, type Stat, type LoadCtx } from './cards';

const T = {
  title: { es: 'Resumen', en: 'Summary' },
  subtitle: { es: 'Un vistazo a todo. Cada tarjeta lleva a su pantalla completa.', en: 'A glance at everything. Each card opens its full screen.' },
  seeAll: { es: 'Ver todo', en: 'See all' },
  failed: { es: 'No se pudo cargar esta tarjeta.', en: 'Could not load this card.' },
  empty: { es: 'No hay nada que mostrar para tu rol.', en: 'Nothing to show for your role.' },
};

const CARD_ICON: Record<string, React.ElementType> = {
  mimes: TrendingUp,
  leads: Users,
  pipeline: TrendingUp,
  projects: FolderOpen,
  payments: CreditCard,
  finanzas: Wallet,
  credits: Zap,
  roles: ShieldCheck,
  analyst: Sparkles,
  forge: Hammer,
  myprojects: Code2,
  content: Megaphone,
  tasks: ListChecks,
  office: Building2,
  notifications: Bell,
};

function ResumenCard({ def, ctx, lang }: { def: ResumenCardDef; ctx: LoadCtx; lang: 'es' | 'en' }) {
  const navigate = useNavigate();
  const [stats, setStats] = useCachedState<Stat[] | null>(`resumen:${def.id}`, null);
  const [failed, setFailed] = useState(false);
  const Icon = CARD_ICON[def.id] ?? FolderOpen;

  // Cada tarjeta carga por su cuenta: si una falla, las demás siguen.
  useEffect(() => {
    let alive = true;
    def.load(ctx).then((s) => alive && setStats(s)).catch(() => alive && setFailed(true));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [def.id, ctx.userId, ctx.unread]);

  return (
    <section
      className="bg-card border border-border rounded-xl p-5 flex flex-col gap-4 transition-colors hover:border-border/80"
      aria-label={def.title[lang]}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Icon size={16} aria-hidden="true" />
          </span>
          <h2 className="text-sm font-semibold text-foreground truncate">{def.title[lang]}</h2>
        </div>
      </div>

      <div className="flex-1 min-h-[3.75rem] flex items-center">
        {failed && stats === null ? (
          <p className="text-xs text-muted-foreground">{T.failed[lang]}</p>
        ) : stats === null ? (
          <div className="w-full"><Skeleton lines={2} /></div>
        ) : (
          <dl
            className="grid gap-3 w-full"
            style={{ gridTemplateColumns: `repeat(${Math.min(stats.length, 3)}, minmax(0, 1fr))` }}
          >
            {stats.map((s) => (
              <div key={s.label.es} className="min-w-0">
                <dd className="text-2xl sm:text-[26px] font-bold tracking-tight text-foreground tabular-nums truncate">
                  {s.value}
                </dd>
                <dt className="text-xs text-muted-foreground mt-0.5 leading-snug">{s.label[lang]}</dt>
              </div>
            ))}
          </dl>
        )}
      </div>

      <div className="pt-1 border-t border-border/60 flex justify-end">
        <Button size="sm" variant="outline" onClick={() => navigate(def.route)} className="gap-1.5">
          {T.seeAll[lang]}
          <ArrowUpRight size={14} aria-hidden="true" />
        </Button>
      </div>
    </section>
  );
}

/** «Resumen»: una tarjeta por área con sus cifras clave y un botón a la pantalla completa. Lo que ve cada quien lo marca su rol. */
const ResumenPage = () => {
  const { lang } = useLanguage();
  const { user, profile } = useAuth();
  const { unreadCount } = useNotifications();
  const cards = cardsFor(profile?.role);
  const ctx: LoadCtx = { userId: user?.id ?? '', unread: unreadCount, now: new Date() };

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <header>
        <h1 className="text-2xl sm:text-3xl text-foreground">{T.title[lang]}</h1>
        <p className="text-sm text-muted-foreground mt-1">{T.subtitle[lang]}</p>
      </header>
      {cards.length === 0 ? (
        <p className="text-sm text-muted-foreground">{T.empty[lang]}</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {cards.map((c) => <ResumenCard key={c.id} def={c} ctx={ctx} lang={lang} />)}
        </div>
      )}
    </div>
  );
};

export default ResumenPage;
