import { useCachedState } from '@/utils/dataCache';
import { Select } from '@/components/ui/Select';
import PageLoading from '@/components/brand/PageLoading';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import { AdminService, type TeamProfile } from '@/services/AdminService';
import { isTeamEmail } from '@/utils/roleAccess';

type Lang = 'en' | 'es';

// Mismos roles que acepta el servidor (server/roleGrant.js). Cliente no está: entra por invitación.
const ROLES = ['admin', 'socio', 'dev', 'vendedor', 'marketing', 'disenadora', 'finanzas'] as const;
const label: Record<string, Record<Lang, string>> = {
  admin: { en: 'Admin', es: 'Admin' }, socio: { en: 'Partner', es: 'Socio' }, dev: { en: 'Dev', es: 'Dev' },
  vendedor: { en: 'Sales', es: 'Vendedor' }, marketing: { en: 'Marketing', es: 'Marketing' },
  disenadora: { en: 'Designer', es: 'Diseñadora' }, finanzas: { en: 'Finance', es: 'Finanzas' },
};
const WARN: Record<string, Record<Lang, string>> = {
  admin: { en: 'Admin sees and can change EVERYTHING, including roles and money.', es: 'Admin ve y puede cambiar TODO, incluidos los roles y el dinero.' },
  socio: { en: 'Partner role: broad access to the business.', es: 'Rol socio: acceso amplio al negocio.' },
};

const t = {
  title: { en: 'Roles', es: 'Roles' },
  subtitle: { en: 'Give or change the role of someone on the team. They are notified.', es: 'Otorga o cambia el rol de alguien del equipo. Se le avisa.' },
  none: { en: 'No role yet', es: 'Sin rol todavía' },
  asked: { en: 'Asked for', es: 'Pidió' },
  pendingTitle: { en: 'Pending requests', es: 'Solicitudes pendientes' },
  everyone: { en: 'Everyone else', es: 'El resto del equipo' },
  reject: { en: 'Reject', es: 'Rechazar' },
  rejected: { en: 'Request rejected.', es: 'Solicitud rechazada.' },
  you: { en: 'You', es: 'Tú' },
  needsMail: { en: 'Needs a @nebustudio.com email', es: 'Necesita correo @nebustudio.com' },
  pick: { en: 'Choose a role…', es: 'Elige un rol…' },
  confirm: { en: 'Confirm', es: 'Confirmar' },
  cancel: { en: 'Cancel', es: 'Cancelar' },
  done: { en: 'Role updated.', es: 'Rol actualizado.' },
  loadFail: { en: 'Could not load the team.', es: 'No se pudo cargar el equipo.' },
  failed: { en: 'Could not change the role.', es: 'No se pudo cambiar el rol.' },
  revoke: { en: 'Remove access', es: 'Quitar acceso' },
  revokeWarn: { en: 'They lose access now. Their leads and deals stay in their name until you reassign them.', es: 'Pierde el acceso ahora. Sus leads y deals se quedan a su nombre hasta que los reasignes.' },
  revoked: { en: 'Access removed.', es: 'Acceso quitado.' },
  del: { en: 'Delete person', es: 'Eliminar persona' },
  delWarn: { en: 'This deletes their account for good and cannot be undone. If they have history here, use Remove access instead.', es: 'Se elimina su cuenta para siempre y no se puede deshacer. Si ya tiene historial aquí, usa Quitar acceso.' },
  deleted: { en: 'Person deleted.', es: 'Persona eliminada.' },
  delCodes: {
    has_projects: { en: 'They own Wyrd projects, so the account cannot be deleted. Remove their access instead.', es: 'Tiene proyectos en Wyrd, así que no se puede eliminar la cuenta. Quítale el acceso.' },
    has_activity: { en: 'They have history in the CRM (tasks, messages, leads or deals), so the account cannot be deleted. Remove their access instead.', es: 'Tiene historial en el CRM (tareas, mensajes, leads o deals), así que no se puede eliminar la cuenta. Quítale el acceso.' },
    is_admin: { en: "Remove this admin's access first.", es: 'Primero quítale el acceso a este admin.' },
  } as Record<string, Record<Lang, string>>,
};

const RolesPage = () => {
  const { lang } = useLanguage();
  const { user } = useAuth();
  const [users, setUsers] = useCachedState<TeamProfile[] | null>('roles:users', null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    try { setUsers(await AdminService.getTeam()); } catch { setFailed(true); }
  }, []);
  useEffect(() => { load(); }, [load]);

  // Los que piden rol (sin rol aún) primero.
  const sorted = useMemo(() => [...(users ?? [])].sort((a, b) => Number(!!a.role) - Number(!!b.role) || (a.full_name ?? a.email ?? '').localeCompare(b.full_name ?? b.email ?? '')), [users]);

  const pendingList = sorted.filter((u) => !u.role && u.pending_role);
  const others = sorted.filter((u) => !(!u.role && u.pending_role));

  if (failed) return <p className="text-sm text-muted-foreground py-10 text-center">{t.loadFail[lang]}</p>;
  if (!users) return <PageLoading />;

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold text-foreground">{t.title[lang]}</h1>
        <p className="text-sm text-muted-foreground mt-1">{t.subtitle[lang]}</p>
      </div>
      {pendingList.length > 0 && (
        <section className="space-y-2" aria-label={t.pendingTitle[lang]}>
          <h2 className="text-sm font-semibold text-foreground">{t.pendingTitle[lang]} ({pendingList.length})</h2>
          {pendingList.map((u) => <RoleRow key={u.id} u={u} isSelf={u.id === user?.id} lang={lang} onChanged={load} />)}
        </section>
      )}
      <section className="space-y-2">
        {pendingList.length > 0 && <h2 className="text-sm font-semibold text-foreground">{t.everyone[lang]}</h2>}
        {others.map((u) => <RoleRow key={u.id} u={u} isSelf={u.id === user?.id} lang={lang} onChanged={load} />)}
      </section>
    </div>
  );
};

const RoleRow = ({ u, isSelf, lang, onChanged }: { u: TeamProfile; isSelf: boolean; lang: Lang; onChanged: () => void }) => {
  // Quien pidió un rol ya trae ese rol puesto en el selector, con «Confirmar» al lado: aprobar es un clic.
  const asking = !u.role && !!u.pending_role;
  const [pick, setPick] = useState(asking ? (u.pending_role as string) : '');
  const [busy, setBusy] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const teamMail = isTeamEmail(u.email);

  const apply = async () => {
    setBusy(true);
    try {
      await AdminService.grantRole(u.id, pick);
      toast.success(t.done[lang]);
      setPick('');
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : t.failed[lang]);
    } finally {
      setBusy(false);
    }
  };

  const rejectRequest = async () => {
    setBusy(true);
    try {
      await AdminService.decideRole(u.id, 'reject');
      toast.success(t.rejected[lang]);
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : t.failed[lang]);
    } finally {
      setBusy(false);
    }
  };

  const revoke = async () => {
    setBusy(true);
    try {
      await AdminService.revokeRole(u.id);
      toast.success(t.revoked[lang]);
      setRevoking(false);
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : t.failed[lang]);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      await AdminService.deleteUser(u.id);
      toast.success(t.deleted[lang]);
      onChanged();
    } catch (e) {
      const code = (e as { code?: string }).code;
      toast.error((code && t.delCodes[code]?.[lang]) || (e instanceof Error && e.message ? e.message : t.failed[lang]));
      setDeleting(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-lg border border-border bg-card p-3 flex flex-wrap items-center gap-3">
      <div className="min-w-0 flex-1">
        <p className="font-medium text-foreground truncate">{u.full_name || u.email || '—'}</p>
        <p className="text-xs text-muted-foreground truncate">{u.email}</p>
      </div>
      <div className="text-xs">
        <span className="inline-block rounded border border-border px-2 py-0.5 text-foreground">{u.role ? label[u.role]?.[lang] ?? u.role : t.none[lang]}</span>
        {!u.role && u.pending_role && <span className="ml-2 text-muted-foreground">{t.asked[lang]}: {label[u.pending_role]?.[lang] ?? u.pending_role}</span>}
      </div>
      {isSelf ? (
        <span className="text-xs text-muted-foreground">{t.you[lang]}</span>
      ) : !teamMail ? (
        <span className="text-xs text-muted-foreground">{t.needsMail[lang]}</span>
      ) : (
        <div className="flex items-center gap-2">
          <Select value={pick} onChange={(e) => setPick(e.target.value)} disabled={busy} aria-label={`${t.title[lang]} ${u.email}`} className="h-8 rounded-md border border-border bg-background px-2 text-sm text-foreground">
            <option value="">{t.pick[lang]}</option>
            {ROLES.filter((r) => r !== u.role).map((r) => <option key={r} value={r}>{label[r][lang]}</option>)}
          </Select>
          {pick && (
            <>
              <Button size="sm" variant={WARN[pick] ? 'destructive' : 'default'} onClick={apply} disabled={busy}>{t.confirm[lang]}</Button>
              {asking && <Button size="sm" variant="outline" onClick={rejectRequest} disabled={busy}>{t.reject[lang]}</Button>}
              {(!asking || pick !== u.pending_role) && <Button size="sm" variant="ghost" onClick={() => setPick(asking ? (u.pending_role as string) : '')} disabled={busy}>{t.cancel[lang]}</Button>}
            </>
          )}
        </div>
      )}
      {!isSelf && u.role && (
        revoking ? (
          <div className="flex items-center gap-2">
            <Button size="sm" variant="destructive" onClick={revoke} disabled={busy}>{t.confirm[lang]}</Button>
            <Button size="sm" variant="ghost" onClick={() => setRevoking(false)} disabled={busy}>{t.cancel[lang]}</Button>
          </div>
        ) : (
          <button onClick={() => setRevoking(true)} disabled={busy} className="text-xs underline text-muted-foreground hover:text-red-500">{t.revoke[lang]}</button>
        )
      )}
      {!isSelf && (
        deleting ? (
          <div className="flex items-center gap-2">
            <Button size="sm" variant="destructive" onClick={remove} disabled={busy}>{t.confirm[lang]}</Button>
            <Button size="sm" variant="ghost" onClick={() => setDeleting(false)} disabled={busy}>{t.cancel[lang]}</Button>
          </div>
        ) : (
          <button onClick={() => setDeleting(true)} disabled={busy} className="text-xs underline text-muted-foreground hover:text-red-500">{t.del[lang]}</button>
        )
      )}
      {revoking && <p className="basis-full text-xs text-red-500">{t.revokeWarn[lang]}</p>}
      {deleting && <p className="basis-full text-xs text-red-500">{t.delWarn[lang]}</p>}
      {pick && WARN[pick] && <p className="basis-full text-xs text-red-500">{WARN[pick][lang]}</p>}
    </div>
  );
};

export default RolesPage;
