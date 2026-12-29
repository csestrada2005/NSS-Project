import { useCachedState, hasCached } from '@/utils/dataCache';
import PageLoading from '@/components/brand/PageLoading';
import { useCallback, useEffect, useRef, useState } from 'react';
import Pagination from '@/components/Pagination';
import { toast } from 'sonner';
import { useNavigate } from 'react-router-dom';
import { Building2, Plus, RotateCcw, Hand, Handshake, Pencil, Trash2, X, Search, Mail, Phone } from 'lucide-react';
import { wyrdConfirm } from '@/components/ui/wyrdDialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import {
  getPoolLeadsPage,
  getOwnedLeadsPage,
  LEADS_PAGE_SIZE,
  type LeadsPage as LeadsPageData,
  claimLead,
  releaseLead,
  createLead,
  updateLeadStatus,
  updateLead,
  deleteLead,
  type LeadFieldsInput,
  getDealIdsByContact,
  createDealFromLead,
  type LeadResult,
} from '@/services/data/supabaseData';
import type { Contact } from '@/types';
import ReassignControl from '@/components/crm/ReassignControl';
import AuditHistory from '@/components/crm/AuditHistory';
import { AdminService, type TeamProfile } from '@/services/AdminService';

type Lang = 'en' | 'es';
type Tab = 'pool' | 'mine' | 'add';

const STATUSES = ['new', 'contacted', 'interested', 'not_interested'] as const;

const t = {
  title: { en: 'Leads', es: 'Leads' },
  subtitle: {
    en: 'Shared directory: take a lead and it becomes yours.',
    es: 'Directorio compartido: toma un lead y pasa a ser tuyo.',
  },
  pool: { en: 'Pool', es: 'Pool' },
  mine: { en: 'My leads', es: 'Mis leads' },
  all: { en: 'All leads', es: 'Todos los leads' },
  add: { en: 'Add lead', es: 'Agregar lead' },
  take: { en: 'Take', es: 'Tomar' },
  release: { en: 'Return to pool', es: 'Devolver al Pool' },
  emptyPool: { en: 'No free leads right now.', es: 'No hay leads libres por ahora.' },
  search: { en: 'Search by name, company, phone or email', es: 'Buscar por nombre, empresa, teléfono o correo' },
  noMatches: { en: 'No leads match your search.', es: 'Ningún lead coincide con la búsqueda.' },
  emptyMine: { en: 'You have no leads yet. Take one from the pool.', es: 'Aún no tienes leads. Toma uno del Pool.' },
  taken: { en: 'Another seller already took this lead.', es: 'Otro vendedor ya tomó este lead.' },
  took: { en: 'Lead is yours now.', es: 'Ahora el lead es tuyo.' },
  released: { en: 'Lead returned to the pool.', es: 'Lead devuelto al Pool.' },
  added: { en: 'Lead added.', es: 'Lead agregado.' },
  error: { en: 'Something went wrong. Try again.', es: 'Algo salió mal. Intenta de nuevo.' },
  forbidden: { en: 'You do not have permission for that.', es: 'No tienes permiso para eso.' },
  missing: {
    en: 'The CRM database update (20240116) has not been applied yet.',
    es: 'Falta aplicar la actualización de la base del CRM (20240116).',
  },
  name: { en: 'Name', es: 'Nombre' },
  company: { en: 'Company', es: 'Empresa' },
  email: { en: 'Email', es: 'Correo' },
  phone: { en: 'Phone', es: 'Teléfono' },
  summary: { en: 'What do they need?', es: '¿Qué necesitan?' },
  source: { en: 'Where did it come from?', es: '¿De dónde vino?' },
  toPool: { en: 'Add to the shared pool', es: 'Agregar al Pool compartido' },
  toMine: { en: 'Keep it as mine', es: 'Dejarlo como mío' },
  save: { en: 'Save', es: 'Guardar' },
  nameRequired: { en: 'Name is required', es: 'El nombre es obligatorio' },
  createDeal: { en: 'Create deal', es: 'Crear deal' },
  viewDeal: { en: 'View deal', es: 'Ver deal' },
  dealCreated: { en: 'Deal created. Fill in price and deadlines.', es: 'Deal creado. Completa precio y plazos.' },
  edit: { en: 'Edit', es: 'Editar' },
  del: { en: 'Delete', es: 'Borrar' },
  editTitle: { en: 'Edit lead', es: 'Editar lead' },
  cancel: { en: 'Cancel', es: 'Cancelar' },
  edited: { en: 'Lead updated.', es: 'Lead actualizado.' },
  deleted: { en: 'Lead deleted.', es: 'Lead borrado.' },
  hasDeal: { en: 'This lead already has a deal, so it cannot be deleted.', es: 'Este lead ya tiene un deal, así que no se puede borrar.' },
  confirmDel: { en: 'Delete this lead? This cannot be undone.', es: '¿Borrar este lead? No se puede deshacer.' },
  noSummary: { en: 'No project description yet.', es: 'Sin descripción del proyecto todavía.' },
};

const statusLabel: Record<(typeof STATUSES)[number], Record<Lang, string>> = {
  new: { en: 'New', es: 'Nuevo' },
  contacted: { en: 'Contacted', es: 'Contactado' },
  interested: { en: 'Interested', es: 'Interesado' },
  not_interested: { en: 'Not interested', es: 'Sin interés' },
};

const failMessage = (r: Extract<LeadResult<unknown>, { ok: false }>, lang: Lang) =>
  r.reason === 'taken' ? t.taken[lang] : r.reason === 'missing_migration' ? t.missing[lang] : r.reason === 'forbidden' ? t.forbidden[lang] : t.error[lang];

const dateOf = (iso: string, lang: Lang) => new Date(iso).toLocaleDateString(lang === 'es' ? 'es-MX' : 'en-US', { day: 'numeric', month: 'short' });

const LeadsPage = () => {
  const { lang } = useLanguage();
  const { user, profile } = useAuth();
  const role = profile?.role;
  const isAdmin = role === 'admin';
  const canSeePool = role === 'vendedor' || isAdmin;
  const tabs: Tab[] = role === 'marketing' ? ['add'] : ['pool', 'mine', 'add'];

  const [tab, setTab] = useState<Tab>(tabs[0]);
  const [poolPage, setPoolPage] = useState(1);
  const [minePage, setMinePage] = useState(1);
  const [search, setSearch] = useState('');
  const [dq, setDq] = useState(''); // la búsqueda ya con la espera de 300 ms
  const poolKey = `leads:pool:${poolPage}:${dq}`;
  const mineKey = `leads:mine:${minePage}:${dq}`;
  const [poolData, setPool] = useCachedState<LeadsPageData>(poolKey, { rows: [], total: 0 });
  const [mineData, setMine] = useCachedState<LeadsPageData>(mineKey, { rows: [], total: 0 });
  const pool = poolData.rows;
  const mine = mineData.rows;
  const [fetching, setFetching] = useState(false);
  const seq = useRef(0);
  const lastQ = useRef('');
  const [team, setTeam] = useState<TeamProfile[]>([]);
  const [loading, setLoading] = useState(() => !hasCached(mineKey) && !hasCached(poolKey));
  const [blocked, setBlocked] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Contact | null>(null);
  const [dealOf, setDealOf] = useCachedState<Record<string, string>>('leads:dealOf', {});
  const navigate = useNavigate();

  const load = useCallback(async () => {
    if (!user) return;
    const mySeq = ++seq.current; // si cambió la página o la búsqueda mientras tanto, esta respuesta ya no vale
    const [p, m] = await Promise.all([
      canSeePool ? getPoolLeadsPage({ page: poolPage, search: dq }) : null,
      role === 'marketing' ? null : getOwnedLeadsPage({ page: minePage, search: dq }, isAdmin ? undefined : user.id),
    ]);
    if (mySeq !== seq.current) return;
    for (const r of [p, m]) {
      if (r && !r.ok) {
        setBlocked(failMessage(r, lang));
        setLoading(false);
        setFetching(false);
        return;
      }
    }
    setBlocked(null);
    const lastOf = (d: LeadsPageData) => Math.max(1, Math.ceil(d.total / LEADS_PAGE_SIZE));
    // Si la página se quedó vacía (tomaste o borraste el último de ella), retrocede a la última que exista.
    if (p?.ok) { if (poolPage > lastOf(p.data)) setPoolPage(lastOf(p.data)); else setPool(p.data); }
    if (m?.ok) {
      if (minePage > lastOf(m.data)) setMinePage(lastOf(m.data));
      else {
        setMine(m.data);
        setDealOf(await getDealIdsByContact(m.data.rows.filter((c) => c.status === 'interested').map((c) => c.id)));
      }
    }
    setLoading(false);
    setFetching(false);
  }, [user, canSeePool, isAdmin, role, lang, poolPage, minePage, dq]);

  // Espera de 300 ms al teclear; una búsqueda nueva vuelve a la página 1 de las dos listas.
  useEffect(() => {
    const id = setTimeout(() => {
      const v = search.trim();
      if (v === lastQ.current) return;
      lastQ.current = v;
      setDq(v);
      setPoolPage(1);
      setMinePage(1);
    }, 300);
    return () => clearTimeout(id);
  }, [search]);

  // Al cambiar de página o de búsqueda se muestra «cargando» en la lista (no «no hay leads»).
  useEffect(() => { setFetching(true); }, [poolPage, minePage, dq]);

  // Sólo el admin puede leer a todo el equipo (nombres de los dueños para reasignar).
  useEffect(() => { if (isAdmin) AdminService.getTeam().then(setTeam).catch(() => setTeam([])); }, [isAdmin]);

  useEffect(() => {
    load();
    // Otro vendedor puede tomar un lead mientras miras la lista: se refresca sola.
    const timer = setInterval(load, 20000);
    const onFocus = () => load();
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [load]);

  const take = async (id: string) => {
    setBusyId(id);
    const r = await claimLead(id);
    setBusyId(null);
    if (r.ok) toast.success(t.took[lang]);
    else toast.error(failMessage(r, lang));
    await load();
    if (r.ok) setTab('mine');
  };

  const giveBack = async (id: string) => {
    setBusyId(id);
    const r = await releaseLead(id);
    setBusyId(null);
    if (r.ok) toast.success(t.released[lang]);
    else toast.error(failMessage(r, lang));
    await load();
  };

  const makeDeal = async (c: Contact) => {
    setBusyId(c.id);
    const d = await createDealFromLead(c);
    setBusyId(null);
    if (!d) return void toast.error(t.error[lang]);
    toast.success(t.dealCreated[lang]);
    navigate(`/deals/${d.id}/proposal`);
  };

  const removeLead = async (c: Contact) => {
    if (Object.keys(await getDealIdsByContact([c.id])).length > 0) return void toast.error(t.hasDeal[lang]);
    if (!(await wyrdConfirm({ title: c.name, message: t.confirmDel[lang], confirmLabel: t.del[lang], cancelLabel: t.cancel[lang], danger: true }))) return;
    setBusyId(c.id);
    const r = await deleteLead(c.id);
    setBusyId(null);
    if (r === 'ok') toast.success(t.deleted[lang]);
    else toast.error(r === 'forbidden' ? t.forbidden[lang] : t.error[lang]);
    await load();
  };

  const setStatus = async (id: string, status: string) => {
    setMine((prev) => ({ ...prev, rows: prev.rows.map((c) => (c.id === id ? { ...c, status } : c)) }));
    const r = await updateLeadStatus(id, status);
    if (!r.ok) {
      toast.error(failMessage(r, lang));
      await load();
    }
  };

  if (loading) {
    return (
      <PageLoading />
    );
  }

  const tabLabel = (k: Tab) => (k === 'pool' ? `${t.pool[lang]} (${poolData.total})` : k === 'mine' ? `${(isAdmin ? t.all : t.mine)[lang]} (${mineData.total})` : t.add[lang]);

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl text-foreground">{t.title[lang]}</h1>
          <p className="text-sm text-muted-foreground mt-1">{t.subtitle[lang]}</p>
        </div>

        <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-border bg-card p-1">
          {tabs.map((k) => (
            <button
              key={k}
              onClick={() => setTab(k)}
              className={`px-3 py-1.5 rounded-md text-sm font-semibold transition-colors ${
                tab === k
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground hover:bg-accent'
              }`}
            >
              {tabLabel(k)}
            </button>
          ))}
        </div>
      </header>

      {blocked && <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-foreground">{blocked}</div>}

      {(tab === 'pool' || tab === 'mine') && (
        <div className="relative max-w-md">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t.search[lang]} aria-label={t.search[lang]} className="pl-9" />
        </div>
      )}

      {tab === 'pool' && (
        <Grid empty={pool.length === 0 && !fetching ? (dq ? t.noMatches[lang] : t.emptyPool[lang]) : null}>
          {pool.map((c) => (
            <LeadCard key={c.id} lead={c} lang={lang}>
              {isAdmin && <div className="basis-full"><ReassignControl kind="lead" id={c.id} currentOwnerId={null} team={team} lang={lang} onDone={load} /></div>}
              <Button size="sm" disabled={busyId === c.id} onClick={() => take(c.id)} className="gap-1.5">
                <Hand size={14} />
                {t.take[lang]}
              </Button>
              {isAdmin && <EditDelete lang={lang} busy={busyId === c.id} onEdit={() => setEditing(c)} onDelete={() => removeLead(c)} />}
            </LeadCard>
          ))}
        </Grid>
      )}
      {tab === 'pool' && <Pagination currentPage={poolPage} totalPages={Math.ceil(poolData.total / LEADS_PAGE_SIZE)} onPageChange={setPoolPage} />}

      {tab === 'mine' && (
        <Grid empty={mine.length === 0 && !fetching ? (dq ? t.noMatches[lang] : t.emptyMine[lang]) : null}>
          {mine.map((c) => (
            <LeadCard key={c.id} lead={c} lang={lang}>
              {isAdmin && <div className="basis-full"><ReassignControl kind="lead" id={c.id} currentOwnerId={c.owner_id ?? null} team={team} lang={lang} onDone={load} /></div>}
              <div className="flex flex-wrap gap-1">
                {STATUSES.map((s) => (
                  <button
                    key={s}
                    onClick={() => setStatus(c.id, s)}
                    className={`px-2 py-1 rounded text-xs border transition-colors ${(c.status ?? 'new') === s ? 'bg-primary text-primary-foreground border-primary' : 'border-border text-muted-foreground hover:text-foreground'}`}
                  >
                    {statusLabel[s][lang]}
                  </button>
                ))}
              </div>
              {c.status === 'interested' && (
                <Button size="sm" disabled={busyId === c.id} onClick={() => (dealOf[c.id] ? navigate(`/deals?open=${dealOf[c.id]}`) : makeDeal(c))} className="gap-1.5 shrink-0">
                  <Handshake size={14} />
                  {(dealOf[c.id] ? t.viewDeal : t.createDeal)[lang]}
                </Button>
              )}
              <Button size="sm" variant="ghost" disabled={busyId === c.id} onClick={() => giveBack(c.id)} className="gap-1.5 shrink-0">
                <RotateCcw size={14} />
                {t.release[lang]}
              </Button>
              <EditDelete lang={lang} busy={busyId === c.id} onEdit={() => setEditing(c)} onDelete={() => removeLead(c)} />
              <AuditHistory kind="lead" id={c.id} lang={lang} />
            </LeadCard>
          ))}
        </Grid>
      )}
      {tab === 'mine' && <Pagination currentPage={minePage} totalPages={Math.ceil(mineData.total / LEADS_PAGE_SIZE)} onPageChange={setMinePage} />}

      {editing && (
        <EditLead
          lead={editing}
          lang={lang}
          onClose={() => setEditing(null)}
          onSaved={async () => { setEditing(null); await load(); }}
        />
      )}

      {tab === 'add' && (
        <AddLead
          lang={lang}
          canKeep={role !== 'marketing'}
          onDone={async (toPool) => {
            await load();
            setTab(role === 'marketing' ? 'add' : toPool ? 'pool' : 'mine');
          }}
        />
      )}
    </div>
  );
};

const Grid = ({ children, empty }: { children: React.ReactNode; empty: string | null }) =>
  empty ? <p className="text-sm text-muted-foreground py-12 text-center rounded-xl border border-dashed border-border">{empty}</p> : <div className="grid gap-4 md:grid-cols-2">{children}</div>;

const LeadCard = ({ lead, lang, children }: { lead: Contact; lang: Lang; children: React.ReactNode }) => (
  <div className="rounded-xl border border-border bg-card p-5 flex flex-col gap-3.5">
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-base font-semibold text-foreground truncate">{lead.name}</p>
        {lead.company && (
          <p className="text-xs text-muted-foreground flex items-center gap-1.5 mt-0.5 truncate">
            <Building2 size={12} className="shrink-0" aria-hidden="true" />
            <span className="truncate">{lead.company}</span>
          </p>
        )}
      </div>
      <span className="text-xs text-muted-foreground shrink-0 tabular-nums">{dateOf(lead.created_at, lang)}</span>
    </div>
    <p className="text-sm text-foreground/85 leading-relaxed">{lead.project_summary || t.noSummary[lang]}</p>
    {(lead.source || lead.email || lead.phone) && (
      <div className="text-xs text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1.5">
        {lead.source && <span className="rounded-md bg-muted px-2 py-0.5 font-medium text-foreground/80">{lead.source}</span>}
        {lead.email && <span className="inline-flex items-center gap-1"><Mail size={12} aria-hidden="true" />{lead.email}</span>}
        {lead.phone && <span className="inline-flex items-center gap-1 tabular-nums"><Phone size={12} aria-hidden="true" />{lead.phone}</span>}
      </div>
    )}
    <div className="mt-auto pt-3 border-t border-border/60 flex items-center justify-between gap-2 flex-wrap">{children}</div>
  </div>
);

const EditDelete = ({ lang, busy, onEdit, onDelete }: { lang: Lang; busy: boolean; onEdit: () => void; onDelete: () => void }) => (
  <div className="flex gap-1 shrink-0">
    <Button size="sm" variant="outline" disabled={busy} onClick={onEdit} className="gap-1.5"><Pencil size={14} />{t.edit[lang]}</Button>
    <Button size="sm" variant="outline" disabled={busy} onClick={onDelete} className="gap-1.5"><Trash2 size={14} />{t.del[lang]}</Button>
  </div>
);

type LeadForm = { name: string; company: string; email: string; phone: string; project_summary: string; source: string };

/** Los campos del lead: los comparten «Agregar» y «Editar». */
const LeadFields = ({ f, setF, saving, nameError, setNameError, lang }: { f: LeadForm; setF: React.Dispatch<React.SetStateAction<LeadForm>>; saving: boolean; nameError: boolean; setNameError: (v: boolean) => void; lang: Lang }) => {
  const set = (k: keyof LeadForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setF((p) => ({ ...p, [k]: e.target.value }));
    if (k === 'name') setNameError(false);
  };
  const field = (k: keyof LeadForm, label: string) => (
    <div className="space-y-1">
      <label className="text-sm font-medium text-foreground">{label}</label>
      <Input value={f[k]} onChange={set(k)} disabled={saving} className={k === 'name' && nameError ? 'border-red-500' : ''} />
      {k === 'name' && nameError && <p className="text-xs text-red-500">{t.nameRequired[lang]}</p>}
    </div>
  );
  return (
    <>
      {field('name', t.name[lang])}
      {field('company', t.company[lang])}
      <div className="grid gap-4 sm:grid-cols-2">
        {field('email', t.email[lang])}
        {field('phone', t.phone[lang])}
      </div>
      <div className="space-y-1">
        <label className="text-sm font-medium text-foreground">{t.summary[lang]}</label>
        <textarea
          value={f.project_summary}
          onChange={set('project_summary')}
          disabled={saving}
          rows={3}
          className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
        />
      </div>
      {field('source', t.source[lang])}
    </>
  );
};

const EditLead = ({ lead, lang, onClose, onSaved }: { lead: Contact; lang: Lang; onClose: () => void; onSaved: () => Promise<void> }) => {
  const [f, setF] = useState<LeadForm>({ name: lead.name ?? '', company: lead.company ?? '', email: lead.email ?? '', phone: lead.phone ?? '', project_summary: lead.project_summary ?? '', source: lead.source ?? '' });
  const [nameError, setNameError] = useState(false);
  const [saving, setSaving] = useState(false);
  const submit = async () => {
    if (!f.name.trim()) return setNameError(true);
    setSaving(true);
    const r = await updateLead(lead.id, f as LeadFieldsInput);
    setSaving(false);
    if (!r.ok) return void toast.error(failMessage(r, lang));
    toast.success(t.edited[lang]);
    await onSaved();
  };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4" onClick={onClose}>
      <div className="nebu-modal w-full max-w-xl max-h-full overflow-y-auto rounded-lg border border-border bg-card p-5 space-y-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-2">
          <h2 className="text-lg font-bold text-foreground">{t.editTitle[lang]}</h2>
          <button onClick={onClose} aria-label="close" className="p-1 text-muted-foreground hover:text-foreground"><X size={18} /></button>
        </div>
        <LeadFields f={f} setF={setF} saving={saving} nameError={nameError} setNameError={setNameError} lang={lang} />
        <div className="flex gap-2">
          <Button onClick={submit} loading={saving}>{t.save[lang]}</Button>
          <Button variant="ghost" disabled={saving} onClick={onClose}>{t.cancel[lang]}</Button>
        </div>
      </div>
    </div>
  );
};

const AddLead = ({ lang, canKeep, onDone }: { lang: Lang; canKeep: boolean; onDone: (toPool: boolean) => Promise<void> }) => {
  const empty = { name: '', company: '', email: '', phone: '', project_summary: '', source: '' };
  const [f, setF] = useState(empty);
  const [toPool, setToPool] = useState(true);
  const [nameError, setNameError] = useState(false);
  const [saving, setSaving] = useState(false);
  const submit = async () => {
    if (!f.name.trim()) return setNameError(true);
    setSaving(true);
    const pool = canKeep ? toPool : true;
    const r = await createLead(f, pool);
    setSaving(false);
    if (!r.ok) return void toast.error(failMessage(r, lang));
    toast.success(t.added[lang]);
    setF(empty);
    await onDone(pool);
  };

  return (
    <div className="rounded-lg border border-border bg-card p-4 space-y-4 max-w-xl">
      <LeadFields f={f} setF={setF} saving={saving} nameError={nameError} setNameError={setNameError} lang={lang} />
      {canKeep && (
        <div className="flex gap-1">
          {[true, false].map((v) => (
            <button
              key={String(v)}
              onClick={() => setToPool(v)}
              className={`px-3 py-1.5 rounded text-xs border transition-colors ${toPool === v ? 'bg-primary text-primary-foreground border-primary' : 'border-border text-muted-foreground hover:text-foreground'}`}
            >
              {(v ? t.toPool : t.toMine)[lang]}
            </button>
          ))}
        </div>
      )}
      <Button onClick={submit} loading={saving} className="gap-1.5">
        <Plus size={14} />
        {t.save[lang]}
      </Button>
    </div>
  );
};

export default LeadsPage;
