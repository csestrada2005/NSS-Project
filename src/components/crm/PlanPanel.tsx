import { useCallback, useEffect, useState } from 'react';
import { Checkbox } from '@/components/ui/Checkbox';
import { DatePicker } from '@/components/ui/DatePicker';
import { useCachedState } from '@/utils/dataCache';
import { Skeleton } from '@/components/ui/Skeleton';
import { toast } from 'sonner';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/Select';
import { InlineEdit } from '@/components/crm/InlineEdit';
import {
  getPlan, setPlanItem, setPlanStart, addPlanEntry, deletePlanEntry, updatePlanEntry,
  type PlanComponent, type PlanItem, type PlanStatus, type PlanView,
} from '@/services/data/supabaseData';

type Lang = 'en' | 'es';

const t = {
  title: { en: 'Client plan', es: 'Plan del cliente' },
  month: { en: 'Month', es: 'Mes' },
  startsOn: { en: 'Started on', es: 'Arrancó el' },
  notIncluded: { en: 'Not included', es: 'No incluido' },
  included: { en: 'Included', es: 'Incluido' },
  openProject: { en: 'Open project', es: 'Abrir proyecto' },
  delivered: { en: 'Mark delivered', es: 'Marcar entregado' },
  reopen: { en: 'Reopen', es: 'Reabrir' },
  provider: { en: 'Provider (internal)', es: 'Proveedor (interno)' },
  detail: { en: 'Note the client sees', es: 'Nota que ve el cliente' },
  detailHint: { en: 'e.g. Agreed ad budget: $500 USD a month, paid by the client.', es: 'Ej. Inversión acordada: $500 USD al mes, la paga el cliente.' },
  status: { en: 'Status', es: 'Estado' },
  save: { en: 'Save', es: 'Guardar' },
  saved: { en: 'Saved.', es: 'Guardado.' },
  error: { en: 'Could not save. Try again.', es: 'No se pudo guardar. Intenta de nuevo.' },
  hoursMonth: { en: 'Hours this month', es: 'Horas este mes' },
  of: { en: 'of', es: 'de' },
  over: { en: 'Over the 8-hour bag: extra hours are charged $800 MXN + VAT per 4-hour block.', es: 'Se pasó de la bolsa de 8 horas: la hora extra es $800 MXN + IVA, en bloques de 4 horas.' },
  hours: { en: 'Hours', es: 'Horas' },
  what: { en: 'What was done (internal)', es: 'Qué se hizo (interno)' },
  logHours: { en: 'Log hours', es: 'Registrar horas' },
  logSession: { en: 'Log session', es: 'Registrar sesión' },
  logMeeting: { en: 'Log meeting', es: 'Registrar junta' },
  date: { en: 'Date', es: 'Fecha' },
  note: { en: 'Note (internal)', es: 'Nota (interna)' },
  none: { en: 'Nothing logged yet.', es: 'Aún no hay registros.' },
  sessions: { en: 'Sessions held', es: 'Sesiones realizadas' },
  meetings: { en: 'Meetings held', es: 'Juntas realizadas' },
  remove: { en: 'Remove', es: 'Quitar' },
  editEntry: { en: 'Edit', es: 'Editar' },
  clientHours: { en: 'Hours used this month', es: 'Horas usadas este mes' },
};

export const PLAN_NAME: Record<PlanComponent | "reporte", Record<Lang, string>> = {
  web: { en: 'Website', es: 'Página web' },
  sistema: { en: 'NEBU system with AI', es: 'Sistema NEBU con IA' },
  anuncios: { en: 'Ads', es: 'Anuncios' },
  mejoras: { en: 'Tech improvements', es: 'Mejoras tecnológicas' },
  capacitacion: { en: 'AI training', es: 'Capacitación en IA' },
  reporte: { en: 'Monthly report and meeting', es: 'Reporte y junta mensual' },
};

export const STATE_LABEL: Record<string, Record<Lang, string>> = {
  por_iniciar: { en: 'To start', es: 'Por iniciar' },
  en_forge: { en: 'In Forge', es: 'En Forge' },
  publicado: { en: 'Published', es: 'Publicado' },
  listo: { en: 'Done', es: 'Listo' },
  pendiente: { en: 'Pending', es: 'Pendiente' },
  en_curso: { en: 'In progress', es: 'En curso' },
};
const STATE_CLASS: Record<string, string> = {
  por_iniciar: 'bg-muted text-muted-foreground', pendiente: 'bg-muted text-muted-foreground',
  en_forge: 'bg-amber-500/15 text-amber-600', en_curso: 'bg-amber-500/15 text-amber-600',
  publicado: 'bg-sky-500/15 text-sky-600', listo: 'bg-emerald-500/15 text-emerald-600',
};
export const stateClass = (s: string) => STATE_CLASS[s] ?? STATE_CLASS.pendiente;

const ORDER: PlanComponent[] = ['web', 'sistema', 'anuncios', 'mejoras', 'capacitacion'];
const today = () => new Date().toISOString().slice(0, 10);
const day = (iso: string, lang: Lang) => new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString(lang === 'es' ? 'es-MX' : 'en-US', { day: 'numeric', month: 'short', year: 'numeric' });

/**
 * El panel del plan de UN proyecto. Lo usan el admin y el vendedor (pantalla «Plan de clientes»), el dev (en su tarjeta) y el cliente
 * (en su portal). Qué ve y qué puede tocar cada quien lo decide la BASE (plan.access); aquí sólo se dibuja lo que llega.
 */
export const PlanPanel = ({ groupId, lang, defaultOpen = true, onOpenProject }: { groupId: string; lang: Lang; defaultOpen?: boolean; onOpenProject?: (projectId: string) => void }) => {
  const [plan, setPlan] = useCachedState<PlanView | null | undefined>(`crm:plan:${groupId}`, undefined);   // undefined = cargando
  const [open, setOpen] = useState(defaultOpen);
  const load = useCallback(() => getPlan(groupId).then(setPlan), [groupId, setPlan]);
  useEffect(() => { load(); }, [load]);

  if (plan === undefined) return <Skeleton lines={2} />;
  if (!plan) return null;
  const isAdmin = plan.access === 'admin';
  const isClient = plan.access === 'client';
  const canLogHours = isAdmin || plan.access === 'dev';
  const run = async (ok: Promise<boolean>) => { const done = await ok; if (done) { toast.success(t.saved[lang]); await load(); } else toast.error(t.error[lang]); return done; };
  const byComponent = new Map(plan.items.map((i) => [i.component, i]));

  return (
    <div className="rounded-lg border border-border bg-background">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left">
        <span className="flex items-center gap-1.5 text-sm font-semibold text-foreground">{open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}{t.title[lang]}</span>
        <span className="text-xs text-muted-foreground">{t.month[lang]} {plan.month}</span>
      </button>
      {open && (
        <div className="space-y-2 border-t border-border p-3">
          {isAdmin && <StartDate plan={plan} lang={lang} onSave={(d) => run(setPlanStart(groupId, d))} />}
          {ORDER.map((c) => {
            const item = byComponent.get(c);
            return item ? (
              <ItemRow key={c} item={item} plan={plan} lang={lang} isAdmin={isAdmin} isClient={isClient} onOpenProject={onOpenProject}
                onSave={(v) => run(setPlanItem(groupId, c, v))} />
            ) : null;
          })}
          {item2(plan, 'mejoras') && (
            <Hours plan={plan} lang={lang} canLog={canLogHours} isAdmin={isAdmin} isClient={isClient} onAdd={(d, h, n) => run(addPlanEntry(groupId, 'mejoras', d, h, n))} onRemove={(id) => run(deletePlanEntry(id))} onEdit={(id, d, h, n) => run(updatePlanEntry(id, d, h, n))} />
          )}
          {item2(plan, 'capacitacion') && (
            <Log plan={plan} lang={lang} component="capacitacion" title={t.sessions[lang]} action={t.logSession[lang]} canLog={isAdmin} isAdmin={isAdmin}
              onAdd={(d, n) => run(addPlanEntry(groupId, 'capacitacion', d, null, n))} onRemove={(id) => run(deletePlanEntry(id))} onEdit={(id, d, h, n) => run(updatePlanEntry(id, d, h, n))} />
          )}
          <div className="rounded-md border border-border p-2.5">
            <p className="text-sm font-medium text-foreground">{PLAN_NAME.reporte[lang]}</p>
            <Log plan={plan} lang={lang} component="reporte" title={t.meetings[lang]} action={t.logMeeting[lang]} canLog={isAdmin} isAdmin={isAdmin}
              onAdd={(d, n) => run(addPlanEntry(groupId, 'reporte', d, null, n))} onRemove={(id) => run(deletePlanEntry(id))} onEdit={(id, d, h, n) => run(updatePlanEntry(id, d, h, n))} />
          </div>
        </div>
      )}
    </div>
  );
};

/** Si la nota es sólo una cantidad («5000», «$5,000»), el cliente lee «$5,000 de inversión». */
const investText = (detail: string, lang: Lang) => {
  const m = detail.trim().match(/^\$?\s*(\d[\d,]*(?:\.\d+)?)$/);
  return m ? `$${m[1]} ${lang === 'es' ? 'de inversión' : 'invested'}` : detail;
};

const item2 = (plan: PlanView, c: PlanComponent): PlanItem | undefined => plan.items.find((i) => i.component === c && i.included);

const StartDate = ({ plan, lang, onSave }: { plan: PlanView; lang: Lang; onSave: (d: string) => Promise<boolean> }) => {
  const [d, setD] = useState(plan.start_date);
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      <label htmlFor="plan-start">{t.startsOn[lang]}</label>
      <DatePicker id="plan-start" lang={lang} value={d} onChange={(e) => setD(e.target.value)} className="w-44" />
      {d !== plan.start_date && d && <Button size="sm" variant="outline" onClick={() => onSave(d)}>{t.save[lang]}</Button>}
    </div>
  );
};

const ItemRow = ({ item, plan, lang, isAdmin, isClient, onOpenProject, onSave }: {
  item: PlanItem; plan: PlanView; lang: Lang; isAdmin: boolean; isClient: boolean; onOpenProject?: (id: string) => void;
  onSave: (v: { included: boolean; status: PlanStatus; provider: string; detail: string }) => Promise<boolean>;
}) => {
  const [provider, setProvider] = useState(item.provider ?? '');
  const [detail, setDetail] = useState(item.detail ?? '');
  const [status, setStatus] = useState<PlanStatus>(item.status);
  const auto = item.component === 'web' || item.component === 'sistema';
  const base = { included: item.included, status: item.status, provider: item.provider ?? '', detail: item.detail ?? '' };
  return (
    <div className={`rounded-md border border-border p-2.5 space-y-2 ${item.included ? '' : 'opacity-60'}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium text-foreground">{PLAN_NAME[item.component][lang]}</p>
        <div className="flex items-center gap-2">
          {item.included
            ? <span className={`rounded-full px-2 py-0.5 text-xs ${stateClass(item.state)}`}>{auto && item.state === 'listo' ? (lang === 'es' ? 'Entregado' : 'Delivered') : STATE_LABEL[item.state]?.[lang] ?? item.state}</span>
            : <span className="text-xs text-muted-foreground">{t.notIncluded[lang]}</span>}
          {isAdmin && (
            <Checkbox aria-label={`${t.included[lang]} ${PLAN_NAME[item.component][lang]}`} checked={item.included} onChange={(e) => onSave({ ...base, included: e.target.checked })} className="text-foreground">{t.included[lang]}</Checkbox>
          )}
        </div>
      </div>
      {item.included && item.detail && !isAdmin && <p className="text-xs text-muted-foreground">{investText(item.detail, lang)}</p>}
      {item.included && auto && plan.forge_project_id && onOpenProject && !isClient && (
        <Button size="sm" variant="outline" onClick={() => onOpenProject(plan.forge_project_id as string)}>{t.openProject[lang]}</Button>
      )}
      {item.included && auto && isAdmin && (
        <Button size="sm" variant={item.status === 'listo' ? 'outline' : 'default'} onClick={() => onSave({ ...base, status: item.status === 'listo' ? 'pendiente' : 'listo' })}>{item.status === 'listo' ? t.reopen[lang] : t.delivered[lang]}</Button>
      )}
      {item.included && item.component === 'anuncios' && isAdmin && (
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="space-y-1"><label className="text-xs text-muted-foreground" htmlFor="plan-prov">{t.provider[lang]}</label><Input id="plan-prov" value={provider} onChange={(e) => setProvider(e.target.value)} maxLength={200} /></div>
          <div className="space-y-1"><label className="text-xs text-muted-foreground" htmlFor="plan-status">{t.status[lang]}</label>
            <Select value={status} onChange={(e) => setStatus(e.target.value as PlanStatus)} aria-label={t.status[lang]} className="h-10 w-full rounded-md border border-border bg-background px-2 text-sm text-foreground">
              {(['pendiente', 'en_curso', 'listo'] as const).map((s) => <option key={s} value={s}>{STATE_LABEL[s][lang]}</option>)}
            </Select></div>
          <div className="space-y-1 sm:col-span-2"><label className="text-xs text-muted-foreground" htmlFor="plan-detail">{t.detail[lang]}</label><Input id="plan-detail" value={detail} onChange={(e) => setDetail(e.target.value)} maxLength={500} placeholder={t.detailHint[lang]} /></div>
          <div className="sm:col-span-2"><Button size="sm" onClick={() => onSave({ ...base, status, provider, detail })}>{t.save[lang]}</Button></div>
        </div>
      )}
      {item.included && item.component === 'anuncios' && !isAdmin && !isClient && item.provider && <p className="text-xs text-muted-foreground">{t.provider[lang]}: {item.provider}</p>}
    </div>
  );
};

const Hours = ({ plan, lang, canLog, isAdmin, isClient, onAdd, onRemove, onEdit }: {
  plan: PlanView; lang: Lang; canLog: boolean; isAdmin: boolean; isClient: boolean;
  onAdd: (date: string, hours: number, note: string) => Promise<boolean>; onRemove: (id: string) => Promise<boolean>;
  onEdit: (id: string, date: string, hours: number | null, note: string) => Promise<boolean>;
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [h, setH] = useState('');
  const [n, setN] = useState('');
  const used = Number(plan.hours_month);
  const entries = plan.entries.filter((e) => e.component === 'mejoras');
  const hours = Number(h);
  const add = async () => { if (await onAdd(today(), hours, n)) { setH(''); setN(''); } };
  return (
    <div className="rounded-md border border-border p-2.5 space-y-2">
      <p className="text-sm text-foreground">{isClient ? t.clientHours[lang] : t.hoursMonth[lang]}: <b>{used}</b> {t.of[lang]} {plan.hours_bag}</p>
      {used > plan.hours_bag && !isClient && <p className="text-xs text-amber-600">{t.over[lang]}</p>}
      {canLog && (
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1"><label className="text-xs text-muted-foreground" htmlFor="plan-hours">{t.hours[lang]}</label><Input id="plan-hours" type="number" step="0.5" min="0" value={h} onChange={(e) => setH(e.target.value)} className="h-9 w-24" /></div>
          <div className="min-w-[10rem] flex-1 space-y-1"><label className="text-xs text-muted-foreground" htmlFor="plan-hours-note">{t.what[lang]}</label><Input id="plan-hours-note" value={n} onChange={(e) => setN(e.target.value)} maxLength={500} /></div>
          <Button size="sm" disabled={!(hours > 0)} onClick={add}>{t.logHours[lang]}</Button>
        </div>
      )}
      {!isClient && (entries.length === 0 ? <p className="text-xs text-muted-foreground">{t.none[lang]}</p> : (
        <ul className="space-y-1">
          {entries.slice(0, 10).map((e) => editingId === e.id ? (
            <li key={e.id}><InlineEdit lang={lang} fields={[{ key: 'date', label: t.date[lang], type: 'date' }, { key: 'hours', label: t.hours[lang], type: 'number' }, { key: 'note', label: t.what[lang], optional: true, max: 500 }]} values={{ date: e.on_date.slice(0, 10), hours: String(e.hours ?? ''), note: e.note ?? '' }} onSave={(v) => onEdit(e.id as string, v.date, Number(v.hours) > 0 ? Number(v.hours) : null, v.note)} onCancel={() => setEditingId(null)} /></li>
          ) : (
            <li key={e.id} className="flex items-center justify-between gap-2 text-xs text-foreground">
              <span>{day(e.on_date, lang)} · {e.hours} h{e.note ? ` · ${e.note}` : ''}</span>
              {e.id && (isAdmin || e.mine) && <span className="flex gap-1"><Button size="sm" variant="outline" onClick={() => setEditingId(e.id as string)}>{t.editEntry[lang]}</Button><Button size="sm" variant="outline" onClick={() => onRemove(e.id as string)}>{t.remove[lang]}</Button></span>}
            </li>
          ))}
        </ul>
      ))}
    </div>
  );
};

const Log = ({ plan, lang, component, title, action, canLog, isAdmin, onAdd, onRemove, onEdit }: {
  plan: PlanView; lang: Lang; component: 'capacitacion' | 'reporte'; title: string; action: string; canLog: boolean; isAdmin: boolean;
  onAdd: (date: string, note: string) => Promise<boolean>; onRemove: (id: string) => Promise<boolean>;
  onEdit: (id: string, date: string, hours: number | null, note: string) => Promise<boolean>;
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [d, setD] = useState(today());
  const [n, setN] = useState('');
  const entries = plan.entries.filter((e) => e.component === component);
  const add = async () => { if (await onAdd(d, n)) setN(''); };
  return (
    <div className={`space-y-2 ${component === 'capacitacion' ? 'rounded-md border border-border p-2.5' : ''}`}>
      {component === 'capacitacion' && <p className="text-sm font-medium text-foreground">{PLAN_NAME.capacitacion[lang]}</p>}
      <p className="text-xs text-muted-foreground">{title}: {entries.length === 0 ? t.none[lang] : entries.length}</p>
      {entries.length > 0 && (
        <ul className="space-y-1">
          {entries.slice(0, 8).map((e, i) => e.id && editingId === e.id ? (
            <li key={e.id}><InlineEdit lang={lang} fields={[{ key: 'date', label: t.date[lang], type: 'date' }, { key: 'note', label: t.note[lang], optional: true, max: 500 }]} values={{ date: e.on_date.slice(0, 10), note: e.note ?? '' }} onSave={(v) => onEdit(e.id as string, v.date, null, v.note)} onCancel={() => setEditingId(null)} /></li>
          ) : (
            <li key={e.id ?? `${e.on_date}-${i}`} className="flex items-center justify-between gap-2 text-xs text-foreground">
              <span>{day(e.on_date, lang)}{e.note ? ` · ${e.note}` : ''}</span>
              {e.id && isAdmin && <span className="flex gap-1"><Button size="sm" variant="outline" onClick={() => setEditingId(e.id as string)}>{t.editEntry[lang]}</Button><Button size="sm" variant="outline" onClick={() => onRemove(e.id as string)}>{t.remove[lang]}</Button></span>}
            </li>
          ))}
        </ul>
      )}
      {canLog && (
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1"><label className="text-xs text-muted-foreground" htmlFor={`plan-${component}-date`}>{t.date[lang]}</label><DatePicker id={`plan-${component}-date`} lang={lang} value={d} onChange={(e) => setD(e.target.value)} className="w-44" /></div>
          <div className="min-w-[10rem] flex-1 space-y-1"><label className="text-xs text-muted-foreground" htmlFor={`plan-${component}-note`}>{t.note[lang]}</label><Input id={`plan-${component}-note`} value={n} onChange={(e) => setN(e.target.value)} maxLength={500} /></div>
          <Button size="sm" variant="outline" disabled={!d} onClick={add}>{action}</Button>
        </div>
      )}
    </div>
  );
};
