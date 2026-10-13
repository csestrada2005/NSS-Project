import { useState, useEffect, useCallback, useMemo } from 'react';
import { Plus, Trash2, X, Users, Info } from 'lucide-react';
import { platformService, type ProjectRolesState, type ProjectFichaTable } from '@/services/PlatformService';
import { wyrdToast as toast } from '@/utils/wyrdToast';
import LoadingSquares from '../../brand/LoadingSquares';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import type { ForgeKey } from '@/i18n/forge/en';
import { wyrdPrompt } from '@/components/ui/wyrdDialog';

interface RolesPanelProps {
  projectId: string | null | undefined;
}

type Ready = Extract<ProjectRolesState, { status: 'ready' }>;

/**
 * Pestaña "Roles" (2026-10-14, Samuel): crear usuarios con su rol en la base
 * del proyecto sin IA ni SQL — así existe el primer admin. La contraseña la
 * escribe el dueño; la ficha enlazada (p. ej. `clientes` del paciente) se
 * crea sola y sólo se preguntan los obligatorios que Wyrd no sabe rellenar.
 * Los tipos de rol NO se crean aquí: eso se pide a la IA en el chat.
 */
const defaultFichas = (fichas: ProjectFichaTable[], role: string) =>
  fichas.filter((f) => role !== 'admin' || f.profile).map((f) => f.table);

const inputCls = 'w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary';

export function RolesPanel({ projectId }: RolesPanelProps) {
  const { t } = useForgeLang();
  const [state, setState] = useState<ProjectRolesState | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [fichas, setFichas] = useState<string[]>([]);
  const [extra, setExtra] = useState<Record<string, Record<string, string>>>({});

  const load = useCallback(async () => {
    if (!projectId) { setState(null); return; }
    setLoading(true);
    try {
      setState(await platformService.getProjectRoles(projectId));
    } catch {
      setState({ status: 'error' });
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => { void load(); }, [load]);

  const ready = state?.status === 'ready' ? (state as Ready) : null;

  // Rol por defecto: el primero que no sea admin si ya hay un admin; si no, admin.
  useEffect(() => {
    if (!ready || role) return;
    const hasAdmin = ready.users.some((u) => u.roles.includes('admin'));
    const first = hasAdmin ? ready.roles.find((r) => r !== 'admin') ?? ready.roles[0] : (ready.roles.includes('admin') ? 'admin' : ready.roles[0]);
    setRole(first);
    setFichas(defaultFichas(ready.fichas, first));
  }, [ready, role]);

  const errorText = useCallback((err: unknown) => {
    const code = (err as { code?: string })?.code;
    const detail = err instanceof Error ? err.message : String(err);
    const key = `roles.err.${code}` as ForgeKey;
    return code && t(key) !== key ? t(key, { detail }) : t('roles.err.generic', { detail });
  }, [t]);

  const asked = useMemo(
    () => (ready?.fichas ?? []).filter((f) => fichas.includes(f.table) && f.ask.length > 0),
    [ready, fichas]
  );

  const changeRole = (next: string) => {
    setRole(next);
    if (ready) setFichas(defaultFichas(ready.fichas, next));
  };

  const create = async () => {
    if (!projectId || !ready) return;
    setBusy(true);
    try {
      await platformService.createProjectUser(projectId, {
        email: email.trim(), password, role, name: name.trim() || undefined, phone: phone.trim() || undefined, fichas, extra,
      });
      toast.success(t('roles.created'));
      setEmail(''); setPassword(''); setName(''); setPhone(''); setExtra({});
      await load();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const toggleRole = async (userId: string, r: string, assign: boolean) => {
    if (!projectId) return;
    setBusy(true);
    try {
      await platformService.setProjectUserRole(projectId, userId, r, assign);
      await load();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (userId: string, userEmail: string) => {
    if (!projectId) return;
    const typed = await wyrdPrompt({
      title: t('roles.deleteTitle'),
      message: t('roles.deleteMessage', { email: userEmail }),
      placeholder: userEmail,
      confirmLabel: t('roles.delete'),
    });
    if (typed === null) return;
    setBusy(true);
    try {
      await platformService.deleteProjectUser(projectId, userId, typed);
      toast.success(t('roles.deleted'));
      await load();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  if (loading && !state) {
    return <div className="flex justify-center py-10"><LoadingSquares size={20} /></div>;
  }
  if (!state || state.status === 'no-db') {
    return <p className="text-sm text-muted-foreground">{t('roles.noDb')}</p>;
  }
  if (state.status === 'no-roles') {
    return (
      <div className="bg-background/50 rounded-xl p-4 border border-border border-l-4 border-l-primary text-sm text-muted-foreground flex gap-2">
        <Info size={16} className="shrink-0 mt-0.5 text-primary" />
        <span>{t('roles.noRoles')}</span>
      </div>
    );
  }
  if (state.status === 'error' || !ready) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-amber-300">{t('roles.error')}</p>
        <button type="button" onClick={() => void load()} className="text-xs px-3 py-1.5 rounded-md border border-border hover:bg-accent">
          {t('roles.retry')}
        </button>
      </div>
    );
  }

  const needs = new Set(ready.fichas.filter((f) => fichas.includes(f.table)).flatMap((f) => f.needs));
  const canCreate = !busy && email.trim() && password.length >= 8 && role &&
    (!needs.has('name') || name.trim()) && (!needs.has('phone') || phone.trim()) &&
    asked.every((f) => f.ask.every((c) => (extra[f.table]?.[c.name] ?? '').trim()));

  return (
    <div className="space-y-6">
      <div className="bg-background/50 rounded-xl p-4 border border-border border-l-4 border-l-primary space-y-1.5">
        <p className="text-sm text-foreground">{t('roles.intro', { roles: ready.roles.join(', ') })}</p>
        <p className="text-xs text-muted-foreground">{t('roles.loginNote')}</p>
      </div>

      <section className="space-y-2">
        <h3 className="text-sm font-semibold text-foreground flex items-center gap-2"><Users size={14} />{t('roles.users')}</h3>
        {ready.users.length === 0 ? (
          <p className="text-xs text-muted-foreground">{t('roles.noUsers')}</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {ready.users.map((u) => {
              const missing = ready.roles.filter((r) => !u.roles.includes(r));
              return (
                <li key={u.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                  <span className="text-sm text-foreground mr-auto break-all">{u.email}</span>
                  {u.roles.map((r) => (
                    <span key={r} className="inline-flex items-center gap-1 text-xs rounded-full border border-border bg-muted px-2 py-0.5">
                      {r}
                      <button type="button" disabled={busy} aria-label={t('roles.removeRole', { role: r })}
                        onClick={() => void toggleRole(u.id, r, false)} className="hover:text-red-400 disabled:opacity-50">
                        <X size={11} />
                      </button>
                    </span>
                  ))}
                  {missing.length > 0 && (
                    <select disabled={busy} value="" onChange={(e) => e.target.value && void toggleRole(u.id, e.target.value, true)}
                      className="text-xs rounded-md border border-border bg-background px-2 py-1 text-muted-foreground">
                      <option value="">{t('roles.addRole')}</option>
                      {missing.map((r) => <option key={r} value={r}>{r}</option>)}
                    </select>
                  )}
                  <button type="button" disabled={busy} aria-label={t('roles.delete')} title={t('roles.delete')}
                    onClick={() => void remove(u.id, u.email)} className="p-1.5 rounded-md text-muted-foreground hover:text-red-400 hover:bg-accent disabled:opacity-50">
                    <Trash2 size={14} />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="space-y-3 rounded-lg border border-border p-4">
        <h3 className="text-sm font-semibold text-foreground flex items-center gap-2"><Plus size={14} />{t('roles.create')}</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <input className={inputCls} type="email" placeholder={t('roles.email')} value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
          <select className={inputCls} value={role} onChange={(e) => changeRole(e.target.value)} aria-label={t('roles.role')}>
            {ready.roles.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
          <input className={inputCls} type="text" placeholder={t('roles.password')} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
          <input className={inputCls} type="text" placeholder={needs.has('name') ? `${t('roles.name')} *` : t('roles.name')} value={name} onChange={(e) => setName(e.target.value)} />
          <input className={inputCls} type="tel" placeholder={needs.has('phone') ? `${t('roles.phone')} *` : t('roles.phone')} value={phone} onChange={(e) => setPhone(e.target.value)} />
        </div>
        <p className="text-xs text-muted-foreground">{t('roles.passwordNote')}</p>

        {ready.fichas.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs text-muted-foreground">{t('roles.fichas')}</p>
            <div className="flex flex-wrap gap-3">
              {ready.fichas.map((f) => (
                <label key={f.table} className="flex items-center gap-1.5 text-sm text-foreground">
                  <input type="checkbox" checked={fichas.includes(f.table)}
                    onChange={(e) => setFichas((prev) => e.target.checked ? [...prev, f.table] : prev.filter((x) => x !== f.table))} />
                  {f.table}
                </label>
              ))}
            </div>
            {role !== 'admin' && fichas.length === 0 && (
              <p className="text-xs text-amber-300">{t('roles.fichaHint', { role })}</p>
            )}
            {asked.map((f) => (
              <div key={f.table} className="grid gap-2 sm:grid-cols-2">
                {f.ask.map((c) => (
                  <input key={c.name} className={inputCls} placeholder={`${f.table}.${c.name} *`}
                    value={extra[f.table]?.[c.name] ?? ''}
                    onChange={(e) => setExtra((prev) => ({ ...prev, [f.table]: { ...prev[f.table], [c.name]: e.target.value } }))} />
                ))}
              </div>
            ))}
          </div>
        )}

        <button type="button" disabled={!canCreate} onClick={() => void create()}
          className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary/90 disabled:opacity-50">
          {busy ? <LoadingSquares size={14} /> : <Plus size={14} />}
          {t('roles.create')}
        </button>
      </section>
    </div>
  );
}
