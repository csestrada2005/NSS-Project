import { useEffect, useState } from 'react';
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip } from 'recharts';
import { SupabaseService } from '@/services/SupabaseService';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import type { ForgeKey } from '@/i18n/forge/en';
import { Working } from '../Working';
import { EmptyNote } from '@/components/crm/EmptyNote';

// B7b: visitas de un sitio importado (forge_site_visits), leídas por el servidor (GET /api/projects/:id/visits).
type Counts = { visits: number; views: number };
interface Visits {
  since: string | null; countOn: boolean; published: boolean;
  totals: Counts; days: ({ day: string } & Counts)[]; pages: ({ path: string } & Counts)[];
  sources: Record<'direct' | 'search' | 'social' | 'other', number>; devices: Record<'mobile' | 'desktop', number>;
}

const fmtDay = (d: string, lang: string, year = false) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString(lang, { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}) });

// UX2b-fix: un renglón por parte (nombre · barra · número) para que «De dónde llegan» y «Aparato» quepan junto a la gráfica.
function Shares({ title, parts }: { title: string; parts: [string, number][] }) {
  const total = parts.reduce((s, [, n]) => s + n, 0);
  return (
    <div className="border border-border rounded-xl px-3 py-2 space-y-1">
      <h3 className="text-sm font-medium text-foreground">{title}</h3>
      {parts.map(([label, n]) => {
        const pct = total > 0 ? Math.round((n / total) * 100) : 0;
        return (
          <div key={label} className="flex items-center gap-2 text-xs text-foreground">
            <span className="w-24 truncate">{label}</span>
            <div className="flex-1 h-1.5 rounded bg-muted"><div className="h-1.5 rounded bg-primary" style={{ width: `${pct}%` }} /></div>
            <span className="w-16 text-right">{n} · {pct}%</span>
          </div>
        );
      })}
    </div>
  );
}

/** `endpoint` + `pendingText`: el panel del cliente lee su propia ruta y, si aún no hay visitas que contar, enseña SU aviso (sin «publica de nuevo»). */
export function StaticVisitsPanel({ projectId, dateRange, endpoint, pendingText }: { projectId: string | null; dateRange: { start: string; end: string }; endpoint?: string; pendingText?: string }) {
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
        const res = await fetch(`${endpoint ?? `/api/projects/${projectId}/visits`}?from=${dateRange.start}&to=${dateRange.end}`, { headers: { Authorization } });
        if (!res.ok) throw new Error(String(res.status));
        const j = await res.json() as Visits;
        if (live) setData(j);
      } catch { if (live) setFailed(true); }
    })();
    return () => { live = false; };
  }, [projectId, endpoint, dateRange.start, dateRange.end]);

  if (failed) return <p className="text-sm text-muted-foreground">{t('visits.error')}</p>;
  if (!data) return <div className="flex justify-center py-6"><Working label={t('common.loading')} /></div>;

  const notice = pendingText ? ((!data.countOn || !data.published || !data.since) ? pendingText : null) : !data.countOn ? t('visits.off') : !data.published ? t('visits.unpublished') : !data.since ? t('visits.republish') : null;
  const empty = data.totals.views === 0;
  const since = data.since ? t('visits.since', { date: fmtDay(data.since, lang, true) }) : null;
  // El panel del cliente (pendingText) usa el mismo recuadro punteado que sus otros avisos.
  const noticeBox = notice && pendingText ? <EmptyNote>{notice}</EmptyNote> : notice && <div className="border border-border border-l-4 border-l-primary rounded-xl px-3 py-1.5 text-sm text-foreground">{notice}</div>;

  if (empty) return <div className="space-y-2 max-w-2xl">{noticeBox}{since && <p className="text-xs text-muted-foreground">{since}</p>}{data.since && <p className="text-sm text-muted-foreground">{t('visits.emptyRange')}</p>}</div>;
  // UX2b: una pantalla: a la izquierda números, gráfica y páginas (la lista baja por dentro); a la derecha de dónde llegan y el aparato.
  return (
    <div className="space-y-2">
      {noticeBox}
      <div className="grid gap-2 lg:grid-cols-3 items-start">
        <div className="lg:col-span-2 space-y-2">
          <div className="border border-border rounded-xl px-3 py-1.5">
            <div className="flex items-baseline gap-4 flex-wrap text-xs text-muted-foreground">
              <span><i className="inline-block w-2 h-2 rounded-full bg-[#D62828] mr-1" />{t('visits.visits')} <b className="text-base text-foreground">{data.totals.visits.toLocaleString(lang)}</b></span>
              <span title={t('visits.viewsHint')}><i className="inline-block w-2 h-2 rounded-full bg-[#9A9A9A] mr-1" />{t('visits.views')} <b className="text-base text-foreground">{data.totals.views.toLocaleString(lang)}</b></span>
              {since && <span className="ml-auto">{since}</span>}
            </div>
            <ResponsiveContainer width="100%" height={110}>
              <LineChart data={data.days.map((d) => ({ ...d, label: fmtDay(d.day, lang) }))}>
                <XAxis dataKey="label" tick={{ fill: '#9A9A9A', fontSize: 10 }} />
                <YAxis allowDecimals={false} width={24} tick={{ fill: '#9A9A9A', fontSize: 10 }} />
                <Tooltip contentStyle={{ background: '#1A1A1A', border: '1px solid #2A2A2A', borderRadius: 4, color: '#fff' }} />
                <Line type="monotone" dataKey="visits" stroke="#D62828" strokeWidth={2} dot={false} name={t('visits.visits')} />
                <Line type="monotone" dataKey="views" stroke="#9A9A9A" strokeWidth={2} dot={false} name={t('visits.views')} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <div className="max-h-20 overflow-y-auto custom-scrollbar border border-border rounded-xl">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th className="text-left px-3 py-1 font-medium">{t('pages.path')}</th>
                  <th className="text-right px-3 py-1 font-medium">{t('visits.views')}</th>
                  <th className="text-right px-3 py-1 font-medium">{t('visits.visits')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.pages.map((p) => (
                  <tr key={p.path}>
                    <td className="px-3 py-1 text-foreground font-mono break-all">{p.path}</td>
                    <td className="px-3 py-1 text-right text-foreground">{p.views}</td>
                    <td className="px-3 py-1 text-right text-muted-foreground">{p.visits}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div className="space-y-2">
          <Shares title={t('visits.sources')} parts={(['direct', 'search', 'social', 'other'] as const).map((k) => [t(`visits.src.${k}` as ForgeKey), data.sources[k]])} />
          <Shares title={t('visits.devices')} parts={(['mobile', 'desktop'] as const).map((k) => [t(`visits.dev.${k}` as ForgeKey), data.devices[k]])} />
        </div>
      </div>
    </div>
  );
}
