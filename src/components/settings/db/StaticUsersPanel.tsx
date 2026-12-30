import { useCallback, useEffect, useRef, useState } from 'react';
import { Users } from 'lucide-react';
import LoadingSquares from '../../brand/LoadingSquares';
import { platformService } from '@/services/PlatformService';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { StaticGoogleOwn } from './StaticGoogleOwn';
import { wyrdToast as toast } from '@/utils/wyrdToast';
import { wyrdConfirm, wyrdPrompt } from '@/components/ui/wyrdDialog';

type Status = NonNullable<Awaited<ReturnType<typeof platformService.staticAuthStatus>>>;
type Page = NonNullable<Awaited<ReturnType<typeof platformService.staticAuthUsers>>>;

const day = (iso: string | null, lang: string) => (iso ? new Date(iso).toLocaleDateString(lang) : null);

/**
 * D3: Ajustes → Base de datos → Usuarios de un sitio importado. Cuentas apagadas: lo dice. Encendidas: cuántos usuarios hay, la lista de
 * SOLO LECTURA (correo, registro, último acceso; 50 por página) y el interruptor «Permitir que cualquiera se registre». Sin borrar usuarios.
 */
export function StaticUsersPanel({ projectId }: { projectId: string | null }) {
  const { t, lang } = useForgeLang();
  const [status, setStatus] = useState<Status | null | undefined>(undefined);   // undefined = leyendo; null = no se pudo leer
  const [data, setData] = useState<Page | null>(null);
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const mailTried = useRef(false);

  const load = useCallback(async () => {
    if (!projectId) return;
    let st = await platformService.staticAuthStatus(projectId);
    // D3b: con cuentas encendidas y Wyrd con qué enviar, el correo se activa solo (una vez por apertura); si falla, se dice abajo.
    if (st?.enabled && st.email.available && !st.email.active && !mailTried.current) {
      mailTried.current = true;
      if (await platformService.staticAuthSetupEmail(projectId)) st = await platformService.staticAuthStatus(projectId);
    }
    setStatus(st);
    if (st?.enabled) setData(await platformService.staticAuthUsers(projectId, page));
  }, [projectId, page]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {                                                              // el chat encendió las cuentas: se vuelve a leer
    const onChange = () => { void load(); };
    window.addEventListener('wyrd:site-db-changed', onChange);
    return () => window.removeEventListener('wyrd:site-db-changed', onChange);
  }, [load]);

  const toggle = async () => {
    if (!projectId || !status || busy) return;
    setBusy(true);
    const confirmed = await platformService.staticAuthSetSignup(projectId, !status.signupOpen);
    setBusy(false);
    if (confirmed === null) toast.error(t('staticAuth.signupFailed'));
    else setStatus({ ...status, signupOpen: confirmed });
  };

  const toggleConfirm = async () => {
    if (!projectId || !status || busy) return;
    setBusy(true);
    const confirmed = await platformService.staticAuthSetConfirmation(projectId, !status.confirmEmail);
    setBusy(false);
    if (confirmed === null) toast.error(t('staticAuth.confirmFailed'));
    else setStatus({ ...status, confirmEmail: confirmed });
  };

  const setAdmin = async (u: Page['users'][number]) => {
    if (!projectId || !u.id || busy) return;
    const next = !u.admin;
    if (next && !(await wyrdConfirm({ message: t('staticAuth.adminConfirm', { email: u.email ?? '' }), confirmLabel: t('staticAuth.adminConfirmLabel') }))) return;
    setBusy(true);
    const confirmed = await platformService.staticAuthSetAdmin(projectId, u.id, next);
    setBusy(false);
    if (confirmed === null) { toast.error(t('staticAuth.adminFailed')); return; }
    setData((d) => (d ? { ...d, users: d.users.map((x) => (x.id === u.id ? { ...x, admin: confirmed } : x)) } : d));
  };

  // D4: contraseña SOLO de administradores (el servidor lo vuelve a comprobar). Sirve para el panel del sitio cuando la cuenta nació con Google.
  const setPassword = async (u: Page['users'][number]) => {
    if (!projectId || !u.id || !u.admin || busy) return;
    const pw = await wyrdPrompt({ message: t('staticAuth.passwordPrompt', { email: u.email ?? '' }), confirmLabel: t('staticAuth.passwordSave'), secret: true });
    if (pw === null) return;
    if (pw.length < 8) { toast.error(t('staticAuth.passwordShort')); return; }
    setBusy(true);
    const r = await platformService.staticAuthSetAdminPassword(projectId, u.id, pw);
    setBusy(false);
    if (r.ok) toast.success(t('staticAuth.passwordSaved'));
    else toast.error(t(r.code === 'WEAK_PASSWORD' ? 'staticAuth.passwordWeak' : r.code === 'BAD_PASSWORD' ? 'staticAuth.passwordShort' : 'staticAuth.passwordFailed'));
  };

  if (status === undefined) return <div className="bg-card border border-border p-5 flex justify-center"><LoadingSquares size={16} /></div>;
  if (status === null) return <div className="bg-card border border-border p-5 text-sm text-muted-foreground">{t('staticAuth.unknown')}</div>;
  if (!status.enabled) {
    return (
      <div className="bg-card border border-border p-5 flex items-center gap-2.5">
        <Users size={16} className="text-muted-foreground shrink-0" />
        <p className="text-sm text-muted-foreground">{t('staticAuth.off')}</p>
      </div>
    );
  }

  const total = data?.total ?? 0;
  const last = Math.max(1, Math.ceil(total / (data?.perPage ?? 50)));
  return (
    <div className="space-y-4">
      <div data-card="users" className="bg-card border border-border overflow-hidden">
        <div className="p-5 space-y-2">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <Users size={15} className="text-muted-foreground" />
              <h3 className="text-sm font-semibold text-foreground tabular-nums">{t('staticAuth.total', { count: total })}</h3>
            </div>
            <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer">
              <Switch checked={status.signupOpen} onCheckedChange={() => void toggle()} disabled={busy} aria-label={t('staticAuth.signup')} />
              {t('staticAuth.signup')}
            </label>
          </div>
          <p className="text-xs text-muted-foreground">{t('staticAuth.signupHint')}</p>
          {data && data.users.length === 0 && <p className="text-sm text-muted-foreground pt-1">{t('staticAuth.empty')}</p>}
        </div>
        {data && data.users.length > 0 && (
          <>
            <div className="overflow-x-auto border-t border-border">
              <table className="text-xs text-foreground w-full">
                <thead>
                  <tr className="bg-muted/60 text-muted-foreground">
                    <th className="text-left px-4 py-2 font-medium">{t('staticAuth.colEmail')}</th>
                    <th className="text-left px-4 py-2 font-medium">{t('staticAuth.colCreated')}</th>
                    <th className="text-left px-4 py-2 font-medium">{t('staticAuth.colLast')}</th>
                    <th className="text-left px-4 py-2 font-medium">{t('staticAuth.colAdmin')}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.users.map((u, i) => (
                    <tr key={`${u.email}-${i}`} className="border-t border-border">
                      <td className="px-4 py-2 font-mono">{u.email ?? '—'}</td>
                      <td className="px-4 py-2 whitespace-nowrap tabular-nums">{day(u.created_at, lang) ?? '—'}</td>
                      <td className="px-4 py-2 whitespace-nowrap tabular-nums">{day(u.last_sign_in_at, lang) ?? t('staticAuth.never')}</td>
                      <td className="px-4 py-2">
                        <div className="flex items-center gap-2.5">
                          <Switch checked={Boolean(u.admin)} onCheckedChange={() => void setAdmin(u)} disabled={busy || !u.id} aria-label={`${t('staticAuth.colAdmin')} ${u.email ?? ''}`} />
                          {u.admin && (
                            <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs" disabled={busy} onClick={() => void setPassword(u)} aria-label={`${t('staticAuth.setPassword')} ${u.email ?? ''}`}>
                              {t('staticAuth.setPassword')}
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {last > 1 && (
              <div className="flex items-center justify-between px-4 py-3 border-t border-border">
                <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((n) => n - 1)}>{t('staticAuth.prev')}</Button>
                <span className="text-xs text-muted-foreground tabular-nums">{t('staticAuth.page', { page })} / {last}</span>
                <Button size="sm" variant="outline" disabled={page >= last} onClick={() => setPage((n) => n + 1)}>{t('staticAuth.next')}</Button>
              </div>
            )}
          </>
        )}
      </div>

      <div data-card="mail" className="bg-card border border-border p-5 space-y-2">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${status.email.active ? 'bg-[#4CC38A]' : 'bg-muted-foreground/40'}`} aria-hidden="true" />
            {t(status.email.active ? 'staticAuth.mailOn' : 'staticAuth.mailOff')}
          </h3>
          <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer">
            <Switch checked={status.confirmEmail} onCheckedChange={() => void toggleConfirm()} disabled={busy || !status.email.active} aria-label={t('staticAuth.confirm')} />
            {t('staticAuth.confirm')}
          </label>
        </div>
        <p className="text-xs text-muted-foreground">{t(status.email.active ? 'staticAuth.confirmHint' : 'staticAuth.mailOffHint')}</p>
      </div>

      <StaticGoogleOwn key={String(status.confirmEmail)} projectId={projectId as string} emailActive={status.email.active} onChanged={() => void load()} />

    </div>
  );
}
