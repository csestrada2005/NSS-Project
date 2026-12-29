import { useEffect, useId, useState } from 'react';
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { CreditCard, Smartphone, Monitor } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyNote } from '@/components/crm/EmptyNote';
import { SupabaseService } from '@/services/SupabaseService';
import type { ChargeRow, ProjectUpdate } from '@/services/data/supabaseData';

export type Lang = 'en' | 'es';
export const RANGES = [7, 30, 90] as const;
export type DayRange = (typeof RANGES)[number];

export interface ClientVisitsData {
  since: string | null;
  countOn: boolean;
  published: boolean;
  totals: { visits: number; views: number };
  days: { day: string; visits: number; views: number }[];
  pages: { path: string; visits: number; views: number }[];
  sources: Record<'direct' | 'search' | 'social' | 'other', number>;
  devices: Record<'mobile' | 'desktop', number>;
}

type Score = { perf: number | null; a11y: number | null; best: number | null; seo: number | null; measuredAt: string };
type ScoresData = { linked: boolean; mobile: Score | null; desktop: Score | null };

const t = {
  visits: { en: 'Visits', es: 'Visitas' },
  views: { en: 'Pages opened', es: 'Páginas abiertas' },
  since: { en: 'Counting since', es: 'Contando desde' },
  pendingVisits: {
    en: 'There are no visits to show yet. They will appear here once your site is published and people start visiting it.',
    es: 'Aún no hay visitas que mostrar. Aparecerán aquí cuando tu sitio esté publicado y empiece a recibir visitas.',
  },
  emptyRange: { en: 'No visits in this period yet.', es: 'Aún no hay visitas en este periodo.' },
  visitsError: { en: 'Could not load visits right now.', es: 'No se pudieron cargar las visitas por ahora.' },
  topPages: { en: 'Most visited pages', es: 'Páginas más visitadas' },
  showAll: { en: 'Show all', es: 'Ver todas' },
  showLess: { en: 'Show less', es: 'Ver menos' },
  sourcesTitle: { en: 'Where visitors come from', es: 'De dónde llegan' },
  sourcesEmpty: { en: 'Traffic sources will appear here once your site gets visits.', es: 'Aparecerá aquí cuando tu sitio empiece a recibir visitas.' },
  srcSearch: { en: 'Search engines', es: 'Buscadores' },
  srcSocial: { en: 'Social media', es: 'Redes sociales' },
  srcDirect: { en: 'Direct', es: 'Directo' },
  srcOther: { en: 'Other sites', es: 'Otros sitios' },
  mobile: { en: 'Phone', es: 'Celular' },
  desktop: { en: 'Computer', es: 'Computadora' },
  scoresTitle: { en: 'Site score', es: 'Calificación del sitio' },
  noScores: { en: 'Your site has not been measured yet. The team measures it after publishing.', es: 'Tu sitio aún no se ha medido. El equipo lo mide después de publicarlo.' },
  scoresError: { en: 'Could not load site scores.', es: 'No se pudieron cargar las calificaciones.' },
  perf: { en: 'Speed', es: 'Velocidad' },
  seo: { en: 'Google (SEO)', es: 'Google (SEO)' },
  a11y: { en: 'Accessibility', es: 'Accesibilidad' },
  best: { en: 'Best practices', es: 'Buenas prácticas' },
  measured: { en: 'Measured', es: 'Medido' },
  updatesTitle: { en: 'Updates', es: 'Avances' },
  noUpdates: { en: 'No updates posted yet. Progress from the team will appear here.', es: 'Aún no hay avances publicados. Aquí verás lo que el equipo vaya terminando.' },
  seeAllUpdates: { en: 'See all updates', es: 'Ver todos los avances' },
  pendingPayTitle: { en: 'You have {money} pending', es: 'Tienes {money} por pagar' },
  due: { en: 'due', es: 'vence' },
  goPay: { en: 'See payments / pay', es: 'Ver pagos / pagar' },
  days: { en: 'days', es: 'días' },
};

const dayIso = (msAgo: number) => new Date(Date.now() - msAgo).toISOString().slice(0, 10);
const fmtDay = (d: string, lang: Lang, year = false) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString(lang === 'es' ? 'es-MX' : 'en-US', { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}) });
const fmtDateTime = (iso: string, lang: Lang) =>
  new Date(iso).toLocaleString(lang === 'es' ? 'es-MX' : 'en-US', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const money = (n: number, lang: Lang) =>
  new Intl.NumberFormat(lang === 'es' ? 'es-MX' : 'en-US', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 }).format(n);

/** Una sola lectura compartida de visitas para la gráfica y «De dónde llegan». */
export function useClientVisits(groupId: string, days: DayRange) {
  const [state, setState] = useState<ClientVisitsData | null | 'error'>(null);

  useEffect(() => {
    let live = true;
    setState(null);
    const from = dayIso((days - 1) * 86_400_000);
    const to = dayIso(0);
    void (async () => {
      try {
        const { Authorization } = await SupabaseService.getInstance().getAuthHeader();
        const res = await fetch(`/api/client/groups/${groupId}/visits?from=${from}&to=${to}`, { headers: { Authorization } });
        if (!res.ok) throw new Error(String(res.status));
        const j = (await res.json()) as ClientVisitsData;
        if (live) setState(j);
      } catch {
        if (live) setState('error');
      }
    })();
    return () => { live = false; };
  }, [groupId, days]);

  return state;
}

/** Franja discreta arriba del panel del cliente: solo aparece si tiene algún cobro pendiente. */
export function PendingPaymentsBanner({ charges, lang, onOpenFinance }: { charges: ChargeRow[] | null; lang: Lang; onOpenFinance: () => void }) {
  const pending = (charges ?? []).filter((c) => c.status === 'pending');
  if (pending.length === 0) return null;
  const owed = pending.reduce((sum, c) => sum + c.amount, 0);
  const next = pending[0];
  return (
    <div
      data-testid="pending-payments-banner"
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/8 px-4 py-3"
    >
      <div className="flex items-center gap-3 min-w-0">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400">
          <CreditCard size={17} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground">
            {t.pendingPayTitle[lang].replace('{money}', money(owed, lang))}
          </p>
          <p className="text-sm text-muted-foreground truncate">
            {next.concept}
            {next.due_date ? ` · ${t.due[lang]} ${fmtDay(next.due_date.slice(0, 10), lang, true)}` : ''}
            {pending.length > 1 ? ` (+${pending.length - 1})` : ''}
          </p>
        </div>
      </div>
      <Button size="sm" onClick={onOpenFinance}>{t.goPay[lang]}</Button>
    </div>
  );
}

/** Tarjeta principal de Visitas y Páginas abiertas (estilo nebustudio.com/como-trabajamos.html#panel). */
export function VisitsChartCard({ visits, lang }: { visits: ClientVisitsData | null | 'error'; lang: Lang }) {
  const [showAllPages, setShowAllPages] = useState(false);
  const gradId = useId().replace(/:/g, '');
  const loc = lang === 'es' ? 'es-MX' : 'en-US';

  if (visits === null) {
    return (
      <section data-testid="bento-visits" className="rounded-xl border border-border bg-card p-5 space-y-4">
        <Skeleton lines={5} />
      </section>
    );
  }
  if (visits === 'error') {
    return (
      <section data-testid="bento-visits" className="rounded-xl border border-border bg-card p-5">
        <EmptyNote>{t.visitsError[lang]}</EmptyNote>
      </section>
    );
  }

  const waiting = !visits.countOn || !visits.published || !visits.since;
  const empty = visits.totals.views === 0;
  const chartData = visits.days.map((d) => ({ ...d, label: fmtDay(d.day, lang) }));
  const visiblePages = showAllPages ? visits.pages : visits.pages.slice(0, 4);

  return (
    <section data-testid="bento-visits" className="rounded-xl border border-border bg-card p-5 flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-wrap items-baseline gap-8 sm:gap-12">
          <div>
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <span className="inline-block h-2 w-2 rounded-full bg-[#EA0F26]" />
              {t.visits[lang]}
            </p>
            <p className="mt-0.5 text-3xl sm:text-4xl font-bold tracking-tight text-foreground tabular-nums">
              {visits.totals.visits.toLocaleString(loc)}
            </p>
          </div>
          <div>
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <span className="inline-block h-2 w-2 rounded-full bg-[#8E867E]" />
              {t.views[lang]}
            </p>
            <p className="mt-0.5 text-3xl sm:text-4xl font-bold tracking-tight text-foreground tabular-nums">
              {visits.totals.views.toLocaleString(loc)}
            </p>
          </div>
        </div>
        {visits.since && (
          <span className="text-sm text-muted-foreground">
            {t.since[lang]} {fmtDay(visits.since, lang, true)}
          </span>
        )}
      </div>

      {waiting ? (
        <EmptyNote>{t.pendingVisits[lang]}</EmptyNote>
      ) : empty ? (
        <EmptyNote>{t.emptyRange[lang]}</EmptyNote>
      ) : (
        <>
          <div className="h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 6, right: 6, left: -18, bottom: 0 }}>
                <defs>
                  <linearGradient id={`visitsFill-${gradId}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#EA0F26" stopOpacity={0.28} />
                    <stop offset="100%" stopColor="#EA0F26" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="currentColor" className="text-border/60" vertical={false} />
                <XAxis dataKey="label" tick={{ fill: '#8E867E', fontSize: 11 }} axisLine={false} tickLine={false} minTickGap={24} />
                <YAxis allowDecimals={false} tick={{ fill: '#8E867E', fontSize: 11 }} axisLine={false} tickLine={false} width={36} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'var(--np-surface, #1A1616)',
                    border: '1px solid var(--np-ink-strong, #433938)',
                    borderRadius: 8,
                    color: 'var(--np-text, #F3EEE6)',
                    fontSize: 13,
                  }}
                />
                <Area type="monotone" dataKey="views" stroke="#8E867E" strokeWidth={1.75} fill="none" dot={false} name={t.views[lang]} />
                <Area type="monotone" dataKey="visits" stroke="#EA0F26" strokeWidth={2.25} fill={`url(#visitsFill-${gradId})`} dot={false} name={t.visits[lang]} />
              </AreaChart>
            </ResponsiveContainer>
          </div>

          {visits.pages.length > 0 && (
            <div className="border-t border-border pt-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-medium text-muted-foreground">{t.topPages[lang]}</p>
                {visits.pages.length > 4 && (
                  <button
                    type="button"
                    onClick={() => setShowAllPages((v) => !v)}
                    className="text-sm font-medium text-primary hover:underline"
                  >
                    {showAllPages ? t.showLess[lang] : `${t.showAll[lang]} (${visits.pages.length})`}
                  </button>
                )}
              </div>
              <ul className="divide-y divide-border/70">
                {visiblePages.map((p) => (
                  <li key={p.path} className="flex items-center justify-between gap-3 py-1.5 text-sm">
                    <span className="truncate font-mono text-foreground">{p.path}</span>
                    <span className="shrink-0 text-muted-foreground tabular-nums">
                      <b className="text-foreground">{p.visits.toLocaleString(loc)}</b> · {p.views.toLocaleString(loc)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}

/** Feed de Avances junto a la gráfica (1A, igual a nebustudio.com/como-trabajamos.html#panel). */
export function UpdatesFeedCard({ updates, lang }: { updates: ProjectUpdate[] | null; lang: Lang }) {
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? (updates ?? []) : (updates ?? []).slice(0, 4);

  return (
    <section data-testid="bento-updates" className="rounded-xl border border-border bg-card p-5 flex flex-col gap-3">
      <h2 className="text-base font-semibold text-foreground">{t.updatesTitle[lang]}</h2>
      {updates === null ? (
        <Skeleton lines={4} />
      ) : updates.length === 0 ? (
        <EmptyNote>{t.noUpdates[lang]}</EmptyNote>
      ) : (
        <>
          <ul className="divide-y divide-border/80 flex-1">
            {shown.map((u) => (
              <li key={u.id} className="flex items-start gap-2.5 py-3 first:pt-1 last:pb-0">
                <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-primary" aria-hidden="true" />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-sm leading-relaxed text-foreground whitespace-pre-wrap">{u.body}</p>
                  <p className="text-sm text-muted-foreground">{fmtDateTime(u.created_at, lang)}</p>
                </div>
              </li>
            ))}
          </ul>
          {updates.length > 4 && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="self-start text-sm font-medium text-primary hover:underline pt-1"
            >
              {expanded ? t.showLess[lang] : `${t.seeAllUpdates[lang]} (${updates.length})`}
            </button>
          )}
        </>
      )}
    </section>
  );
}

/** Tarjeta «De dónde llegan» con barras limpias y desglose de aparato (Celular / Computadora). */
export function TrafficSourcesCard({ visits, lang }: { visits: ClientVisitsData | null | 'error'; lang: Lang }) {
  const loc = lang === 'es' ? 'es-MX' : 'en-US';

  if (visits === null) {
    return (
      <section data-testid="bento-sources" className="rounded-xl border border-border bg-card p-5 space-y-3">
        <h2 className="text-base font-semibold text-foreground">{t.sourcesTitle[lang]}</h2>
        <Skeleton lines={4} />
      </section>
    );
  }

  const sources: [string, number][] = visits === 'error'
    ? []
    : [
        [t.srcSearch[lang], visits.sources.search ?? 0],
        [t.srcSocial[lang], visits.sources.social ?? 0],
        [t.srcDirect[lang], visits.sources.direct ?? 0],
        [t.srcOther[lang], visits.sources.other ?? 0],
      ];
  const totalSrc = sources.reduce((s, [, n]) => s + n, 0);
  const mobile = visits === 'error' ? 0 : (visits.devices.mobile ?? 0);
  const desktop = visits === 'error' ? 0 : (visits.devices.desktop ?? 0);
  const totalDev = mobile + desktop;

  return (
    <section data-testid="bento-sources" className="rounded-xl border border-border bg-card p-5 flex flex-col gap-4">
      <h2 className="text-base font-semibold text-foreground">{t.sourcesTitle[lang]}</h2>

      {visits === 'error' || totalSrc === 0 ? (
        <EmptyNote>{visits === 'error' ? t.visitsError[lang] : t.sourcesEmpty[lang]}</EmptyNote>
      ) : (
        <>
          <div className="space-y-3">
            {sources.map(([label, n]) => {
              const pct = totalSrc > 0 ? Math.round((n / totalSrc) * 100) : 0;
              return (
                <div key={label} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="text-foreground truncate">{label}</span>
                    <span className="shrink-0 text-muted-foreground tabular-nums">
                      {n.toLocaleString(loc)} · <b className="text-foreground">{pct}%</b>
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                    <div className="h-full rounded-full bg-[#EA0F26] transition-all duration-300" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>

          {totalDev > 0 && (
            <div className="mt-auto border-t border-border pt-3 flex items-center justify-between gap-3 text-sm text-muted-foreground tabular-nums">
              <span className="inline-flex items-center gap-1.5">
                <Smartphone size={14} aria-hidden="true" />
                {t.mobile[lang]} <b className="text-foreground">{Math.round((mobile / totalDev) * 100)}%</b>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Monitor size={14} aria-hidden="true" />
                {t.desktop[lang]} <b className="text-foreground">{Math.round((desktop / totalDev) * 100)}%</b>
              </span>
            </div>
          )}
        </>
      )}
    </section>
  );
}

const scoreToneClass = (n: number | null) =>
  n == null ? 'text-muted-foreground' : n >= 90 ? 'text-emerald-600 dark:text-[#4CC38A]' : n >= 50 ? 'text-amber-600 dark:text-amber-400' : 'text-[#EA0F26]';
const scoreStroke = (n: number | null) =>
  n == null ? '#66605A' : n >= 90 ? '#4CC38A' : n >= 50 ? '#F59E0B' : '#EA0F26';

function ScoreRing({ value }: { value: number | null }) {
  const safe = value == null ? 0 : Math.max(0, Math.min(100, Math.round(value)));
  const r = 34;
  const circ = 2 * Math.PI * r;
  const dash = (safe / 100) * circ;
  return (
    <div className="relative h-24 w-24 shrink-0 flex items-center justify-center">
      <svg viewBox="0 0 84 84" className="h-full w-full -rotate-90" aria-hidden="true">
        <circle cx="42" cy="42" r={r} fill="none" stroke="currentColor" className="text-muted" strokeWidth="7" />
        <circle
          cx="42" cy="42" r={r} fill="none"
          stroke={scoreStroke(value)} strokeWidth="7" strokeLinecap="round"
          strokeDasharray={`${dash} ${circ}`}
        />
      </svg>
      <span className="absolute text-2xl font-bold tabular-nums text-foreground">
        {value == null ? '—' : Math.round(value)}
      </span>
    </div>
  );
}

/** Tarjeta «Calificación del sitio» con anillo circular (estilo nebustudio.com/como-trabajamos.html#panel). */
export function SiteScoreCard({ groupId, lang }: { groupId: string; lang: Lang }) {
  const [scores, setScores] = useState<ScoresData | null | 'error'>(null);
  const [device, setDevice] = useState<'mobile' | 'desktop'>('mobile');

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const { Authorization } = await SupabaseService.getInstance().getAuthHeader();
        const res = await fetch(`/api/client/groups/${groupId}/scores`, { headers: { Authorization } });
        if (!res.ok) throw new Error(String(res.status));
        const j = (await res.json()) as ScoresData;
        if (live) {
          setScores(j);
          if (!j.mobile && j.desktop) setDevice('desktop');
        }
      } catch {
        if (live) setScores('error');
      }
    })();
    return () => { live = false; };
  }, [groupId]);

  const hasBoth = scores && scores !== 'error' && Boolean(scores.mobile && scores.desktop);
  const active: Score | null =
    scores && scores !== 'error'
      ? (device === 'mobile' ? (scores.mobile ?? scores.desktop) : (scores.desktop ?? scores.mobile))
      : null;

  const mainScore = active
    ? (active.perf ?? active.seo ?? active.a11y ?? active.best)
    : null;

  return (
    <section data-testid="bento-scores" className="rounded-xl border border-border bg-card p-5 flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h2 className="text-base font-semibold text-foreground">{t.scoresTitle[lang]}</h2>
        {hasBoth && (
          <div className="inline-flex rounded-lg border border-border bg-background p-0.5 text-sm">
            {(['mobile', 'desktop'] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDevice(d)}
                className={`px-2 py-0.5 rounded-md font-medium transition-colors ${device === d ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}
              >
                {t[d][lang]}
              </button>
            ))}
          </div>
        )}
      </div>

      {scores === null ? (
        <Skeleton lines={3} />
      ) : scores === 'error' ? (
        <EmptyNote>{t.scoresError[lang]}</EmptyNote>
      ) : !active ? (
        <EmptyNote>{t.noScores[lang]}</EmptyNote>
      ) : (
        <>
          <div className="flex items-center gap-4">
            <ScoreRing value={mainScore} />
            <div className="flex-1 min-w-0 space-y-1.5 text-sm">
              {(['perf', 'seo', 'a11y', 'best'] as const).map((k) => (
                <div key={k} className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground truncate">{t[k][lang]}</span>
                  <b className={`tabular-nums ${scoreToneClass(active[k])}`}>{active[k] ?? '—'}</b>
                </div>
              ))}
            </div>
          </div>
          <p className="mt-auto text-sm text-muted-foreground">
            {t.measured[lang]}: {new Date(active.measuredAt).toLocaleDateString(lang === 'es' ? 'es-MX' : 'en-US', { day: 'numeric', month: 'short', year: 'numeric' })}
            {!hasBoth && (scores.mobile ? ` · ${t.mobile[lang]}` : ` · ${t.desktop[lang]}`)}
          </p>
        </>
      )}
    </section>
  );
}
