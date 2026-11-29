import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import PageLoading from '@/components/brand/PageLoading';
import { useLanguage } from '@/contexts/LanguageContext';
import { SupabaseService } from '@/services/SupabaseService';

// B7c (2026-11-28): resumen de todos los sitios importados, solo admin. Lo arma el servidor (GET /api/analytics/sites).
const t = {
  title: { en: 'Sites', es: 'Sitios' },
  subtitle: { en: 'Every imported site: visits in the last 30 days against the 30 before, and its latest audit.', es: 'Todos los sitios importados: visitas de los últimos 30 días contra los 30 anteriores, y su última auditoría.' },
  failed: { en: 'Could not load the sites.', es: 'No se pudieron cargar los sitios.' },
  empty: { en: 'No imported sites yet.', es: 'Aún no hay sitios importados.' },
  site: { en: 'Site', es: 'Sitio' },
  visits: { en: 'Visits', es: 'Visitas' },
  views: { en: 'Pages opened', es: 'Páginas abiertas' },
  trend: { en: 'vs. 30 days before', es: 'vs. 30 días antes' },
  mobile: { en: 'Mobile', es: 'Celular' },
  desktop: { en: 'Desktop', es: 'Computadora' },
  sortBy: { en: 'Sort by', es: 'Ordenar por' },
  unpublished: { en: 'not published', es: 'sin publicar' },
  counterOff: { en: 'counter off', es: 'contador apagado' },
  isNew: { en: 'new', es: 'nuevo' },
  measuring: { en: 'measuring…', es: 'midiendo…' },
  auditFailed: { en: 'failed', es: 'falló' },
};

type Audit = { status: 'running' | 'done' | 'failed'; error_code: string | null; perf_score: number | null; measured_at: string | null } | null;
interface Site {
  id: string; name: string; url: string | null; published: boolean; countOn: boolean;
  visits: number; views: number; prevVisits: number; prevViews: number; mobile: Audit; desktop: Audit;
}
type Sort = 'visits' | 'perf';
type Lang = 'en' | 'es';

function Trend({ now, before, lang }: { now: number; before: number; lang: Lang }) {
  if (before === 0) return now > 0 ? <span className="text-xs text-emerald-600">{t.isNew[lang]}</span> : <span className="text-xs text-muted-foreground">—</span>;
  const pct = Math.round(((now - before) / before) * 100);
  return <span className={`text-xs ${pct >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>{pct >= 0 ? '↑' : '↓'} {Math.abs(pct)} %</span>;
}

function Score({ a, lang }: { a: Audit; lang: Lang }) {
  if (!a) return <span className="text-muted-foreground">—</span>;
  const last = a.measured_at ? new Date(a.measured_at).toLocaleDateString(lang === 'es' ? 'es-MX' : 'en-US', { day: 'numeric', month: 'short' }) : null;
  const color = a.perf_score === null ? 'text-muted-foreground' : a.perf_score >= 90 ? 'text-emerald-600' : a.perf_score >= 50 ? 'text-amber-600' : 'text-red-600';
  return (
    <span className="inline-flex flex-col items-end leading-tight">
      <span className={`font-semibold ${color} ${a.status !== 'done' ? 'opacity-40' : ''}`}>{a.perf_score ?? '—'}</span>
      <span className="text-[11px] text-muted-foreground">
        {a.status === 'running' ? t.measuring[lang] : a.status === 'failed' ? t.auditFailed[lang] : last}
      </span>
    </span>
  );
}

const SitesPage = () => {
  const { lang } = useLanguage();
  const navigate = useNavigate();
  const [sites, setSites] = useState<Site[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [sort, setSort] = useState<Sort>('visits');

  useEffect(() => {
    void (async () => {
      try {
        const { Authorization } = await SupabaseService.getInstance().getAuthHeader();
        const res = await fetch('/api/analytics/sites', { headers: { Authorization } });
        if (!res.ok) throw new Error(String(res.status));
        setSites(((await res.json()) as { sites: Site[] }).sites);
      } catch { setFailed(true); setSites([]); }
    })();
  }, []);

  // Sin publicar siempre al final; dentro de cada grupo, por visitas o por rendimiento en celular (lo que usa Google).
  const shown = useMemo(() => [...(sites ?? [])].sort((a, b) =>
    Number(b.published) - Number(a.published)
    || (sort === 'visits' ? b.visits - a.visits : (b.mobile?.perf_score ?? -1) - (a.mobile?.perf_score ?? -1))
    || a.name.localeCompare(b.name, lang)), [sites, sort, lang]);

  if (sites === null) return <PageLoading />;
  return (
    <div className="space-y-6 max-w-5xl mx-auto w-full pb-10">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">{t.title[lang]}</h1>
        <p className="text-muted-foreground mt-1 text-sm">{t.subtitle[lang]}</p>
      </div>
      <label className="text-xs text-muted-foreground flex items-center gap-2">
        {t.sortBy[lang]}
        <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground">
          <option value="visits">{t.visits[lang]}</option>
          <option value="perf">{t.mobile[lang]}</option>
        </select>
      </label>
      {failed && <p className="text-sm text-red-600">{t.failed[lang]}</p>}
      {!failed && shown.length === 0 && <p className="text-sm text-muted-foreground">{t.empty[lang]}</p>}
      {shown.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-border bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-xs text-muted-foreground">
                <th className="text-left px-4 py-2 font-medium">{t.site[lang]}</th>
                <th className="text-right px-4 py-2 font-medium">{t.visits[lang]}</th>
                <th className="text-right px-4 py-2 font-medium">{t.views[lang]}</th>
                <th className="text-right px-4 py-2 font-medium">{t.trend[lang]}</th>
                <th className="text-right px-4 py-2 font-medium">{t.mobile[lang]}</th>
                <th className="text-right px-4 py-2 font-medium">{t.desktop[lang]}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {shown.map((s) => (
                <tr key={s.id} onClick={() => navigate(`/projects/${s.id}/hub?tab=analytics`)} className="cursor-pointer hover:bg-muted/40">
                  <td className="px-4 py-2">
                    <p className="font-medium text-foreground">{s.name}</p>
                    <p className="text-xs text-muted-foreground break-all">
                      {s.published ? s.url : t.unpublished[lang]}{s.countOn ? '' : ` · ${t.counterOff[lang]}`}
                    </p>
                  </td>
                  <td className="px-4 py-2 text-right text-foreground">{s.visits.toLocaleString(lang)}</td>
                  <td className="px-4 py-2 text-right text-foreground">{s.views.toLocaleString(lang)}</td>
                  <td className="px-4 py-2 text-right"><Trend now={s.visits} before={s.prevVisits} lang={lang} /></td>
                  <td className="px-4 py-2 text-right"><Score a={s.mobile} lang={lang} /></td>
                  <td className="px-4 py-2 text-right"><Score a={s.desktop} lang={lang} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export default SitesPage;
