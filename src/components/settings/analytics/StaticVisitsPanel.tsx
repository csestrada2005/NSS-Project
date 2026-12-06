import { useEffect, useState, type ReactNode } from 'react';
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, Legend } from 'recharts';
import { SupabaseService } from '@/services/SupabaseService';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import type { ForgeKey } from '@/i18n/forge/en';
import { Working } from '../Working';

// B7b: visitas de un sitio importado (forge_site_visits), leídas por el servidor (GET /api/projects/:id/visits).
type Counts = { visits: number; views: number };
interface Visits {
  since: string | null; countOn: boolean; published: boolean;
  totals: Counts; days: ({ day: string } & Counts)[]; pages: ({ path: string } & Counts)[];
  sources: Record<'direct' | 'search' | 'social' | 'other', number>; devices: Record<'mobile' | 'desktop', number>;
}

const fmtDay = (d: string, lang: string, year = false) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString(lang, { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}) });

function Shares({ title, parts }: { title: string; parts: [string, number][] }) {
  const total = parts.reduce((s, [, n]) => s + n, 0);
  return (
    <div className="border border-border rounded-xl px-3 py-2 space-y-1.5">
      <h3 className="text-sm font-medium text-foreground">{title}</h3>
      {parts.map(([label, n]) => {
        const pct = total > 0 ? Math.round((n / total) * 100) : 0;
        return (
          <div key={label} className="space-y-1">
            <div className="flex justify-between text-xs text-foreground"><span>{label}</span><span>{n} · {pct}%</span></div>
            <div className="h-1.5 rounded bg-muted"><div className="h-1.5 rounded bg-primary" style={{ width: `${pct}%` }} /></div>
          </div>
        );
      })}
    </div>
  );
}

export function StaticVisitsPanel({ projectId, dateRange, aside }: { projectId: string | null; dateRange: { start: string; end: string }; aside?: ReactNode }) {
  const { t, lang } = useForgeLang();
  const [data, setData] = useState<Visits | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!projectId) return;
    let live = true;
    setData(null); setFailed(false);
    void (async () => {
      try {
        const { Authorization } = await SupabaseService.getInstance().getAuthHeader();
        const res = await fetch(`/api/projects/${projectId}/visits?from=${dateRange.start}&to=${dateRange.end}`, { headers: { Authorization } });
        if (!res.ok) throw new Error(String(res.status));
        const j = await res.json() as Visits;
        if (live) setData(j);
      } catch { if (live) setFailed(true); }
    })();
    return () => { live = false; };
  }, [projectId, dateRange.start, dateRange.end]);

  if (failed) return <div className="space-y-3 max-w-2xl">{aside}<p className="text-sm text-muted-foreground">{t('visits.error')}</p></div>;
  if (!data) return <div className="space-y-3 max-w-2xl">{aside}<div className="flex justify-center py-6"><Working label={t('common.loading')} /></div></div>;

  const notice = !data.countOn ? t('visits.off') : !data.published ? t('visits.unpublished') : !data.since ? t('visits.republish') : null;
  const empty = data.totals.views === 0;
  const notes = (
    <>
      {aside}
      {notice && <div className="border border-border border-l-4 border-l-primary rounded-xl p-2.5 text-sm text-foreground">{notice}</div>}
      {data.since && <p className="text-xs text-muted-foreground">{t('visits.since', { date: fmtDay(data.since, lang, true) })}</p>}
    </>
  );

  // UX2b: una pantalla: a la izquierda números, gráfica y páginas (la lista baja por dentro); a la derecha avisos y de dónde llegan.
  if (empty) return <div className="space-y-3 max-w-2xl">{notes}{data.since && <p className="text-sm text-muted-foreground">{t('visits.emptyRange')}</p>}</div>;
  return (
    <div className="grid gap-3 lg:grid-cols-3 items-start">
      <div className="lg:col-span-2 space-y-3">
        <div className="grid grid-cols-2 gap-3">
          {([['visits.visits', data.totals.visits], ['visits.views', data.totals.views]] as [ForgeKey, number][]).map(([k, n]) => (
            <div key={k} className="border border-border rounded-xl px-3 py-2" title={k === 'visits.views' ? t('visits.viewsHint') : undefined}>
              <p className="text-xs text-muted-foreground">{t(k)}</p>
              <p className="text-lg font-bold text-foreground leading-tight">{n.toLocaleString(lang)}</p>
            </div>
          ))}
        </div>
        <div className="border border-border rounded-xl p-2">
          <ResponsiveContainer width="100%" height={140}>
            <LineChart data={data.days.map((d) => ({ ...d, label: fmtDay(d.day, lang) }))}>
              <XAxis dataKey="label" tick={{ fill: '#9A9A9A', fontSize: 11 }} />
              <YAxis allowDecimals={false} width={28} tick={{ fill: '#9A9A9A', fontSize: 11 }} />
              <Tooltip contentStyle={{ background: '#1A1A1A', border: '1px solid #2A2A2A', borderRadius: 4, color: '#fff' }} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Line type="monotone" dataKey="visits" stroke="#D62828" strokeWidth={2} dot={false} name={t('visits.visits')} />
              <Line type="monotone" dataKey="views" stroke="#9A9A9A" strokeWidth={2} dot={false} name={t('visits.views')} />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <div className="max-h-28 overflow-y-auto custom-scrollbar border border-border rounded-xl">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-border text-muted-foreground">
                <th className="text-left px-3 py-1.5 font-medium">{t('pages.path')}</th>
                <th className="text-right px-3 py-1.5 font-medium">{t('visits.views')}</th>
                <th className="text-right px-3 py-1.5 font-medium">{t('visits.visits')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.pages.map((p) => (
                <tr key={p.path}>
                  <td className="px-3 py-1.5 text-foreground font-mono break-all">{p.path}</td>
                  <td className="px-3 py-1.5 text-right text-foreground">{p.views}</td>
                  <td className="px-3 py-1.5 text-right text-muted-foreground">{p.visits}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="space-y-3">
        {notes}
        <Shares title={t('visits.sources')} parts={(['direct', 'search', 'social', 'other'] as const).map((k) => [t(`visits.src.${k}` as ForgeKey), data.sources[k]])} />
        <Shares title={t('visits.devices')} parts={(['mobile', 'desktop'] as const).map((k) => [t(`visits.dev.${k}` as ForgeKey), data.devices[k]])} />
      </div>
    </div>
  );
}
