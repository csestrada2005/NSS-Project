import { Select } from '@/components/ui/Select';
import { useEffect, useState, useCallback } from 'react';
import {
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { SupabaseService } from '@/services/SupabaseService';

const supabase = SupabaseService.getInstance().client;

// ── Helpers ───────────────────────────────────────────────────────────────────

const fmtCurrency = (amount: number): string =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(amount);

const MONTH_NAMES_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_NAMES_ES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

const fmtDate = (iso: string): string => {
  if (!iso) return '—';
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' });
};

const OPEN_STAGES = ['prospecting', 'qualification', 'proposal', 'negotiation'];

// ── Types ─────────────────────────────────────────────────────────────────────

type Stage = 'prospecting' | 'qualification' | 'proposal' | 'negotiation' | 'closed_won' | 'closed_lost';

interface Deal {
  id: string;
  title: string;
  value: number;
  stage: Stage;
  probability: number;
  expected_close: string;
  contacts: { name: string } | null;
}

interface MonthData {
  month: number;
  target: number;
  actual: number;
}

interface ForecastData {
  deals: Deal[];
  months: MonthData[];
}

// ── Sub-components ─────────────────────────────────────────────────────────────

const SkeletonCard = () => (
  <div className="bg-neutral-800 rounded-xl p-5 animate-pulse">
    <div className="h-3 w-24 bg-neutral-700 rounded mb-3" />
    <div className="h-7 w-32 bg-neutral-700 rounded mb-2" />
    <div className="h-3 w-16 bg-neutral-700 rounded" />
  </div>
);

const SkeletonChart = () => (
  <div className="bg-neutral-800 rounded-xl p-5 animate-pulse">
    <div className="h-4 w-40 bg-neutral-700 rounded mb-4" />
    <div className="h-48 bg-neutral-700 rounded" />
  </div>
);

// ── Labels ────────────────────────────────────────────────────────────────────

const labels = {
  title: { en: 'Revenue Forecast', es: 'Pronóstico de Ingresos' },
  yearSelector: { en: 'Year', es: 'Año' },
  weightedPipeline: { en: 'Weighted Pipeline', es: 'Pipeline Ponderado' },
  chartTitle: { en: 'Revenue vs Target', es: 'Ingresos vs Objetivo' },
  actual: { en: 'Actual', es: 'Real' },
  target: { en: 'Target', es: 'Objetivo' },
  dealsTitle: { en: 'Pipeline Deals', es: 'Negocios en Pipeline' },
  colTitle: { en: 'Title', es: 'Título' },
  colContact: { en: 'Contact', es: 'Contacto' },
  colValue: { en: 'Value', es: 'Valor' },
  colStage: { en: 'Stage', es: 'Etapa' },
  colProbability: { en: 'Probability', es: 'Probabilidad' },
  colExpectedClose: { en: 'Expected Close', es: 'Cierre Esperado' },
  noDeals: { en: 'No deals in pipeline.', es: 'Sin negocios en pipeline.' },
  openDealsOnly: { en: 'Open deals only (excl. closed)', es: 'Solo negocios abiertos (excl. cerrados)' },
};

// ── Badge helpers ─────────────────────────────────────────────────────────────

const stageBadgeClass: Record<Stage, string> = {
  prospecting: 'bg-neutral-500/10 text-neutral-400 border-neutral-500/20',
  qualification: 'bg-neutral-500/10 text-neutral-500 border-neutral-500/20',
  proposal: 'bg-amber-500/10 text-amber-500 border-amber-500/20',
  negotiation: 'bg-neutral-500/10 text-neutral-500 border-neutral-500/20',
  closed_won: 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20',
  closed_lost: 'bg-red-500/10 text-red-500 border-red-500/20',
};

const stageBadgeLabel: Record<Stage, { en: string; es: string }> = {
  prospecting: { en: 'Prospecting', es: 'Prospección' },
  qualification: { en: 'Qualification', es: 'Calificación' },
  proposal: { en: 'Proposal', es: 'Propuesta' },
  negotiation: { en: 'Negotiation', es: 'Negociación' },
  closed_won: { en: 'Closed Won', es: 'Cerrado Ganado' },
  closed_lost: { en: 'Closed Lost', es: 'Cerrado Perdido' },
};

// ── Main Component ─────────────────────────────────────────────────────────────

const Forecast = () => {
  const { user, loading: authLoading } = useAuth();
  const { lang } = useLanguage();

  const currentYear = new Date().getFullYear();
  const [year, setYear] = useState(currentYear);
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<ForecastData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const l = (key: keyof typeof labels) => labels[key][lang];

  const loadData = useCallback(
    async (selectedYear: number) => {
      if (!user) return;
      setError(null);
      setLoading(true);
      try {
        const { data: { session } } = await supabase.auth.getSession();

        const { data: result, error: fnError } = await supabase.functions.invoke('forecast-data', {
          body: { user_id: user.id, year: selectedYear },
          headers: {
            Authorization: `Bearer ${session?.access_token}`
          }
        });
        if (fnError) throw fnError;
        setData(result as ForecastData);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to fetch forecast data';
        setError(msg);
      } finally {
        setLoading(false);
      }
    },
    [user]
  );

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      setError('User not authenticated');
      setLoading(false);
      return;
    }
    loadData(year);
  }, [user, authLoading, year, loadData]);

  const handleYearChange = (e: { target: { value: string } }) => {
    const y = Number(e.target.value);
    setYear(y);
    loadData(y);
  };

  // ── Derived values ──
  const weightedPipeline = data
    ? data.deals
        .filter((d) => OPEN_STAGES.includes(d.stage))
        .reduce((sum, d) => sum + (d.value * d.probability) / 100, 0)
    : 0;

  const monthNames = lang === 'es' ? MONTH_NAMES_ES : MONTH_NAMES_EN;

  const chartData = data
    ? data.months.map((m) => ({
        name: monthNames[m.month - 1],
        actual: m.actual,
        target: m.target,
      }))
    : [];

  const sortedDeals = data
    ? [...data.deals].sort((a, b) => {
        if (!a.expected_close) return 1;
        if (!b.expected_close) return -1;
        return a.expected_close.localeCompare(b.expected_close);
      })
    : [];

  const yearOptions = [currentYear - 2, currentYear - 1, currentYear, currentYear + 1, currentYear + 2];

  // ── Render ──
  if (error) {
    return (
      <div className="space-y-6">
        <div className="bg-red-900/40 border border-red-700 text-red-300 rounded-xl px-5 py-4 text-sm">
          <p className="font-semibold mb-1">Failed to load forecast data</p>
          <p>{error}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header bar */}
      <div className="bg-neutral-800 rounded-xl px-5 py-4 flex flex-col sm:flex-row sm:items-center gap-4">
        <div className="flex items-center gap-2 flex-1">
          <span className="text-neutral-400 text-sm font-medium">{l('title')}</span>
        </div>
        <div className="flex items-center gap-2">
          <label className="text-neutral-400 text-xs">{l('yearSelector')}:</label>
          <Select
            value={String(year)}
            onChange={handleYearChange}
            className="bg-neutral-700 text-neutral-200 text-xs rounded-lg px-3 py-1.5 border border-neutral-600 focus:outline-none focus:border-emerald-500"
          >
            {yearOptions.map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </Select>
        </div>
      </div>

      {/* Loading skeletons */}
      {loading && (
        <>
          <SkeletonCard />
          <SkeletonChart />
          <SkeletonChart />
        </>
      )}

      {!loading && data && (
        <>
          {/* Weighted Pipeline KPI */}
          <div className="bg-neutral-800 rounded-xl p-5">
            <p className="text-xs font-medium text-neutral-400 uppercase tracking-wide mb-1">
              {l('weightedPipeline')}
            </p>
            <p className="text-2xl font-bold text-emerald-400">{fmtCurrency(weightedPipeline)}</p>
            <p className="text-xs text-neutral-500 mt-1">{l('openDealsOnly')}</p>
          </div>

          {/* Revenue Chart */}
          <div className="bg-neutral-800 rounded-xl p-5">
            <p className="text-sm font-semibold text-neutral-200 mb-4">{l('chartTitle')}</p>
            <ResponsiveContainer width="100%" height={260}>
              <ComposedChart data={chartData} margin={{ top: 5, right: 10, left: -10, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#2A2A2A" />
                <XAxis
                  dataKey="name"
                  tick={{ fill: '#9A9A9A', fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  tick={{ fill: '#9A9A9A', fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v) => fmtCurrency(v)}
                />
                <Tooltip
                  contentStyle={{ background: '#1A1A1A', border: '1px solid #2A2A2A', borderRadius: 8, color: '#E8E8E8' }}
                  labelStyle={{ color: '#9A9A9A', marginBottom: 4 }}
                  formatter={(value: any) => fmtCurrency(value)}
                />
                <Legend wrapperStyle={{ fontSize: 12, color: '#9A9A9A', paddingTop: 8 }} />
                <Bar dataKey="actual" fill="#10b981" name={l('actual')} radius={[3, 3, 0, 0]} />
                <Line
                  type="monotone"
                  dataKey="target"
                  stroke="#f59e0b"
                  strokeWidth={2}
                  strokeDasharray="5 5"
                  dot={false}
                  name={l('target')}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          {/* Deals Table */}
          <div className="bg-neutral-800 rounded-xl p-5">
            <p className="text-sm font-semibold text-neutral-200 mb-4">{l('dealsTitle')}</p>
            {sortedDeals.length === 0 ? (
              <p className="text-neutral-500 text-sm text-center py-8">{l('noDeals')}</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow className="border-neutral-700 hover:bg-transparent">
                    <TableHead className="text-neutral-400 text-xs">{l('colTitle')}</TableHead>
                    <TableHead className="text-neutral-400 text-xs">{l('colContact')}</TableHead>
                    <TableHead className="text-neutral-400 text-xs">{l('colValue')}</TableHead>
                    <TableHead className="text-neutral-400 text-xs">{l('colStage')}</TableHead>
                    <TableHead className="text-neutral-400 text-xs">{l('colProbability')}</TableHead>
                    <TableHead className="text-neutral-400 text-xs">{l('colExpectedClose')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sortedDeals.map((deal) => (
                    <TableRow key={deal.id} className="border-neutral-700 hover:bg-neutral-700/30">
                      <TableCell className="text-neutral-200 text-sm font-medium">{deal.title}</TableCell>
                      <TableCell className="text-neutral-400 text-sm">
                        {deal.contacts?.name ?? '—'}
                      </TableCell>
                      <TableCell className="text-neutral-200 text-sm font-semibold">
                        {fmtCurrency(deal.value)}
                      </TableCell>
                      <TableCell>
                        <Badge className={`text-xs border ${stageBadgeClass[deal.stage]}`}>
                          {stageBadgeLabel[deal.stage][lang]}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-neutral-400 text-sm">{deal.probability}%</TableCell>
                      <TableCell className="text-neutral-400 text-sm">
                        {deal.expected_close ? fmtDate(deal.expected_close) : '—'}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
        </>
      )}
    </div>
  );
};

export default Forecast;
