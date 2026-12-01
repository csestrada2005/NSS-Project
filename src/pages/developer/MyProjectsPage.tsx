import { useCachedState } from '@/utils/dataCache';
import PageLoading from '@/components/brand/PageLoading';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Skeleton } from '@/components/ui/Skeleton';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import {
  getMyGroups, getGroupBrief, getGroupPeople, getProjectUpdates, addProjectUpdate, updateProjectUpdate, deleteProjectUpdate, getChangeRequests,
  setChangeRequestStatus, CHANGE_STATUS, type ChangeStatus,
  type CrmGroup, type GroupBrief, type GroupPerson, type ProjectUpdate, type ChangeRequest,
} from '@/services/data/supabaseData';
import { wyrdConfirm } from '@/components/ui/wyrdDialog';
import { Select } from '@/components/ui/Select';
import { ClientFilesList } from '@/components/crm/ClientFilesList';
import { TranscriptsPanel } from '@/components/crm/TranscriptsPanel';
import { PlanPanel } from '@/components/crm/PlanPanel';
import { GoogleProjectToggle } from '@/components/crm/GoogleProject';
import { DevToday } from '@/components/crm/DevToday';

type Lang = 'en' | 'es';

const t = {
  title: { en: 'My projects', es: 'Mis proyectos' },
  subtitle: { en: 'Projects you are in. Write short updates: the salesperson sees them in the group and the client will see them in their panel.', es: 'Los proyectos donde estás. Escribe avances cortos: el vendedor los ve en el grupo y el cliente los verá en su panel.' },
  empty: { en: 'You are not in any project yet. The admin adds you when a deal is won.', es: 'Aún no estás en ningún proyecto. El admin te agrega cuando se gana un deal.' },
  seller: { en: 'Salesperson', es: 'Vendedor' },
  noSeller: { en: 'not assigned', es: 'sin asignar' },
  progressTitle: { en: 'Progress for the client', es: 'Avances para el cliente' },
  progressHint: { en: 'What you post here appears in the client panel (Progress) and in the group.', es: 'Lo que publiques aquí lo ve el cliente en su panel (Avances) y el grupo.' },
  placeholder: { en: 'Write a progress note…', es: 'Escribe un avance…' },
  publish: { en: 'Post progress', es: 'Publicar avance' },
  none: { en: 'No progress posted yet.', es: 'Aún no hay avances.' },
  error: { en: 'Could not save the progress note. Your text is still here.', es: 'No se pudo guardar el avance. Tu texto sigue aquí.' },
  edit: { en: 'Edit', es: 'Editar' },
  del: { en: 'Delete', es: 'Borrar' },
  save: { en: 'Save', es: 'Guardar' },
  discard: { en: 'Discard', es: 'Descartar' },
  edited: { en: 'edited', es: 'editado' },
  saved: { en: 'Progress updated.', es: 'Avance actualizado.' },
  deleted: { en: 'Progress deleted.', es: 'Avance borrado.' },
  delConfirm: { en: 'Delete this progress note? The client will no longer see it.', es: '¿Borrar este avance? El cliente ya no lo verá.' },
  cancel: { en: 'Cancel', es: 'Cancelar' },
  fail: { en: 'Could not do it. Try again.', es: 'No se pudo. Intenta de nuevo.' },
  loadFail: { en: 'Could not load your projects.', es: 'No se pudieron cargar tus proyectos.' },
  requests: { en: 'Changes asked by the client', es: 'Cambios pedidos por el cliente' },
  noRequests: { en: 'No requests yet.', es: 'Sin peticiones.' },
  requestStatus: { en: 'Status of this change', es: 'Estado de este cambio' },
  statusFailed: { en: 'Could not change the status.', es: 'No se pudo cambiar el estado.' },
  toStart: { en: 'To start', es: 'Por iniciar' },
  inForge: { en: 'In Forge', es: 'En Forge' },
  create: { en: 'Create in Forge', es: 'Crear en Forge' },
  open: { en: 'Open project', es: 'Abrir proyecto' },
  company: { en: 'Company', es: 'Compañía' },
  scope: { en: 'Scope', es: 'Alcance' },
  timeline: { en: 'Timeline', es: 'Plazos' },
  deadline: { en: 'Deadline', es: 'Fecha límite' },
  clientFiles: { en: 'Client files', es: 'Archivos del cliente' },
  noClientFiles: { en: 'No files yet.', es: 'Sin archivos.' },
};

const when = (iso: string, lang: Lang) => new Date(iso).toLocaleString(lang === 'es' ? 'es-MX' : 'en-US', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const MyProjectsPage = () => {
  const { lang } = useLanguage();
  const role = useAuth().profile?.role;
  const [projects, setProjects] = useCachedState<CrmGroup[] | null>('myprojects:projects', null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    getMyGroups().then((rows) => (rows === null ? setFailed(true) : setProjects(rows.filter((g) => g.kind === 'project'))));
  }, []);

  if (failed) return <p className="text-sm text-muted-foreground py-10 text-center">{t.loadFail[lang]}</p>;
  if (!projects) return <PageLoading />;

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold text-foreground">{t.title[lang]}</h1>
        <p className="text-sm text-muted-foreground mt-1">{t.subtitle[lang]}</p>
      </div>
      {role === 'dev' && <DevToday lang={lang} />}
      {projects.length === 0 && <p className="text-sm text-muted-foreground py-8 text-center">{t.empty[lang]}</p>}
      {projects.map((g) => <ProjectCard key={g.id} group={g} lang={lang} />)}
    </div>
  );
};

/** Un avance publicado: quien lo escribió (o el admin) lo corrige o lo borra. */
const UpdateRow = ({ u, lang, byLine, canEdit, onChanged }: { u: ProjectUpdate; lang: Lang; byLine: string; canEdit: boolean; onChanged: () => void }) => {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(u.body);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    const ok = await updateProjectUpdate(u.id, text.trim());
    setBusy(false);
    if (!ok) return void toast.error(t.fail[lang]);
    toast.success(t.saved[lang]);
    setEditing(false);
    onChanged();
  };
  const remove = async () => {
    if (!(await wyrdConfirm({ message: t.delConfirm[lang], confirmLabel: t.del[lang], cancelLabel: t.cancel[lang], danger: true }))) return;
    if (!(await deleteProjectUpdate(u.id))) return void toast.error(t.fail[lang]);
    toast.success(t.deleted[lang]);
    onChanged();
  };
  return (
    <div className="border-t border-border pt-2 space-y-1">
      {editing ? (
        <>
          <textarea aria-label={t.placeholder[lang]} value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} rows={3} className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm" />
          <div className="flex gap-2">
            <Button size="sm" loading={busy} disabled={!text.trim()} onClick={save}>{t.save[lang]}</Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => { setEditing(false); setText(u.body); }}>{t.discard[lang]}</Button>
          </div>
        </>
      ) : (
        <>
          <p className="text-sm text-foreground whitespace-pre-wrap">{u.body}</p>
          <p className="text-xs text-muted-foreground">{byLine}{u.edited_at ? ` · ${t.edited[lang]}` : ''}</p>
          {canEdit && (
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={() => setEditing(true)}>{t.edit[lang]}</Button>
              <Button size="sm" variant="outline" onClick={remove}>{t.del[lang]}</Button>
            </div>
          )}
        </>
      )}
    </div>
  );
};

export const ProjectCard = ({ group, lang, isAdmin = false }: { group: CrmGroup; lang: Lang; isAdmin?: boolean }) => {
  const { user } = useAuth();
  const [people, setPeople] = useCachedState<GroupPerson[]>(`mp:people:${group.id}`, []);
  const [updates, setUpdates] = useCachedState<ProjectUpdate[] | null>(`mp:upd:${group.id}`, null);
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);

  const navigate = useNavigate();
  const [brief, setBrief] = useCachedState<GroupBrief | null>(`mp:brief:${group.id}`, null);
  const [requests, setRequests] = useCachedState<ChangeRequest[] | null>(`mp:req:${group.id}`, null);
  const load = useCallback(() => { getProjectUpdates(group.id).then((u) => u && setUpdates(u)); }, [group.id]);
  useEffect(() => { getGroupBrief(group.id).then(setBrief); getGroupPeople(group.id).then(setPeople); load(); getChangeRequests(group.id).then((r) => r && setRequests(r)); }, [group.id, load]);

  const sellers = people.filter((p) => p.profile_id === group.created_by && p.role === 'vendedor');
  const nameOf = (id: string) => people.find((p) => p.profile_id === id)?.full_name || people.find((p) => p.profile_id === id)?.email || '—';

  const publish = async () => {
    const body = text.trim();
    if (!body || !user || saving) return;
    setSaving(true);
    const ok = await addProjectUpdate(group.id, user.id, body);
    setSaving(false);
    if (!ok) return void toast.error(t.error[lang]);
    setText('');
    load();
  };

  return (
    <div className="rounded-lg border border-border bg-card p-4 space-y-3">
      <div>
        <p className="font-semibold text-foreground">{group.name}</p>
        <p className="text-xs text-muted-foreground">{t.seller[lang]}: {sellers.length ? sellers.map((s) => s.full_name || s.email).join(', ') : t.noSeller[lang]}</p>
      </div>
      {brief && (
        <div className="rounded-md border border-border bg-background p-3 space-y-1 text-sm">
          <p className="text-xs font-semibold text-foreground">{brief.forge_project_id ? t.inForge[lang] : t.toStart[lang]}</p>
          {([['company', brief.company], ['scope', brief.scope], ['timeline', brief.timeline], ['deadline', brief.deadline]] as const).map(([k, v]) => v && <p key={k} className="text-foreground whitespace-pre-wrap"><span className="text-xs text-muted-foreground">{t[k][lang]}: </span>{v}</p>)}
          <Button size="sm" onClick={() => navigate(brief.forge_project_id ? `/studio/${brief.forge_project_id}` : `/forge?crmGroup=${group.id}`)}>{brief.forge_project_id ? t.open[lang] : t.create[lang]}</Button>
        </div>
      )}
      <GoogleProjectToggle groupId={group.id} lang={lang} />
      <PlanPanel groupId={group.id} lang={lang} defaultOpen={false} onOpenProject={(id) => navigate(`/studio/${id}`)} />
      <div>
        <p className="text-sm font-semibold text-foreground">{t.progressTitle[lang]}</p>
        <p className="text-xs text-muted-foreground">{t.progressHint[lang]}</p>
      </div>
      <textarea
        aria-label={t.placeholder[lang]}
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={2000}
        rows={2}
        placeholder={t.placeholder[lang]}
        className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
      />
      <Button size="sm" onClick={publish} disabled={saving || !text.trim()}>{t.publish[lang]}</Button>
      <div className="space-y-2 pt-1">
        {updates === null && <Skeleton lines={2} />}
        {updates && updates.length === 0 && <p className="text-xs text-muted-foreground">{t.none[lang]}</p>}
        {updates?.map((u) => (
          <UpdateRow key={u.id} u={u} lang={lang} byLine={`${nameOf(u.author_id)} · ${when(u.created_at, lang)}`} canEdit={isAdmin || u.author_id === user?.id} onChanged={load} />
        ))}
      </div>
      <div className="border-t border-border pt-2 space-y-1">
        <p className="text-xs font-semibold text-foreground">{t.requests[lang]}</p>
        {requests === null && <Skeleton lines={2} />}
        {requests && requests.length === 0 && <p className="text-xs text-muted-foreground">{t.noRequests[lang]}</p>}
        {requests?.map((r) => (
          <div key={r.id} className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
            <p className="text-sm text-foreground whitespace-pre-wrap min-w-0">{r.body} <span className="text-xs text-muted-foreground">· {when(r.created_at, lang)}</span></p>
            {r.status && (
              <Select value={r.status} aria-label={t.requestStatus[lang]} className="h-7 shrink-0 rounded-md border border-border bg-background px-2 text-xs text-foreground"
                onChange={async (e) => {
                  const next = e.target.value as ChangeStatus;
                  if (await setChangeRequestStatus(r.id, next)) setRequests((list) => (list ?? []).map((x) => (x.id === r.id ? { ...x, status: next } : x)));
                  else toast.error(t.statusFailed[lang]);
                }}>
                {(Object.keys(CHANGE_STATUS) as ChangeStatus[]).map((s) => <option key={s} value={s}>{CHANGE_STATUS[s][lang]}</option>)}
              </Select>
            )}
          </div>
        ))}
      </div>
      <div className="border-t border-border pt-2 space-y-1">
        <p className="text-xs font-semibold text-foreground">{t.clientFiles[lang]}</p>
        <ClientFilesList groupId={group.id} empty={t.noClientFiles[lang]} />
      </div>
      {user && <div className="border-t border-border pt-2"><TranscriptsPanel groupId={group.id} userId={user.id} isAdmin={isAdmin} isClient={false} lang={lang} /></div>}
    </div>
  );
};

export default MyProjectsPage;
