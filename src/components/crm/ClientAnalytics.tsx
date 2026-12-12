import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/Skeleton';
import { SupabaseService } from '@/services/SupabaseService';
import { EmptyNote } from '@/components/crm/EmptyNote';
import { StaticVisitsPanel } from '@/components/settings/analytics/StaticVisitsPanel';

// Analíticas en el panel del cliente (2026-12-12): siempre aparece; solo lee visitas y las últimas calificaciones del sitio ligado.
// Medir o cambiar algo lo hace el equipo desde Wyrd.
type Lang = 'en' | 'es';
type Score = { perf: number | null; a11y: number | null; best: number | null; seo: number | null; measuredAt: string };
type Scores = { linked: boolean; mobile: Score | null; desktop: Score | null };

const t = {
  title: { en: 'Analytics', es: 'Analíticas' },
  visits: { en: 'Visits to your site', es: 'Visitas a tu sitio' },
  pending: { en: 'There are no visits to show yet. They will appear here once your site is published and people start visiting it.', es: 'Aún no hay visitas que mostrar. Aparecerán aquí cuando tu sitio esté publicado y empiece a recibir visitas.' },
  scores: { en: 'Site scores (out of 100)', es: 'Calificaciones del sitio (de 100)' },
  noScores: { en: 'Your site has not been measured yet. The team will measure it after publishing.', es: 'Tu sitio aún no se ha medido. El equipo lo mide después de publicarlo.' },
  mobile: { en: 'Phone', es: 'Celular' },
  desktop: { en: 'Computer', es: 'Computadora' },
  perf: { en: 'Speed', es: 'Velocidad' },
  a11y: { en: 'Accessibility', es: 'Accesibilidad' },
  best: { en: 'Good practices', es: 'Buenas prácticas' },
  seo: { en: 'Google (SEO)', es: 'Google (SEO)' },
  measured: { en: 'Measured', es: 'Medido' },
  error: { en: 'Could not load the analytics.', es: 'No se pudieron cargar las analíticas.' },
  days: { en: 'days', es: 'días' },
};
const RANGES = [7, 30, 90] as const;
const day = (msAgo: number) => new Date(Date.now() - msAgo).toISOString().slice(0, 10);
const tone = (n: number | null) => (n == null ? 'text-muted-foreground' : n >= 90 ? 'text-emerald-500' : n >= 50 ? 'text-amber-500' : 'text-[#D62828]');

export function ClientAnalytics({ groupId, lang }: { groupId: string; lang: Lang }) {
  const [days, setDays] = useState<(typeof RANGES)[number]>(30);
  const [scores, setScores] = useState<Scores | null | 'error'>(null);
  const range = { start: day((days - 1) * 86_400_000), end: day(0) };

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const { Authorization } = await SupabaseService.getInstance().getAuthHeader();
        const res = await fetch(`/api/client/groups/${groupId}/scores`, { headers: { Authorization } });
        if (!res.ok) throw new Error(String(res.status));
        const j = await res.json() as Scores;
        if (live) setScores(j);
      } catch { if (live) setScores('error'); }
    })();
    return () => { live = false; };
  }, [groupId]);

  const card = (label: string, s: Score | null) => s && (
    <div className="border border-border rounded-xl px-3 py-2 space-y-1">
      <p className="text-xs font-medium text-foreground">{label}</p>
      <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 text-xs">
        {(['perf', 'a11y', 'best', 'seo'] as const).map((k) => (
          <span key={k} className="flex justify-between gap-2 text-muted-foreground">{t[k][lang]} <b className={tone(s[k])}>{s[k] ?? '—'}</b></span>
        ))}
      </div>
      <p className="text-[11px] text-muted-foreground">{t.measured[lang]}: {new Date(s.measuredAt).toLocaleDateString(lang, { day: 'numeric', month: 'short', year: 'numeric' })}</p>
    </div>
  );

  return (
    <div className="space-y-3">
      <h3 className="text-sm font-semibold text-foreground">{t.title[lang]}</h3>
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-xs text-muted-foreground mr-auto">{t.visits[lang]}</p>
          {RANGES.map((n) => (
            <Button key={n} size="sm" variant={n === days ? 'default' : 'outline'} onClick={() => setDays(n)}>{n} {t.days[lang]}</Button>
          ))}
        </div>
        <StaticVisitsPanel projectId={groupId} endpoint={`/api/client/groups/${groupId}/visits`} pendingText={t.pending[lang]} dateRange={range} />
      </div>
      <div className="space-y-2">
        <p className="text-xs text-muted-foreground">{t.scores[lang]}</p>
        {scores === null ? <Skeleton lines={2} /> : scores === 'error' ? <EmptyNote>{t.error[lang]}</EmptyNote>
          : !scores.mobile && !scores.desktop ? <EmptyNote>{t.noScores[lang]}</EmptyNote>
          : <div className="grid gap-2 sm:grid-cols-2">{card(t.mobile[lang], scores.mobile)}{card(t.desktop[lang], scores.desktop)}</div>}
      </div>
    </div>
  );
}
