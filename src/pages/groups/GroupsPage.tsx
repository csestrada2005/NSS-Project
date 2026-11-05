import { useCachedState } from '@/utils/dataCache';
import { Select } from '@/components/ui/Select';
import PageLoading from '@/components/brand/PageLoading';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import { ChevronLeft, Send, UserPlus, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { wyrdConfirm } from '@/components/ui/wyrdDialog';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import { AdminService, type TeamProfile } from '@/services/AdminService';
import {
  getMyGroups, getGroupMessages, sendGroupMessage, deleteGroupMessage, getGroupPeople, getOfficeNow, markGroupRead, addGroupMember, subscribeGroupMessages,
  type CrmGroup, type GroupMessage, type GroupPerson,
} from '@/services/data/supabaseData';
import { useGroupUnread, GROUPS_READ_EVENT } from '@/hooks/useGroupUnread';
import { linkify } from '@/utils/linkify';
import DevSuggestion from '@/components/crm/DevSuggestion';
import { TranscriptsPanel } from '@/components/crm/TranscriptsPanel';

type Lang = 'en' | 'es';

const t = {
  title: { en: 'Groups', es: 'Grupos' },
  empty: { en: 'You are not in any group yet. One is created when a deal is won.', es: 'Aún no estás en ningún grupo. Se crea uno cuando se gana un deal.' },
  pick: { en: 'Pick a group to see its chat.', es: 'Elige un grupo para ver su chat.' },
  placeholder: { en: 'Write a message…', es: 'Escribe un mensaje…' },
  send: { en: 'Send', es: 'Enviar' },
  members: { en: 'Members', es: 'Miembros' },
  activePeople: { en: 'Active now', es: 'Gente activa' },
  active: { en: 'active', es: 'activo' },
  inactive: { en: 'away', es: 'ausente' },
  addPerson: { en: 'Add person', es: 'Agregar persona' },
  choose: { en: 'Choose a person…', es: 'Elige una persona…' },
  add: { en: 'Add', es: 'Agregar' },
  added: { en: 'Person added. They were notified.', es: 'Persona agregada. Se le avisó.' },
  error: { en: 'Something went wrong. Try again.', es: 'Algo salió mal. Intenta de nuevo.' },
  msgDeleted: { en: 'Message deleted', es: 'Mensaje eliminado' },
  deleteMsg: { en: 'Delete', es: 'Eliminar' },
  deleteMsgConfirm: { en: 'Delete this message for everyone?', es: '¿Eliminar este mensaje para todos?' },
  cancel: { en: 'Cancel', es: 'Cancelar' },
  loadFail: { en: 'Could not load your groups.', es: 'No se pudieron cargar tus grupos.' },
  back: { en: 'Back', es: 'Volver' },
  you: { en: 'You', es: 'Tú' },
  team: { en: 'Team', es: 'Equipo' },
  project: { en: 'Project', es: 'Proyecto' },
  transcripts: { en: 'Transcripts', es: 'Transcripts' },
};

const hour = (iso: string, lang: Lang) => new Date(iso).toLocaleString(lang === 'es' ? 'es-MX' : 'en-US', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const GroupsPage = () => {
  const { lang } = useLanguage();
  const { user, profile } = useAuth();
  const isAdmin = profile?.role === 'admin';
  const navigate = useNavigate();
  const location = useLocation();
  const [groups, setGroups] = useCachedState<CrmGroup[] | null>('groups:groups', null);
  const [failed, setFailed] = useState(false);
  const [openId, setOpenId] = useState<string | null>(new URLSearchParams(location.search).get('open'));
  const { counts, refresh } = useGroupUnread();
  // Estable a propósito: si cambia en cada render, el chat vuelve a pedir todo cada vez (ciclo infinito de peticiones).
  const onRead = useCallback(() => { window.dispatchEvent(new Event(GROUPS_READ_EVENT)); refresh(); }, [refresh]);

  const loadGroups = useCallback(async () => {
    const rows = await getMyGroups();
    if (rows === null) setFailed(true);
    else setGroups(rows);
  }, []);
  useEffect(() => { loadGroups(); }, [loadGroups]);

  // /groups?open=<id> viene de una notificación; al abrir otro grupo se limpia la URL.
  const open = (id: string | null) => { setOpenId(id); if (location.search) navigate('/groups', { replace: true }); };

  if (failed) return <p className="text-sm text-muted-foreground py-10 text-center">{t.loadFail[lang]}</p>;
  if (!groups || !user) return <PageLoading />;

  const current = groups.find((g) => g.id === openId) ?? null;

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-foreground">{t.title[lang]}</h1>
      {groups.length === 0 ? (
        <p className="text-sm text-muted-foreground py-10 text-center">{t.empty[lang]}</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-[260px_1fr] md:h-[calc(100vh-14rem)]">
          <div className={`space-y-1 overflow-y-auto ${current ? 'hidden md:block' : ''}`}>
            {groups.map((g) => (
              <button key={g.id} onClick={() => open(g.id)} className={`w-full flex items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-left transition-colors ${g.id === openId ? 'border-primary bg-primary/10' : 'border-border bg-card hover:border-primary/50'}`}>
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-foreground truncate">{g.name}</span>
                  <span className="block text-xs text-muted-foreground">{g.kind === 'team' ? t.team[lang] : t.project[lang]}</span>
                </span>
                {(counts[g.id] ?? 0) > 0 && <span className="min-w-[20px] h-5 px-1 flex items-center justify-center rounded-full bg-primary text-primary-foreground text-xs font-bold">{counts[g.id]}</span>}
              </button>
            ))}
          </div>
          <div className={`${current ? '' : 'hidden md:flex'} md:flex flex-col rounded-lg border border-border bg-card min-h-[24rem] overflow-hidden`}>
            {current ? (
              <Chat key={current.id} group={current} userId={user.id} isAdmin={isAdmin} lang={lang} onBack={() => open(null)} onRead={onRead} />
            ) : (
              <p className="m-auto text-sm text-muted-foreground">{t.pick[lang]}</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

const Chat = ({ group, userId, isAdmin, lang, onBack, onRead }: { group: CrmGroup; userId: string; isAdmin: boolean; lang: Lang; onBack: () => void; onRead: () => void }) => {
  // Guardados por grupo: al volver a un grupo se ven al instante sus mensajes y miembros (antes salía vacío / «0 miembros» hasta que llegaba la respuesta).
  const [messages, setMessages] = useCachedState<GroupMessage[]>(`groups:msgs:${group.id}`, []);
  const [peopleRaw, setPeople] = useCachedState<GroupPerson[] | null>(`groups:people:${group.id}`, null);
  const people = useMemo(() => peopleRaw ?? [], [peopleRaw]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [showTranscripts, setShowTranscripts] = useState(false);
  const [showMembers, setShowMembers] = useState(false);
  const [onlineIds, setOnlineIds] = useState<Set<string>>(new Set());
  const bottom = useRef<HTMLDivElement>(null);

  const reloadPeople = useCallback(() => { getGroupPeople(group.id).then(setPeople); }, [group.id]);
  const markRead = useCallback(() => { markGroupRead(group.id).then(onRead); }, [group.id, onRead]);

  // Mensajes: carga inicial + tiempo real; cada 20 s se vuelve a pedir por si el canal se cayó (sin duplicar por id).
  useEffect(() => {
    let alive = true;
    const merge = (incoming: GroupMessage[]) => setMessages((prev) => {
      const byId = new Map(prev.map((m) => [m.id, m]));
      incoming.forEach((m) => byId.set(m.id, m));
      return [...byId.values()].sort((a, b) => a.created_at.localeCompare(b.created_at));
    });
    const pull = () => getGroupMessages(group.id).then((rows) => { if (alive && rows) merge(rows); });
    pull();
    reloadPeople();
    markRead();
    const unsubscribe = subscribeGroupMessages(group.id, (m) => { merge([m]); markRead(); });
    const timer = setInterval(pull, 20000);
    return () => { alive = false; clearInterval(timer); unsubscribe(); };
  }, [group.id, reloadPeople, markRead]);

  // Quién está activo ahora (la misma regla de la Oficina virtual: un ping en los últimos 3 min). Se repite cada minuto.
  useEffect(() => {
    let alive = true;
    const pullOnline = () => getOfficeNow().then((rows) => { if (alive) setOnlineIds(new Set((rows ?? []).map((r) => r.user_id))); });
    pullOnline();
    const timer = setInterval(pullOnline, 60000);
    return () => { alive = false; clearInterval(timer); };
  }, [group.id]);

  useEffect(() => { bottom.current?.scrollIntoView?.({ block: 'end' }); }, [messages.length]);

  const nameOf = useMemo(() => {
    const byId = new Map(people.map((p) => [p.profile_id, p.full_name || p.email || '—']));
    return (id: string | null) => (id === userId ? t.you[lang] : id ? byId.get(id) ?? '—' : '');
  }, [people, userId, lang]);

  const activeCount = people.filter((p) => onlineIds.has(p.profile_id)).length;

  const removeMessage = async (m: GroupMessage) => {
    if (!(await wyrdConfirm({ message: t.deleteMsgConfirm[lang], confirmLabel: t.deleteMsg[lang], cancelLabel: t.cancel[lang], danger: true }))) return;
    if (!(await deleteGroupMessage(m.id))) return void toast.error(t.error[lang]);
    setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, body: '—', deleted_at: new Date().toISOString() } : x)));
  };

  const send = async () => {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    const ok = await sendGroupMessage(group.id, userId, body);
    setSending(false);
    if (!ok) return void toast.error(t.error[lang]);
    setText('');
    getGroupMessages(group.id).then((rows) => rows && setMessages(rows));
  };

  return (
    <>
      <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
        <div className="flex items-center gap-2 min-w-0">
          <button onClick={onBack} aria-label={t.back[lang]} className="md:hidden p-1 text-muted-foreground"><ChevronLeft size={18} /></button>
          <div className="min-w-0">
            <p className="font-semibold text-foreground truncate">{group.name}</p>
            <p className="text-xs text-muted-foreground flex items-center gap-1 truncate"><Users size={11} />{t.activePeople[lang]} {activeCount}</p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {group.kind === 'project' && <Button size="sm" variant="outline" aria-pressed={showTranscripts} onClick={() => setShowTranscripts((v) => !v)}>{t.transcripts[lang]}</Button>}
          <Button size="sm" variant="outline" aria-pressed={showMembers} onClick={() => setShowMembers((v) => !v)}>{t.members[lang]} ({peopleRaw ? people.length : '…'})</Button>
        </div>
      </div>

      {showMembers && (
        <div className="border-b border-border px-4 py-3 max-h-[50%] overflow-y-auto space-y-2" data-testid="members-panel">
          <ul className="space-y-1">
            {people.map((p) => (
              <li key={p.profile_id} className="flex items-center gap-2 text-sm text-foreground">
                <span aria-label={onlineIds.has(p.profile_id) ? t.active[lang] : t.inactive[lang]} className={`h-2 w-2 shrink-0 rounded-full ${onlineIds.has(p.profile_id) ? 'bg-green-500' : 'bg-muted-foreground/40'}`} />
                <span className="truncate">{p.profile_id === userId ? t.you[lang] : p.full_name || p.email || '—'}</span>
                {p.role && <span className="text-xs text-muted-foreground shrink-0">{p.role}</span>}
              </li>
            ))}
          </ul>
          {isAdmin && <AddPerson groupId={group.id} adminId={userId} memberIds={people.map((p) => p.profile_id)} lang={lang} onAdded={reloadPeople} />}
        </div>
      )}

      {showTranscripts && group.kind === 'project' && (
        <div className="border-b border-border px-4 py-3 max-h-[50%] overflow-y-auto">
          <TranscriptsPanel groupId={group.id} userId={userId} isAdmin={isAdmin} isClient={false} lang={lang} />
        </div>
      )}

      {/* Grupo de proyecto sin desarrollador todavía: el admin ve a quién sumar (el vendedor del deal es created_by). */}
      {isAdmin && group.kind === 'project' && people.length > 0 && !people.some((p) => p.role === 'dev') && (
        <DevSuggestion key={people.length} groupId={group.id} sellerId={group.created_by} adminId={userId} lang={lang} onAdded={reloadPeople} />
      )}

      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2">
        {messages.map((m) => m.kind === 'system' ? (
          <p key={m.id} className="text-center text-xs text-muted-foreground">{m.body}</p>
        ) : (
          <div key={m.id} className={`group/msg flex flex-col ${m.author_id === userId ? 'items-end' : 'items-start'}`}>
            <span className="text-[11px] text-muted-foreground mb-0.5">{nameOf(m.author_id)} · {hour(m.created_at, lang)}</span>
            {m.deleted_at ? <p className="text-xs italic text-muted-foreground">{t.msgDeleted[lang]}</p> : <p className={`max-w-[85%] rounded-lg px-3 py-2 text-sm whitespace-pre-wrap break-words ${m.author_id === userId ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground'}`}>
              {linkify(m.body).map((piece, i) => piece.type === 'link'
                ? <a key={i} href={piece.href} target="_blank" rel="noopener noreferrer" className="underline">{piece.text}</a>
                : <span key={i}>{piece.text}</span>)}
            </p>}
            {!m.deleted_at && (isAdmin || m.author_id === userId) && (
              <button type="button" aria-label={`${t.deleteMsg[lang]}: ${m.body.slice(0, 30)}`} onClick={() => removeMessage(m)} className="mt-0.5 text-[11px] text-muted-foreground underline opacity-0 focus:opacity-100 group-hover/msg:opacity-100">{t.deleteMsg[lang]}</button>
            )}
          </div>
        ))}
        <div ref={bottom} />
      </div>

      <div className="flex items-end gap-2 border-t border-border p-3">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
          placeholder={t.placeholder[lang]}
          aria-label={t.placeholder[lang]}
          rows={1}
          maxLength={4000}
          disabled={sending}
          className="flex-1 resize-none rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary max-h-32"
        />
        <Button onClick={send} disabled={sending || !text.trim()} aria-label={t.send[lang]} className="gap-1.5"><Send size={14} /></Button>
      </div>
    </>
  );
};

const AddPerson = ({ groupId, adminId, memberIds, lang, onAdded }: { groupId: string; adminId: string; memberIds: string[]; lang: Lang; onAdded: () => void }) => {
  const [open, setOpen] = useState(false);
  const [team, setTeam] = useState<TeamProfile[]>([]);
  const [pick, setPick] = useState('');
  useEffect(() => { if (open) AdminService.getTeam().then(setTeam).catch(() => setTeam([])); }, [open]);

  const add = async () => {
    if (!(await addGroupMember(groupId, pick, adminId))) return void toast.error(t.error[lang]);
    toast.success(t.added[lang]);
    setPick(''); setOpen(false);
    onAdded();
  };

  if (!open) return <Button size="sm" variant="outline" onClick={() => setOpen(true)} className="gap-1.5 shrink-0"><UserPlus size={14} />{t.addPerson[lang]}</Button>;
  return (
    <div className="flex items-center gap-2 shrink-0">
      <Select value={pick} onChange={(e) => setPick(e.target.value)} aria-label={t.choose[lang]} className="h-8 rounded-md border border-border bg-background px-2 text-xs text-foreground">
        <option value="">{t.choose[lang]}</option>
        {team.filter((p) => p.role && !memberIds.includes(p.id)).map((p) => <option key={p.id} value={p.id}>{p.full_name || p.email}</option>)}
      </Select>
      {pick && <Button size="sm" onClick={add}>{t.add[lang]}</Button>}
      <Button size="sm" variant="ghost" onClick={() => { setOpen(false); setPick(''); }}>×</Button>
    </div>
  );
};

export default GroupsPage;
