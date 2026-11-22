import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import PageLoading from '@/components/brand/PageLoading';
import { useLanguage } from '@/contexts/LanguageContext';
import { AdminService, type ErrorGroup } from '@/services/AdminService';

const t = {
  title: { en: 'Errors', es: 'Errores' },
  subtitle: { en: 'Last 7 days, grouped. The same error in the same hour counts once with a counter.', es: 'Últimos 7 días, agrupados. El mismo error en la misma hora cuenta como uno, con contador.' },
  empty: { en: 'No errors in the last 7 days.', es: 'Sin errores en los últimos 7 días.' },
  failed: { en: 'Could not load the errors.', es: 'No se pudieron cargar los errores.' },
  times: { en: 'times', es: 'veces' },
  last: { en: 'Last', es: 'Última' },
  who: { en: 'Happened to', es: 'Le pasó a' },
  nobody: { en: 'no signed-in user', es: 'nadie con sesión' },
  done: { en: 'Handled', es: 'Atendido' },
  showDone: { en: 'Show handled', es: 'Ver atendidos' },
  saved: { en: 'Marked as handled.', es: 'Marcado como atendido.' },
  saveFail: { en: 'Could not save.', es: 'No se pudo guardar.' },
};

const AREA: Record<string, { en: string; es: string }> = {
  wyrd: { en: 'Wyrd', es: 'Wyrd' },
  crm: { en: 'CRM', es: 'CRM' },
  sitio: { en: 'Site', es: 'Sitio' },
  navegador: { en: 'Browser', es: 'Navegador' },
};

const when = (iso: string, lang: 'en' | 'es') => new Date(iso).toLocaleString(lang === 'es' ? 'es-MX' : 'en-US', { dateStyle: 'short', timeStyle: 'short' });

const ErrorsPage = () => {
  const { lang } = useLanguage();
  const [groups, setGroups] = useState<ErrorGroup[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [showDone, setShowDone] = useState(false);

  const load = useCallback(async () => {
    try { setGroups(await AdminService.getErrors()); setFailed(false); } catch { setFailed(true); setGroups([]); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const resolve = async (g: ErrorGroup) => {
    try { await AdminService.resolveErrors(g.ids); toast.success(t.saved[lang]); await load(); } catch { toast.error(t.saveFail[lang]); }
  };

  if (groups === null) return <PageLoading />;
  const shown = groups.filter((g) => showDone || !g.resolved);
  return (
    <div className="space-y-6 max-w-4xl mx-auto w-full pb-10">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">{t.title[lang]}</h1>
        <p className="text-muted-foreground mt-1 text-sm">{t.subtitle[lang]}</p>
      </div>
      <label className="text-xs text-muted-foreground flex items-center gap-2">
        <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> {t.showDone[lang]}
      </label>
      {failed && <p className="text-sm text-red-600">{t.failed[lang]}</p>}
      {!failed && shown.length === 0 && <p className="text-sm text-muted-foreground">{t.empty[lang]}</p>}
      <ul className="space-y-3">
        {shown.map((g) => (
          <li key={g.ids.join(',')} className={`border rounded-md p-4 ${g.resolved ? 'opacity-60' : ''}`}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-medium break-words">{g.message}</p>
                <p className="text-xs text-muted-foreground mt-1 break-all">
                  <span className="font-semibold">{(AREA[g.area] ?? { en: g.area, es: g.area })[lang]}</span>{g.route ? ` · ${g.route}` : ''}{g.status ? ` · ${g.status}` : ''}
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  {g.count} {t.times[lang]} · {t.last[lang]}: {when(g.last_at, lang)} · {t.who[lang]}: {g.users.length ? g.users.join(', ') : t.nobody[lang]}
                </p>
              </div>
              {!g.resolved && <Button size="sm" variant="outline" onClick={() => resolve(g)}>{t.done[lang]}</Button>}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
};

export default ErrorsPage;
