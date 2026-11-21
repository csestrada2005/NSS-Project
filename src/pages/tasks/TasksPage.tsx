import { useCachedState } from '@/utils/dataCache';
import { DatePicker } from '@/components/ui/DatePicker';
import { Select } from '@/components/ui/Select';
import PageLoading from '@/components/brand/PageLoading';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Pagination from '@/components/Pagination';
import { toast } from 'sonner';
import { CalendarClock, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import { AdminService, type TeamProfile } from '@/services/AdminService';
import { getTasksPage, TASKS_PAGE_SIZE, type TasksPage as TasksPageData, createTask, updateTask, deleteTask } from '@/services/data/supabaseData';
import { daysLeft, sortTasks, type CrmTask, type TaskStatus } from '@/utils/tasks';

type Lang = 'en' | 'es';
type Tab = 'mine' | 'all';

const STATUSES: TaskStatus[] = ['pendiente', 'en_curso', 'hecha'];
const statusLabel: Record<string, Record<Lang, string>> = {
  pendiente: { en: 'To do', es: 'Pendiente' },
  en_curso: { en: 'In progress', es: 'En curso' },
  hecha: { en: 'Done', es: 'Hecha' },
};

const t = {
  title: { en: 'Tasks', es: 'Pendientes' },
  subtitle: { en: 'Write down what you need to do. Admins can also send you tasks.', es: 'Anota lo que tienes que hacer. Los admins también pueden mandarte tareas.' },
  mine: { en: 'My tasks', es: 'Mis pendientes' },
  all: { en: 'Everyone', es: 'Todos' },
  add: { en: 'Add task', es: 'Agregar tarea' },
  titleField: { en: 'What needs to be done?', es: '¿Qué hay que hacer?' },
  detail: { en: 'Details (optional)', es: 'Detalle (opcional)' },
  due: { en: 'Due date (optional)', es: 'Fecha límite (opcional)' },
  assignTo: { en: 'Assign to', es: 'Asignar a' },
  me: { en: 'Me', es: 'Yo' },
  empty: { en: 'Nothing pending. Add a task above.', es: 'Nada pendiente. Agrega una tarea arriba.' },
  fromAdmin: { en: 'Sent by an admin', es: 'Enviada por un admin' },
  overdue: { en: 'overdue', es: 'vencida' },
  today: { en: 'today', es: 'hoy' },
  inDays: { en: 'in', es: 'en' },
  daysAgo: { en: 'd', es: 'd' },
  titleRequired: { en: 'Write what needs to be done.', es: 'Escribe qué hay que hacer.' },
  error: { en: 'Something went wrong. Try again.', es: 'Algo salió mal. Intenta de nuevo.' },
  remove: { en: 'Delete', es: 'Borrar' },
  search: { en: 'Search by title or details', es: 'Buscar por título o detalle' },
  noMatches: { en: 'No tasks match your search.', es: 'Ningún pendiente coincide con la búsqueda.' },
  loadFail: { en: 'Could not load your tasks.', es: 'No se pudieron cargar tus tareas.' },
};

const TasksPage = () => {
  const { lang } = useLanguage();
  const { user, profile } = useAuth();
  const isAdmin = profile?.role === 'admin';
  const [tab, setTab] = useState<Tab>('mine');
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [dq, setDq] = useState(''); // la búsqueda ya con la espera de 300 ms
  const lastQ = useRef('');
  const seq = useRef(0);
  const everLoaded = useRef(false);
  const [fetching, setFetching] = useState(false);
  const [data, setTasks] = useCachedState<TasksPageData | null>(`tasks:${tab}:${page}:${dq}`, null);
  const tasks = data?.rows ?? null;
  const [team, setTeam] = useState<TeamProfile[]>([]);
  const [failed, setFailed] = useState(false);

  // Fuera del admin, y en su pestaña «Mis pendientes», solo las asignadas a quien mira; «Todos» (admin) sin filtro.
  const assignedTo = !isAdmin || tab === 'mine' ? user?.id : undefined;

  const load = useCallback(async () => {
    if (!user) return;
    const mySeq = ++seq.current; // si cambió pestaña, página o búsqueda mientras tanto, esta respuesta ya no vale
    const res = await getTasksPage({ page, search: dq, assignedTo });
    if (mySeq !== seq.current) return;
    setFetching(false);
    if (res === null) return void setFailed(true);
    setFailed(false);
    const last = Math.max(1, Math.ceil(res.total / TASKS_PAGE_SIZE));
    if (page > last) setPage(last); // la página se quedó vacía (borraste la última): retrocede
    else { everLoaded.current = true; setTasks(res); }
  }, [user, page, dq, assignedTo]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setFetching(true); }, [tab, page, dq]);
  // Espera de 300 ms al teclear; una búsqueda nueva vuelve a la página 1.
  useEffect(() => {
    const id = setTimeout(() => {
      const v = search.trim();
      if (v === lastQ.current) return;
      lastQ.current = v;
      setDq(v);
      setPage(1);
    }, 300);
    return () => clearTimeout(id);
  }, [search]);
  useEffect(() => { if (isAdmin) AdminService.getTeam().then(setTeam).catch(() => setTeam([])); }, [isAdmin]);

  const nameOf = useCallback((id: string) => {
    if (id === user?.id) return t.me[lang];
    const p = team.find((x) => x.id === id);
    return p?.full_name || p?.email || '—';
  }, [team, user, lang]);

  const visible = useMemo(() => sortTasks(tasks ?? []), [tasks]);

  const setStatus = async (task: CrmTask, status: TaskStatus) => {
    setTasks((prev) => prev && { ...prev, rows: prev.rows.map((x) => (x.id === task.id ? { ...x, status, done_at: status === 'hecha' ? new Date().toISOString() : null } : x)) });
    if (!(await updateTask(task.id, { status, done_at: status === 'hecha' ? new Date().toISOString() : null }))) {
      toast.error(t.error[lang]);
      load();
    }
  };

  const remove = async (task: CrmTask) => {
    if (!(await deleteTask(task.id))) return void toast.error(t.error[lang]);
    setTasks((prev) => prev && { rows: prev.rows.filter((x) => x.id !== task.id), total: Math.max(0, prev.total - 1) });
    load();
  };

  if (failed) return <p className="text-sm text-muted-foreground py-10 text-center">{t.loadFail[lang]}</p>;
  if ((!tasks && !everLoaded.current) || !user) return <PageLoading />; // solo la primera carga; luego la lista cambia sin desmontar el buscador

  const dueLabel = (due: string | null) => {
    const d = daysLeft(due, new Date());
    if (d === null) return null;
    const text = d < 0 ? `${t.overdue[lang]} (${-d} ${t.daysAgo[lang]})` : d === 0 ? t.today[lang] : `${t.inDays[lang]} ${d} ${t.daysAgo[lang]}`;
    return { text, late: d < 0 };
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold text-foreground">{t.title[lang]}</h1>
        <p className="text-sm text-muted-foreground mt-1">{t.subtitle[lang]}</p>
      </div>

      <NewTask lang={lang} userId={user.id} team={isAdmin ? team : null} onCreated={load} />

      {isAdmin && (
        <div className="flex gap-1 border-b border-border">
          {(['mine', 'all'] as Tab[]).map((k) => (
            <button key={k} onClick={() => { setTab(k); setPage(1); }} className={`px-4 py-2 text-sm font-medium -mb-px border-b-2 transition-colors ${tab === k ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
              {t[k][lang]}
            </button>
          ))}
        </div>
      )}

      <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t.search[lang]} aria-label={t.search[lang]} className="max-w-md" />

      {visible.length === 0 && !fetching && <p className="text-sm text-muted-foreground py-8 text-center">{dq ? t.noMatches[lang] : t.empty[lang]}</p>}
      <div className="space-y-2">
        {visible.map((task) => {
          const due = dueLabel(task.due_date);
          const done = task.status === 'hecha';
          const canDelete = isAdmin || (task.created_by === user.id && task.assigned_to === user.id);
          return (
            <div key={task.id} className="rounded-lg border border-border bg-card p-3 space-y-2">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className={`font-medium text-foreground ${done ? 'line-through opacity-60' : ''}`}>{task.title}</p>
                  {task.detail && <p className="text-sm text-muted-foreground mt-0.5 whitespace-pre-wrap">{task.detail}</p>}
                  <p className="text-xs text-muted-foreground mt-1 flex flex-wrap gap-x-3">
                    {tab === 'all' && <span>{nameOf(task.assigned_to)}</span>}
                    {task.created_by !== user.id && task.assigned_to === user.id && <span>{t.fromAdmin[lang]}</span>}
                    {due && !done && <span className={`flex items-center gap-1 ${due.late ? 'text-red-500' : ''}`}><CalendarClock size={11} />{due.text}</span>}
                  </p>
                </div>
                {canDelete && (
                  <button onClick={() => remove(task)} aria-label={t.remove[lang]} title={t.remove[lang]} className="p-1 text-muted-foreground hover:text-red-500 shrink-0"><Trash2 size={15} /></button>
                )}
              </div>
              <div className="flex gap-1">
                {STATUSES.map((s) => (
                  <button key={s} onClick={() => s !== task.status && setStatus(task, s)} className={`px-2.5 py-1 rounded text-xs border transition-colors ${task.status === s ? 'bg-primary text-primary-foreground border-primary' : 'border-border text-muted-foreground hover:text-foreground'}`}>
                    {statusLabel[s][lang]}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <Pagination currentPage={page} totalPages={Math.ceil((data?.total ?? 0) / TASKS_PAGE_SIZE)} onPageChange={setPage} />
    </div>
  );
};

const NewTask = ({ lang, userId, team, onCreated }: { lang: Lang; userId: string; team: TeamProfile[] | null; onCreated: () => void }) => {
  const [title, setTitle] = useState('');
  const [detail, setDetail] = useState('');
  const [due, setDue] = useState('');
  const [assignee, setAssignee] = useState(userId);
  const [error, setError] = useState(false);
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    if (!title.trim()) return setError(true);
    setSaving(true);
    const ok = await createTask({ title: title.trim(), detail: detail.trim() || null, due_date: due || null, assigned_to: assignee, created_by: userId });
    setSaving(false);
    if (!ok) return void toast.error(t.error[lang]);
    setTitle(''); setDetail(''); setDue(''); setAssignee(userId); setError(false);
    onCreated();
  };

  return (
    <div className="rounded-lg border border-border bg-card p-4 space-y-3">
      <div className="space-y-1">
        <Input value={title} onChange={(e) => { setTitle(e.target.value); setError(false); }} placeholder={t.titleField[lang]} disabled={saving} className={error ? 'border-red-500' : ''} aria-label={t.titleField[lang]} />
        {error && <p className="text-xs text-red-500">{t.titleRequired[lang]}</p>}
      </div>
      <textarea value={detail} onChange={(e) => setDetail(e.target.value)} placeholder={t.detail[lang]} disabled={saving} rows={2} className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary" />
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <label className="text-xs text-muted-foreground">{t.due[lang]}</label>
          <DatePicker lang={lang} clearable value={due} onChange={(e) => setDue(e.target.value)} disabled={saving} className="w-44" />
        </div>
        {team && (
          <div className="space-y-1">
            <label className="text-xs text-muted-foreground">{t.assignTo[lang]}</label>
            <Select aria-label={t.assignTo[lang]} value={assignee} onChange={(e) => setAssignee(e.target.value)} disabled={saving} className="h-10 rounded-md border border-border bg-background px-2 text-sm text-foreground">
              <option value={userId}>{t.me[lang]}</option>
              {team.filter((p) => p.id !== userId && p.role).map((p) => <option key={p.id} value={p.id}>{p.full_name || p.email}</option>)}
            </Select>
          </div>
        )}
        <Button onClick={submit} loading={saving} className="gap-1.5"><Plus size={14} />{t.add[lang]}</Button>
      </div>
    </div>
  );
};

export default TasksPage;
