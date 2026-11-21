import { useEffect, useState } from 'react';
import { Skeleton } from '@/components/ui/Skeleton';
import { getDevToday, type DevTodayProject } from '@/services/data/supabaseData';

type Lang = 'en' | 'es';

const t = {
  title: { en: 'What is on my plate', es: 'Qué me toca' },
  allClear: { en: 'You are all caught up.', es: 'Estás al día.' },
  failed: { en: 'Could not load your pending items.', es: 'No se pudieron cargar tus pendientes.' },
  requests: { en: 'Change requests waiting for you', es: 'Pedidos de cambio sin atender' },
  plan: { en: 'Plan pieces still open', es: 'Piezas del plan que faltan' },
  hours: { en: 'hours left in this month’s bag', es: 'horas por usar de la bolsa del mes' },
  noUpdate: { en: 'No update for the client in 7 days', es: 'Sin aviso al cliente en 7 días' },
};

const PIECE: Record<string, { en: string; es: string }> = {
  web: { en: 'Web', es: 'Web' }, sistema: { en: 'System', es: 'Sistema' }, anuncios: { en: 'Ads', es: 'Anuncios' },
  mejoras: { en: 'Improvements', es: 'Mejoras' }, capacitacion: { en: 'Training', es: 'Capacitación' },
};

const hasWork = (p: DevTodayProject) => p.open_requests.length > 0 || p.plan_pending.length > 0 || p.no_update_7d;

/** «Qué me toca»: sólo lo del propio desarrollador (la base lo filtra por los grupos de los que es miembro). */
export const DevToday = ({ lang }: { lang: Lang }) => {
  const [rows, setRows] = useState<DevTodayProject[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { getDevToday().then((r) => { setFailed(r === null); setRows(r ?? []); }); }, []);

  const todo = (rows ?? []).filter(hasWork).sort((a, b) => b.open_requests.length - a.open_requests.length || a.name.localeCompare(b.name));
  return (
    <section className="rounded-lg border border-border bg-card p-4 space-y-3" data-testid="dev-today">
      <h2 className="text-lg font-semibold text-foreground">{t.title[lang]}</h2>
      {rows === null && <Skeleton lines={3} />}
      {failed && <p className="text-sm text-muted-foreground">{t.failed[lang]}</p>}
      {rows && !failed && todo.length === 0 && <p className="text-sm text-muted-foreground">{t.allClear[lang]}</p>}
      {todo.map((p) => (
        <div key={p.group_id} className="space-y-1 border-t border-border pt-2 first:border-t-0 first:pt-0">
          <p className="font-medium text-foreground">{p.name}</p>
          {p.open_requests.length > 0 && (
            <div className="text-sm">
              <p className="text-xs font-semibold text-foreground">{t.requests[lang]} ({p.open_requests.length})</p>
              <ul className="list-disc pl-5 text-foreground">{p.open_requests.map((r) => <li key={r.id} className="whitespace-pre-wrap">{r.body}</li>)}</ul>
            </div>
          )}
          {p.plan_pending.length > 0 && (
            <p className="text-sm text-foreground"><span className="text-xs font-semibold">{t.plan[lang]}:</span> {p.plan_pending.map((c) => PIECE[c]?.[lang] ?? c).join(', ')}
              {p.plan_pending.includes('mejoras') && <span className="text-xs text-muted-foreground"> · {Number(p.hours_left)} {t.hours[lang]}</span>}</p>
          )}
          {p.no_update_7d && <p className="text-sm text-foreground">{t.noUpdate[lang]}</p>}
        </div>
      ))}
    </section>
  );
};
