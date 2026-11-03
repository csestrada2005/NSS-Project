import { useCachedState } from '@/utils/dataCache';
import PageLoading from '@/components/brand/PageLoading';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLanguage } from '@/contexts/LanguageContext';
import { getPlanSummaries, type PlanSummary } from '@/services/data/supabaseData';
import { PlanPanel, STATE_LABEL, stateClass } from '@/components/crm/PlanPanel';

type Lang = 'en' | 'es';

const t = {
  title: { en: 'Client plans', es: 'Plan de clientes' },
  subtitle: { en: 'Every client project with its Plan NEBU pieces. The dots show where each piece stands; open one to see the detail.', es: 'Cada proyecto de cliente con las piezas de su Plan NEBU. Los puntos muestran en qué va cada pieza; abre uno para ver el detalle.' },
  empty: { en: 'No client projects yet. One appears when a deal is won.', es: 'Aún no hay proyectos de clientes. Aparece uno cuando se gana un deal.' },
  loadFail: { en: 'Could not load the plans.', es: 'No se pudieron cargar los planes.' },
  month: { en: 'Month', es: 'Mes' },
  notIncluded: { en: 'Not included', es: 'No incluido' },
};
const SHORT: Record<string, Record<Lang, string>> = {
  web: { en: 'Web', es: 'Web' }, sistema: { en: 'System', es: 'Sistema' }, anuncios: { en: 'Ads', es: 'Anuncios' },
  mejoras: { en: 'Improv.', es: 'Mejoras' }, capacitacion: { en: 'Training', es: 'Capac.' },
};

const PlansPage = () => {
  const { lang } = useLanguage();
  const navigate = useNavigate();
  const [rows, setRows] = useCachedState<PlanSummary[] | null>('plans:list', null);
  const [failed, setFailed] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => { getPlanSummaries().then((r) => (r === null ? setFailed(true) : (setFailed(false), setRows(r)))); }, []);

  if (failed && !rows) return <p className="text-sm text-muted-foreground py-10 text-center">{t.loadFail[lang]}</p>;
  if (!rows) return <PageLoading />;

  return (
    <div className="space-y-5 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold text-foreground">{t.title[lang]}</h1>
        <p className="text-sm text-muted-foreground mt-1">{t.subtitle[lang]}</p>
      </div>
      {rows.length === 0 ? <p className="text-sm text-muted-foreground py-10 text-center">{t.empty[lang]}</p> : (
        <div className="space-y-3">
          {rows.map((r) => (
            <div key={r.group_id} className="rounded-lg border border-border bg-card p-3 space-y-3">
              <button type="button" aria-expanded={openId === r.group_id} onClick={() => setOpenId(openId === r.group_id ? null : r.group_id)} className="flex w-full flex-wrap items-center justify-between gap-3 text-left">
                <span className="min-w-0">
                  <span className="block font-semibold text-foreground truncate">{r.name}</span>
                  <span className="block text-xs text-muted-foreground">{t.month[lang]} {r.month}</span>
                </span>
                <span className="flex flex-wrap items-center gap-1.5">
                  {r.items.map((i) => (
                    <span key={i.component} title={`${SHORT[i.component][lang]}: ${i.included ? STATE_LABEL[i.state]?.[lang] ?? i.state : t.notIncluded[lang]}`}
                      className={`rounded-full px-2 py-0.5 text-[11px] ${i.included ? stateClass(i.state) : 'border border-dashed border-border text-muted-foreground/60'}`}>
                      {SHORT[i.component][lang]}
                    </span>
                  ))}
                </span>
              </button>
              {openId === r.group_id && <PlanPanel groupId={r.group_id} lang={lang} onOpenProject={(id) => navigate(`/studio/${id}`)} />}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default PlansPage;
