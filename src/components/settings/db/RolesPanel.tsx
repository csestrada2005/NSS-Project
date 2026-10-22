import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Plus, Trash2, X, Users, Info } from 'lucide-react';
import { platformService, type ProjectRolesState, type ProjectFichaTable, type ProjectLinkable } from '@/services/PlatformService';
import { wyrdToast as toast } from '@/utils/wyrdToast';
import LoadingSquares from '../../brand/LoadingSquares';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import type { ForgeKey } from '@/i18n/forge/en';
import { wyrdPrompt, wyrdConfirm } from '@/components/ui/wyrdDialog';
import { WyrdSelect } from '@/components/ui/WyrdSelect';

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
  const roleRef = useRef(role);
  roleRef.current = role;
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [fichas, setFichas] = useState<string[]>([]);
  const [extra, setExtra] = useState<Record<string, Record<string, string>>>({});

  const load = useCallback(async () => {
    if (!projectId) { setState(null); return; }
    setLoading(true);
    try {
      const next = await platformService.getProjectRoles(projectId);
      // El rol por defecto se elige junto con los datos (antes, un efecto
      // después del primer pintado dejaba el menú vacío un instante): el
      // primero que no sea admin si ya hay un admin; si no, admin.
      if (next.status === 'ready') {
        const hasAdmin = next.users.some((u) => u.roles.includes('admin'));
        const first = hasAdmin ? next.roles.find((r) => r !== 'admin') ?? next.roles[0]
          : (next.roles.includes('admin') ? 'admin' : next.roles[0]);
        const prev = roleRef.current;
        const chosen = prev && next.roles.includes(prev) ? prev : first;
        setRole(chosen);
        setFichas(defaultFichas(next.fichas, chosen));
      }
      setState(next);
    } catch {
      setState({ status: 'error' });
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => { void load(); }, [load]);

  const ready = state?.status === 'ready' ? (state as Ready) : null;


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
        email: email.trim(), password, role, name: (fichas.length > 0 && name.trim()) || undefined, phone: (fichas.length > 0 && phone.trim()) || undefined, fichas, extra,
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

  // «Vincular»: ver primero qué se junta, confirmar después.
  const link = async (item: ProjectLinkable) => {
    if (!projectId) return;
    setBusy(true);
    try {
      const plan = await platformService.previewProjectLink(projectId, item);
      const items = plan.orphanRows.map((r) => `${r.count} ${r.table}`).join(', ') || '—';
      const ok = await wyrdConfirm({
        title: t('roles.link.confirmTitle', { email: plan.email }),
        message: t(`roles.link.confirm.${plan.mode}` as ForgeKey, { email: plan.email, items }),
        confirmLabel: t('roles.link.button'),
        danger: plan.mode !== 'link',
      });
      if (!ok) return;
      await platformService.linkProjectFicha(projectId, item);
      toast.success(t('roles.link.done'));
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
      {!ready.users.some((u) => u.roles.includes('admin')) && (
        <div className="rounded-xl p-4 border border-amber-500/40 bg-amber-950/20 text-sm text-amber-200 flex gap-2">
          <Info size={16} className="shrink-0 mt-0.5" />
          <span>{t('roles.noAdmin')}</span>
        </div>
      )}
      <div className="bg-background/50 rounded-xl p-4 border border-border border-l-4 border-l-primary space-y-1.5">
        <p className="text-sm text-foreground">{t('roles.intro', { roles: ready.roles.map((r) => ready.roleNames?.[r] ?? r).join(', ') })}</p>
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
                    <WyrdSelect size="sm" disabled={busy} value="" placeholder={t('roles.addRole')} ariaLabel={t('roles.addRole')}
                      options={missing.map((r) => ({ value: r, label: r }))}
                      onChange={(r) => void toggleRole(u.id, r, true)} />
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

      {(ready.linkable ?? []).length > 0 && (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold text-foreground flex items-center gap-2"><Users size={14} />{t('roles.link.title')}</h3>
          <p className="text-xs text-muted-foreground">{t('roles.link.intro')}</p>
          <ul className="divide-y divide-border rounded-lg border border-border">
            {(ready.linkable ?? []).map((l) => (
              <li key={`${l.table}:${l.orphanId}`} className="flex flex-wrap items-center gap-2 px-3 py-2">
                <span className="text-sm text-foreground mr-auto break-all">{l.email}</span>
                <button type="button" disabled={busy} onClick={() => void link(l)}
                  className="text-xs px-3 py-1.5 rounded-md border border-border hover:bg-accent disabled:opacity-50">
                  {t('roles.link.button')}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="space-y-3 rounded-lg border border-border p-4">
        <h3 className="text-sm font-semibold text-foreground flex items-center gap-2"><Plus size={14} />{t('roles.create')}</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <input className={inputCls} type="email" placeholder={t('roles.email')} value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
          <WyrdSelect className="w-full" value={role} ariaLabel={t('roles.role')}
            options={ready.roles.map((r) => ({ value: r, label: r }))} onChange={changeRole} />
          <input className={inputCls} type="text" placeholder={t('roles.password')} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
          {/* Nombre y teléfono sólo alimentan la ficha ligada al usuario: sin ficha no hacen nada. */}
          {fichas.length > 0 && (
            <>
              <input className={inputCls} type="text" placeholder={needs.has('name') ? `${t('roles.name')} *` : t('roles.name')} value={name} onChange={(e) => setName(e.target.value)} />
              <input className={inputCls} type="tel" placeholder={needs.has('phone') ? `${t('roles.phone')} *` : t('roles.phone')} value={phone} onChange={(e) => setPhone(e.target.value)} />
            </>
          )}
        </div>
        <p className="text-xs text-muted-foreground">{t('roles.passwordNote')}</p>

        {/* La ficha enlazada (p. ej. clientes del paciente) se crea sola según el
            rol; sin casilla (Samuel, 2026-10-14). Sólo se piden sus obligatorios. */}
        {asked.length > 0 && (
          <div className="space-y-2">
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
