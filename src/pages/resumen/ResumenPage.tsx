import { useCachedState } from '@/utils/dataCache';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { useNotifications } from '@/hooks/useNotifications';
import { Skeleton } from '@/components/ui/Skeleton';
import { cardsFor, type ResumenCardDef, type Stat, type LoadCtx } from './cards';

const T = {
  title: { es: 'Resumen', en: 'Summary' },
  subtitle: { es: 'Un vistazo a todo. Cada tarjeta lleva a su pantalla completa.', en: 'A glance at everything. Each card opens its full screen.' },
  seeAll: { es: 'Ver todo', en: 'See all' },
  failed: { es: 'No se pudo cargar esta tarjeta.', en: 'Could not load this card.' },
  empty: { es: 'No hay nada que mostrar para tu rol.', en: 'Nothing to show for your role.' },
};

function ResumenCard({ def, ctx, lang }: { def: ResumenCardDef; ctx: LoadCtx; lang: 'es' | 'en' }) {
  const navigate = useNavigate();
  const [stats, setStats] = useCachedState<Stat[] | null>(`resumen:${def.id}`, null);
  const [failed, setFailed] = useState(false);

  // Cada tarjeta carga por su cuenta: si una falla, las demás siguen.
  useEffect(() => {
    let alive = true;
    def.load(ctx).then((s) => alive && setStats(s)).catch(() => alive && setFailed(true));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [def.id, ctx.userId, ctx.unread]);

  return (
    <section
      className="group bg-card border border-border p-5 flex flex-col gap-5 transition-colors hover:border-muted-foreground/40"
      aria-label={def.title[lang]}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground truncate">
          {def.title[lang]}
        </h2>
        <button
          type="button"
          onClick={() => navigate(def.route)}
          className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-primary transition-colors shrink-0"
        >
          {T.seeAll[lang]}
          <ArrowRight size={13} aria-hidden="true" />
        </button>
      </div>

      <div className="flex-1 min-h-[3.5rem] flex items-end">
        {failed && stats === null ? (
          <p className="text-xs text-muted-foreground">{T.failed[lang]}</p>
        ) : stats === null ? (
          <div className="w-full"><Skeleton lines={2} /></div>
        ) : (
          <dl
            className="grid gap-4 w-full"
            style={{ gridTemplateColumns: `repeat(${Math.min(stats.length, 3)}, minmax(0, 1fr))` }}
          >
            {stats.map((s) => (
              <div key={s.label.es} className="min-w-0">
                <dd className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground tabular-nums truncate">
                  {s.value}
                </dd>
                <dt className="text-xs text-muted-foreground mt-1 leading-snug">{s.label[lang]}</dt>
              </div>
            ))}
          </dl>
        )}
      </div>
    </section>
  );
}

/** «Resumen»: cuadrícula editorial sin adornos; cada tarjeta muestra sus cifras y abre su pantalla completa. */
const ResumenPage = () => {
  const { lang } = useLanguage();
  const { user, profile } = useAuth();
  const { unreadCount } = useNotifications();
  const cards = cardsFor(profile?.role);
  const ctx: LoadCtx = { userId: user?.id ?? '', unread: unreadCount, now: new Date() };

  return (
    <div className="space-y-8 max-w-6xl mx-auto">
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
