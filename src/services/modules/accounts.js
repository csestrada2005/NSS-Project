/**
 * Módulo "accounts" (cuentas) — el primero de los módulos de infraestructura.
 *
 * Archivos y SQL FIJOS que escribe Wyrd, nunca la IA. Reglas del módulo
 * (las vigila server/modules.test.js):
 *  - sólo importa react, react-router-dom, otras piezas del módulo y
 *    `{ supabase } from '@/lib/supabase'`; nunca createClient ni llaves;
 *  - el SQL es idempotente (aplicarlo dos veces no falla);
 *  - ninguna política abre escritura a `user_roles`: los roles los asigna el
 *    servidor de Wyrd (pestaña Roles) con la llave de servicio.
 *
 * Sin dependencias de texto con backticks ni `${`: se escriben con String.raw.
 */

const AUTH_CONTEXT = String.raw`import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { supabase } from '@/lib/supabase';

/** Nombre del rol tal como está en la base (id de public.roles). */
export type AppRole = string;

type Session = { user: { id: string; email?: string | null } };

interface AuthState {
  session: Session | null;
  roles: AppRole[];
  /** true hasta saber si hay sesión Y cuáles son sus roles (así no parpadea el login). */
  loading: boolean;
  hasRole: (role: AppRole) => boolean;
  /** null si entró; si no, el mensaje para mostrar. */
  signIn: (email: string, password: string) => Promise<string | null>;
  /** null si se envió el correo de confirmación; si no, el mensaje para mostrar. */
  signUp: (email: string, password: string) => Promise<string | null>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [roles, setRoles] = useState<AppRole[]>([]);
  const [loading, setLoading] = useState<boolean>(Boolean(supabase));
  const loadedFor = useRef<string | null>(null);

  useEffect(() => {
    const client = supabase;
    if (!client) return;
    let alive = true;

    const load = async (next: Session | null) => {
      if (!next) {
        loadedFor.current = null;
        if (alive) { setSession(null); setRoles([]); setLoading(false); }
        return;
      }
      // Renovar el token no vuelve a pedir los roles ni apaga el panel.
      if (loadedFor.current === next.user.id) { if (alive) setSession(next); return; }
      if (alive) setLoading(true);
      const { data, error } = await client.from('user_roles').select('role').eq('user_id', next.user.id);
      if (!alive) return;
      loadedFor.current = next.user.id;
      setSession(next);
      setRoles(error ? [] : (data ?? []).map((row: { role: string }) => row.role));
      setLoading(false);
    };

    // Primero el oyente, luego getSession; dentro del oyente no se espera a Supabase.
    const { data: sub } = client.auth.onAuthStateChange((_event, next) => {
      setTimeout(() => { void load(next); }, 0);
    });
    void client.auth.getSession().then(({ data }) => load(data.session));
    return () => { alive = false; sub.subscription.unsubscribe(); };
  }, []);

  const value: AuthState = {
    session,
    roles,
    loading,
    hasRole: (role) => roles.includes(role),
    signIn: async (email, password) => {
      if (!supabase) return 'El inicio de sesión funciona en el sitio publicado.';
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      return error ? 'Correo o contraseña incorrectos.' : null;
    },
    signUp: async (email, password) => {
      if (!supabase) return 'Crear la cuenta funciona en el sitio publicado.';
      const { error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: window.location.origin + '/login' } });
      return error ? 'No pudimos crear la cuenta. Revisa el correo y que la contraseña tenga al menos 8 caracteres.' : null;
    },
    signOut: async () => { await supabase?.auth.signOut(); },
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth debe usarse dentro de <AuthProvider>');
  return ctx;
}
`;

const SAFE_NEXT = String.raw`/**
 * Destino interno tras iniciar sesión. Sólo rutas del propio sitio: empieza con
 * "/" y el segundo carácter no es "/" ni "\" (el navegador trata "//x.com" y
 * "/\x.com" como otro sitio); cualquier carácter de control se rechaza porque
 * el navegador lo borra y "/<tab>/x.com" se vuelve "//x.com".
 */
export function safeNext(raw: string | null | undefined): string {
  if (typeof raw !== 'string' || raw.length > 2000) return '/';
  if (!raw.startsWith('/') || raw[1] === '/' || raw[1] === '\\') return '/';
  if (/[\u0000-\u001f\u007f]/.test(raw)) return '/';
  return raw;
}
`;

const HEADER_OFFSET = String.raw`import { useEffect, useState } from 'react';

/** Alto del header cuando es fijo (un header fijo no reserva espacio y taparía la página); 0 si el header fluye con la página. */
export function useHeaderOffset(): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const header = document.querySelector('header');
    if (!header) return;
    const read = () => setHeight(getComputedStyle(header).position === 'fixed' ? header.getBoundingClientRect().height : 0);
    read();
    window.addEventListener('resize', read);
    return () => window.removeEventListener('resize', read);
  }, []);
  return height;
}
`;

const LOGIN_FORM = String.raw`import { useState, type FormEvent } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from './AuthContext';
import { useHeaderOffset } from './headerOffset';
import manifest from '../manifest.json';

// Crear cuenta sólo en la modalidad «clientes» (en «admin» el registro público está apagado). Proyecto sin modalidad: no se ofrece.
const CAN_SIGN_UP = (manifest as { modules?: { accounts?: { mode?: string } } }).modules?.accounts?.mode === 'clientes';

const field = 'w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary';

/** Formulario de acceso. Se muestra EN SU LUGAR: la dirección no cambia, así que al entrar se ve la página que se quería abrir. */
export function LoginForm() {
  const { signIn, signUp } = useAuth();
  const offset = useHeaderOffset();
  const [mode, setMode] = useState<'login' | 'forgot' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    if (mode === 'login') {
      setMessage(await signIn(email.trim(), password));
    } else if (mode === 'signup') {
      const failed = await signUp(email.trim(), password);
      // Misma respuesta exista o no el correo: no revela quién tiene cuenta.
      if (failed) setMessage(failed); else setSent(true);
    } else if (!supabase) {
      setMessage('Recuperar la contraseña funciona en el sitio publicado.');
    } else {
      await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin + '/reset-password' });
      // Misma respuesta exista o no el correo: no revela quién tiene cuenta.
      setMessage('Si el correo tiene una cuenta, te enviamos un enlace para crear una contraseña nueva.');
    }
    setBusy(false);
  };

  // Cuenta pedida: el formulario se va y queda el aviso (como en las reservas).
  if (sent) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center px-4 py-10" style={{ marginTop: offset }}>
        <div role="status" className="w-full max-w-sm space-y-3 rounded-lg border border-border bg-muted p-6 text-center text-foreground">
          <h1 className="text-xl font-semibold">Revisa tu correo</h1>
          <p className="text-sm text-muted-foreground">Te mandamos un correo para activar tu cuenta. Abre tu bandeja (y el spam) y toca el botón para confirmarla.</p>
          <button type="button" onClick={() => { setSent(false); setMode('login'); setMessage(null); }} className="text-sm text-muted-foreground underline">Volver a iniciar sesión</button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-[60vh] items-center justify-center px-4 py-10" style={{ marginTop: offset }}>
      <form onSubmit={submit} className="w-full max-w-sm space-y-4">
        <h1 className="text-2xl font-semibold text-foreground">{mode === 'login' ? 'Iniciar sesión' : mode === 'signup' ? 'Crear cuenta' : 'Recuperar contraseña'}</h1>
        <label className="block space-y-1 text-sm text-foreground">
          <span>Correo</span>
          <input className={field} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        {mode !== 'forgot' && (
          <label className="block space-y-1 text-sm text-foreground">
            <span>Contraseña</span>
            <input className={field} type="password" autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} minLength={mode === 'signup' ? 8 : undefined} required value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
        )}
        {message && <p role="alert" className="text-sm text-muted-foreground">{message}</p>}
        <button type="submit" disabled={busy} className="w-full rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-60">
          {mode === 'login' ? 'Entrar' : mode === 'signup' ? 'Crear cuenta' : 'Enviar enlace'}
        </button>
        <button type="button" onClick={() => { setMode(mode === 'login' ? 'forgot' : 'login'); setMessage(null); }} className="w-full text-sm text-muted-foreground underline">
          {mode === 'login' ? '¿Olvidaste tu contraseña?' : 'Volver a iniciar sesión'}
        </button>
        {CAN_SIGN_UP && mode !== 'signup' && (
          <button type="button" onClick={() => { setMode('signup'); setMessage(null); }} className="w-full text-sm text-muted-foreground underline">
            ¿No tienes cuenta? Crear cuenta
          </button>
        )}
      </form>
    </div>
  );
}

export default LoginForm;
`;

const LOADING = String.raw`<div className="flex min-h-[60vh] items-center justify-center text-sm text-muted-foreground">Cargando…</div>`;

const REQUIRE_AUTH = `import { Outlet } from 'react-router-dom';
import { useAuth } from './AuthContext';
import { LoginForm } from './LoginForm';

/** Cualquier persona con sesión. Sin sesión: el acceso EN SU LUGAR. Esconde pantallas; la base de datos es la que protege los datos (RLS). */
export function RequireAuth() {
  const { session, loading } = useAuth();
  if (loading) return ${LOADING};
  if (!session) return <LoginForm />;
  return <Outlet />;
}

export default RequireAuth;
`;

const REQUIRE_ROLE = `import { Outlet } from 'react-router-dom';
import { useAuth, type AppRole } from './AuthContext';
import { LoginForm } from './LoginForm';

/**
 * Sólo quien tenga alguno de los roles de "allow". Esconde pantallas; NO protege
 * datos: cada tabla que lea la página debe tener RLS con has_role(auth.uid(), '<rol>').
 */
export function RequireRole({ allow }: { allow: AppRole[] }) {
  const { session, roles, loading } = useAuth();
  if (loading) return ${LOADING};
  if (!session) return <LoginForm />;
  if (!roles.some((role) => allow.includes(role))) {
    return <div className="mx-auto max-w-md p-8 text-center text-foreground">Tu cuenta no tiene acceso a esta sección.</div>;
  }
  return <Outlet />;
}

export default RequireRole;
`;

const LOGIN_PAGE = `import { Navigate, useSearchParams } from 'react-router-dom';
import { useAuth } from './AuthContext';
import { LoginForm } from './LoginForm';
import { safeNext } from './safeNext';

/**
 * Ruta /login: UN solo acceso para todos los roles. Con sesión, vuelve a la página que se intentaba abrir (?next=, sólo
 * rutas internas); sin ?next, lleva al panel de su rol (admin → /admin, cliente → /cliente, otro rol → /<rol con guiones>, la zona que
 * Wyrd le arma al crearlo) y sin rol, al inicio.
 */
export default function LoginPage() {
  const { session, roles, loading } = useAuth();
  const [params] = useSearchParams();
  if (loading) return ${LOADING};
  if (session) {
    const next = params.get('next');
    const panel = roles.includes('admin') ? '/admin' : roles.includes('cliente') ? '/cliente' : roles.length > 0 ? '/' + roles[0].replace(/_/g, '-') : '/';
    return <Navigate to={next ? safeNext(next) : panel} replace />;
  }
  return <LoginForm />;
}
`;

const RESET_PASSWORD = String.raw`import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useHeaderOffset } from './headerOffset';
import { supabase } from '@/lib/supabase';
import { useAuth } from './AuthContext';

const field = 'w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary';

/** Ruta pública /reset-password: aquí llega el enlace del correo de recuperación. */
export default function ResetPassword() {
  const { session, loading } = useAuth();
  const navigate = useNavigate();
  const offset = useHeaderOffset();
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!supabase) return <p style={{ marginTop: offset }} className="p-8 text-center text-sm text-muted-foreground">Recuperar la contraseña funciona en el sitio publicado.</p>;
  if (loading) return <p style={{ marginTop: offset }} className="p-8 text-center text-sm text-muted-foreground">Cargando…</p>;
  if (!session) {
    return (
      <p style={{ marginTop: offset }} className="p-8 text-center text-sm text-foreground">
        El enlace venció o ya se usó. Pide uno nuevo desde <Link to="/login" className="underline">Iniciar sesión</Link>.
      </p>
    );
  }

  const client = supabase;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (password.length < 8) { setError('La contraseña debe tener al menos 8 caracteres.'); return; }
    if (password !== again) { setError('Las contraseñas no coinciden.'); return; }
    setBusy(true);
    const { error: failed } = await client.auth.updateUser({ password });
    if (failed) { setError('No se pudo cambiar la contraseña. Pide un enlace nuevo.'); setBusy(false); return; }
    await client.auth.signOut();
    navigate('/login', { replace: true });
  };

  return (
    <div className="flex min-h-[60vh] items-center justify-center px-4 py-10" style={{ marginTop: offset }}>
      <form onSubmit={submit} className="w-full max-w-sm space-y-4">
        <h1 className="text-2xl font-semibold text-foreground">Nueva contraseña</h1>
        <label className="block space-y-1 text-sm text-foreground">
          <span>Contraseña</span>
          <input className={field} type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <label className="block space-y-1 text-sm text-foreground">
          <span>Repite la contraseña</span>
          <input className={field} type="password" autoComplete="new-password" required value={again} onChange={(e) => setAgain(e.target.value)} />
        </label>
        {error && <p role="alert" className="text-sm text-muted-foreground">{error}</p>}
        <button type="submit" disabled={busy} className="w-full rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-60">Guardar contraseña</button>
      </form>
    </div>
  );
}
`;

/**
 * SQL idempotente. El enum nace con admin y cliente (casi todo sitio con panel
 * los usa); un rol nuevo es OTRA migración de Wyrd (roleMigration). has_role
 * recibe app_role: una política con un rol mal escrito falla al crearse.
 */
const SQL_V2 = `-- Wyrd · módulo de cuentas 2.0.0: roles como TABLA (idempotente: se puede aplicar más de una vez).
-- Antes el rol era el enum app_role; ahora cada rol es una fila de public.roles y los nuevos no necesitan ALTER TYPE.
-- (Sin DROP a propósito: el usuario aplica este SQL y un DROP le pediría la confirmación de borrado.)
create table if not exists public.roles (
  id text primary key,
  nombre text not null
);

insert into public.roles (id, nombre) values ('admin', 'Administrador'), ('cliente', 'Cliente')
  on conflict (id) do nothing;

-- Proyectos que venían con el enum: sus roles pasan a la tabla.
do $$ begin
  if exists (select 1 from pg_type where typname = 'app_role') then
    insert into public.roles (id, nombre)
      select e.enumlabel, initcap(replace(e.enumlabel, '_', ' '))
      from pg_enum e join pg_type t on t.oid = e.enumtypid
      where t.typname = 'app_role'
      on conflict (id) do nothing;
  end if;
end $$;

alter table public.roles enable row level security;

-- Lectura para quien tiene sesión; ninguna escritura desde el navegador (sólo el servidor de Wyrd, con la llave de servicio).
do $$ begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'roles' and policyname = 'read roles'
  ) then
    create policy "read roles" on public.roles for select to authenticated using (true);
  end if;
end $$;

-- user_roles.role: de enum a texto, con llave a roles.
do $$ begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'user_roles' and column_name = 'role' and data_type = 'USER-DEFINED'
  ) then
    alter table public.user_roles alter column role type text using role::text;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'user_roles_role_fkey') then
    alter table public.user_roles
      add constraint user_roles_role_fkey foreign key (role) references public.roles (id) on delete restrict;
  end if;
end $$;

create or replace function public.has_role(_user_id uuid, _role text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
$$;

revoke all on function public.has_role(uuid, text) from public;
grant execute on function public.has_role(uuid, text) to authenticated, service_role;

-- Políticas y funciones que ya llaman has_role(uuid, app_role) siguen funcionando: misma lógica, ahora contra el texto.
do $$ begin
  if exists (select 1 from pg_type where typname = 'app_role') then
    execute $f$create or replace function public.has_role(_user_id uuid, _role public.app_role)
      returns boolean language sql stable security definer set search_path = public
      as $b$ select exists (select 1 from public.user_roles where user_id = _user_id and role = _role::text) $b$ $f$;
  end if;
end $$;
`;

/**
 * 2.1.0: la clienta que crea su cuenta y CONFIRMA su correo recibe el rol «cliente». Sólo al pasar email_confirmed_at de vacío a
 * lleno (la primera confirmación): una cuenta que el dueño crea desde Roles nace ya confirmada y no dispara nada, y un cambio
 * de correo tampoco. Nunca agrega «cliente» a quien ya tiene algún rol (un admin que confirma sigue siendo sólo admin).
 * La función no es llamable por nadie (revoke) y no recibe parámetros: no hay forma de pedirle otro rol ni otro usuario.
 * Sin DROP a propósito (un drop pediría la frase de borrado): el trigger se crea sólo si falta.
 */
const SQL_V3 = `-- Wyrd · módulo de cuentas 2.1.0 (idempotente: se puede aplicar más de una vez)
create or replace function public.wyrd_assign_cliente_on_confirm()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.email_confirmed_at is null and new.email_confirmed_at is not null
     and not exists (select 1 from public.user_roles where user_id = new.id) then
    insert into public.user_roles (user_id, role) values (new.id, 'cliente') on conflict do nothing;
  end if;
  return new;
end
$$;

revoke all on function public.wyrd_assign_cliente_on_confirm() from public;

do $$ begin
  if not exists (select 1 from pg_trigger where tgname = 'wyrd_assign_cliente_on_confirm') then
    create trigger wyrd_assign_cliente_on_confirm
      after update of email_confirmed_at on auth.users
      for each row execute function public.wyrd_assign_cliente_on_confirm();
  end if;
end $$;
`;

/** 1.0.0: el enum app_role. Queda como historia: los proyectos que ya la aplicaron pasan a 2.0.0 con SQL_V2. */
const SQL_V1 = `-- Wyrd · módulo de cuentas 1.0.0 (idempotente: se puede aplicar más de una vez)
do $$ begin
  create type public.app_role as enum ('admin', 'cliente');
exception when duplicate_object then null;
end $$;

create table if not exists public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.app_role not null,
  unique (user_id, role)
);

alter table public.user_roles enable row level security;

-- Sólo lectura de los roles propios. Nadie escribe desde el navegador: los roles
-- los asigna el servidor de Wyrd (Ajustes → Base de datos → Roles) con la llave de servicio.
-- (Sin DROP a propósito: el usuario aplica este SQL y un DROP le pediría la confirmación de borrado.)
do $$ begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'user_roles' and policyname = 'read own roles'
  ) then
    create policy "read own roles" on public.user_roles
      for select to authenticated using (user_id = auth.uid());
  end if;
end $$;

create or replace function public.has_role(_user_id uuid, _role public.app_role)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
$$;

revoke all on function public.has_role(uuid, public.app_role) from public;
grant execute on function public.has_role(uuid, public.app_role) to authenticated, service_role;
`;

const PANEL_LAYOUT = String.raw`import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from './AuthContext';

export interface PanelLink { to: string; label: string }

/** Marco de los paneles (lo escribe Wyrd): menú del panel, volver al sitio y cerrar sesión. Las páginas del panel van dentro (<Outlet />). */
export function PanelLayout({ links, title, siteLabel, signOutLabel }: { links: PanelLink[]; title: string; siteLabel: string; signOutLabel: string }) {
  const { session, signOut } = useAuth();
  const navigate = useNavigate();
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <span className="text-sm font-semibold">{title}</span>
          <nav className="flex flex-wrap items-center gap-4 text-sm" aria-label={title}>
            {links.map((l) => (
              <NavLink key={l.to} to={l.to} end className={({ isActive }) => (isActive ? 'font-semibold underline underline-offset-4' : 'text-muted-foreground hover:text-foreground')}>
                {l.label}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex flex-wrap items-center gap-3 text-sm">
            <Link to="/" className="text-muted-foreground hover:text-foreground">{siteLabel}</Link>
            {session?.user?.email && <span className="hidden text-muted-foreground sm:inline">{session.user.email}</span>}
            <button type="button" onClick={async () => { await signOut(); navigate('/', { replace: true }); }} className="rounded-md border border-border px-3 py-1.5 hover:bg-accent">
              {signOutLabel}
            </button>
          </div>
        </div>
      </header>
      <main>
        <Outlet />
      </main>
    </div>
  );
}

export default PanelLayout;
`;

export const ACCOUNTS_MODULE = {
  id: 'accounts',
  kind: 'auth',
  version: '2.2.0', // 2.2.0: /login lleva a un rol creado por el dueño a su zona (sin SQL nuevo)
  files: [
    { path: 'src/modules/accounts/AuthContext.tsx', content: AUTH_CONTEXT },
    { path: 'src/modules/accounts/safeNext.ts', content: SAFE_NEXT },
    { path: 'src/modules/accounts/headerOffset.ts', content: HEADER_OFFSET },
    { path: 'src/modules/accounts/LoginForm.tsx', content: LOGIN_FORM },
    { path: 'src/modules/accounts/RequireAuth.tsx', content: REQUIRE_AUTH },
    { path: 'src/modules/accounts/RequireRole.tsx', content: REQUIRE_ROLE },
    { path: 'src/modules/accounts/LoginPage.tsx', content: LOGIN_PAGE },
    { path: 'src/modules/accounts/ResetPassword.tsx', content: RESET_PASSWORD },
    { path: 'src/modules/accounts/PanelLayout.tsx', content: PANEL_LAYOUT },
  ],
  sql: [
    // La fecha es anterior a cualquier migración de la IA: se aplica primero.
    { since: '1.0.0', path: 'supabase/migrations/20000101000000_wyrd_accounts.sql', content: SQL_V1 },
    // 2.0.0: roles como tabla. Sale justo después de la 1.0.0 y antes de cualquier migración de la IA.
    { since: '2.0.0', path: 'supabase/migrations/20000101000001_wyrd_accounts_roles.sql', content: SQL_V2 },
    // 2.1.0: «cliente» automático al confirmar el correo (crear cuenta).
    { since: '2.1.0', path: 'supabase/migrations/20000101000002_wyrd_accounts_signup.sql', content: SQL_V3 },
  ],
  contract: {
    what: 'Accounts: AuthProvider, useAuth, RequireAuth, RequireRole, LoginForm, /login, /reset-password, and the roles + user_roles tables + has_role(uuid, text).',
    where: 'Wyrd wires them into src/App.tsx. Pages for the admin panel go in src/pages/admin/, for the client panel in src/pages/cliente/.',
    use: "import { useAuth } from '@/modules/accounts/AuthContext' (session, roles, hasRole, signIn, signUp, signOut). For a page that needs the signed-in user, read it with useAuth().",
    whenNot: 'Never write, copy or edit any file under src/modules/accounts/ or the migrations 20000101000000_wyrd_accounts.sql / 20000101000001_wyrd_accounts_roles.sql. Never create or write roles, user_roles or has_role yourself; a role is a row of the roles table that only Wyrd writes.',
  },
};
