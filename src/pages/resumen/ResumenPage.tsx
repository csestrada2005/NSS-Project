import { useCachedState } from '@/utils/dataCache';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { useNotifications } from '@/hooks/useNotifications';
import { Button } from '@/components/ui/button';
import LoadingSquares from '@/components/brand/LoadingSquares';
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
    <section className="bg-card border border-border rounded-xl p-4 flex flex-col gap-3" aria-label={def.title[lang]}>
      <h2 className="text-sm font-semibold text-foreground">{def.title[lang]}</h2>
      <div className="flex-1 min-h-[3.5rem]">
        {failed && stats === null ? <p className="text-xs text-muted-foreground">{T.failed[lang]}</p>
          : stats === null ? <LoadingSquares size={32} />
          : <dl className="grid gap-2" style={{ gridTemplateColumns: `repeat(${Math.min(stats.length, 3)}, minmax(0, 1fr))` }}>
              {stats.map((s) => (
                <div key={s.label.es}><dd className="text-xl font-bold text-foreground">{s.value}</dd><dt className="text-xs text-muted-foreground">{s.label[lang]}</dt></div>
              ))}
            </dl>}
      </div>
      <Button size="sm" variant="outline" onClick={() => navigate(def.route)}>{T.seeAll[lang]}</Button>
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
    <div className="space-y-6 max-w-6xl">
      <div>
        <h1 className="text-2xl font-bold text-foreground">{T.title[lang]}</h1>
        <p className="text-sm text-muted-foreground mt-1">{T.subtitle[lang]}</p>
      </div>
      {cards.length === 0 ? <p className="text-sm text-muted-foreground">{T.empty[lang]}</p> : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {cards.map((c) => <ResumenCard key={c.id} def={c} ctx={ctx} lang={lang} />)}
        </div>
      )}
    </div>
  );
};

export default ResumenPage;
