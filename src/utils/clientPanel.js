/**
 * clientPanel — Wyrd arma el panel de cliente de cada formulario con filas que pertenecen a una clienta (2026-10-25,
 * diseño de Samuel «Panel de cliente automático», C1–C3). Gemelo de adminPanel.js y usa su mismo planificador (`planPanels`).
 * Sin modelo, sin red.
 *
 * Cuándo: proyecto NUEVO (el manifiesto trae `clientPanels`), módulo de cuentas en modalidad «clientes» y un formulario
 * cuya tabla principal llega a auth.users (columna directa, o cliente_id → clientes.user_id; `ownerChain`).
 *
 *  - C1: `src/modules/client-panel/forms.ts` (columnas, estado, textos), `src/pages/cliente/Mis<Título>.tsx` con
 *    <MisRegistros> (la clienta sólo lee SUS filas: la política wyrd_cliente_<tabla>_leer_propias la escribe roleSpec).
 *  - C2: si la tabla tiene estado con un valor «cancelada», la función wyrd_cancelar_<tabla> (security definer, comprueba que
 *    la fila sea de quien la pide) en `<sello>_wyrd_roles_cliente_acciones.sql`. La clienta nunca recibe UPDATE ni DELETE.
 *  - C3: igual que el panel de admin: la página usa los colores del tema; si alguien la personaliza (la huella cambia) Wyrd no
 *    la reescribe, y en una página de Wyrd no se lee ni escribe la tabla a mano (P3).
 *
 * shortcut: una columna con nombre «interno» (notas_internas, costo…) sólo se OCULTA de la pantalla: RLS no limita columnas,
 * así que la clienta podría pedirla por la API; se avisa en el chat. Subir a vista/tabla aparte si un negocio lo necesita.
 */
import { planPanels, panelConfig, pascal, CLIENT_SRC } from './adminPanel.js';
import { ownerChain, wyrdStampAfter, isWyrdRolesMigration } from './roleSpec.js';
import { tableSchemas } from './publicFormGuard.js';

export const CLIENT_FORMS_PATH = 'src/modules/client-panel/forms.ts';

const INTERNAL_COL = /(^|_)(interna|interno|internas|internos|internal|privada|privado|private|costo|cost|margen|margin|comision)(_|$)/i;
const CANCELLED = /^(cancelad[ao]s?|cancelled|canceled)$/i;
const FINISHED = /complet|realiz|termin|finaliz|asist|done|cerrad|closed|no[ _-]?show|expir|vencid/i;
const DATE_COLS = ['fecha', 'date', 'dia', 'fecha_reserva', 'fecha_cita'];
const IDENT = /^[a-z_][a-z0-9_]{0,62}$/;
const KEY_TYPES = /^(uuid|int|integer|bigint|smallint|text)\b/i;

const EMAIL_COL = /^(email|correo|e_?mail|correo_electronico)$/i;
const TEXTISH = /^(text|character varying|varchar|citext|character)\b/i;

/**
 * Dónde se vincula la cuenta a lo que ya se guardó con su correo (2026-10-25, check del panel de cliente: reservó SIN cuenta y
 * al crearla no veía nada). La tabla que lleva el user_id (la propia, o la ficha a la que apunta) y su columna de correo, o null.
 */
function linkTarget(table, schemas) {
  const chain = ownerChain(table, schemas);
  if (!chain) return null;
  const root = chain.kind === 'direct' ? table : chain.table;
  const ownerColumn = chain.kind === 'direct' ? chain.column : chain.ownerColumn;
  const cols = schemas.get(root)?.cols;
  const emailColumn = [...(cols ?? [])].find(([n, i]) => EMAIL_COL.test(n) && TEXTISH.test(String(i.type ?? '').trim()))?.[0];
  if (!emailColumn || !IDENT.test(root) || !IDENT.test(ownerColumn) || !IDENT.test(emailColumn)) return null;
  return { table: root, ownerColumn, emailColumn };
}

/** Cómo se cancela una fila de esta tabla, o null si no se puede decir sin adivinar. */
function cancelRule(table, schema, estado, key) {
  if (!estado?.values || !key || !IDENT.test(table) || !IDENT.test(estado.column) || !IDENT.test(key)) return null;
  const keyType = String(schema.cols.get(key)?.type ?? '').trim().toLowerCase();
  if (!KEY_TYPES.test(keyType)) return null;
  const cancelled = estado.values.find((v) => CANCELLED.test(v));
  const states = estado.values.filter((v) => v !== cancelled && !FINISHED.test(v));
  if (!cancelled || states.length === 0) return null;
  const dateColumn = DATE_COLS.find((n) => /^(date|timestamp)/.test(String(schema.cols.get(n)?.type ?? ''))) ?? null;
  return { fn: `wyrd_cancelar_${table}`, param: 'p_id', paramType: keyType, cancelled, states, dateColumn };
}

/**
 * La configuración del panel de cliente de un formulario, o null (sin cadena hacia auth.users no se inventa la columna).
 * @returns {null | { id: string, title: string, noun: string, empty: string, file: string, table: string, key: string | null,
 *   orderBy: string | null, columns: any[], estado: any, cancel: any, internal: string[], lang: string, page: string }}
 */
export function clientConfig(form, schemas, lang = 'es') {
  const base = panelConfig(form, schemas, lang);
  if (!base || !ownerChain(base.table, schemas)) return null;
  const schema = schemas.get(base.table);
  const internal = [];
  const columns = base.columns.filter((c) => {
    if (c.from) return false; // la ficha (nombre, correo, teléfono) es suya: no hace falta repetirla
    if (INTERNAL_COL.test(c.name)) { internal.push(c.name); return false; }
    return !schema.cols.get(c.name)?.refTable; // shortcut: una llave a otra tabla sería un id ilegible
  });
  const noun = base.title.toLowerCase();
  const title = lang === 'en' ? `My ${noun}` : `Mis ${noun}`;
  return {
    id: base.id, title, noun,
    empty: lang === 'en' ? `You have no ${noun} yet.` : `Aún no tienes ${noun}.`,
    file: base.file, table: base.table, key: base.key, orderBy: base.orderBy,
    columns, estado: base.estado, cancel: cancelRule(base.table, schema, base.estado, base.key), internal, lang,
    link: linkTarget(base.table, schemas),
    page: `src/pages/cliente/${pascal(title)}.tsx`,
  };
}

/** El archivo forms.ts que lee useMisRegistros. */
export function clientFormsSource(configs) {
  const data = Object.fromEntries(configs.map((c) => [c.id, {
    id: c.id, title: c.title, empty: c.empty, file: c.file, table: c.table, key: c.key, orderBy: c.orderBy,
    columns: c.columns, estado: c.estado, cancel: c.cancel, link: Boolean(c.link), lang: c.lang,
  }]));
  return `// Lo escribe Wyrd desde los formularios registrados (site.json) y las migraciones. No se edita: se regenera.
export interface ClientColumn { name: string; label: string; type: string }
export interface ClientForm {
  id: string;
  title: string;
  empty: string;
  file: string;
  table: string;
  key: string | null;
  orderBy: string | null;
  columns: ClientColumn[];
  estado: { column: string; label: string; values: string[] | null } | null;
  cancel: { fn: string; param: string; paramType: string; cancelled: string; states: string[]; dateColumn: string | null } | null;
  /** true: antes de leer se llama a wyrd_vincular_cuenta (adopta lo guardado con el correo confirmado de la clienta). */
  link: boolean;
  lang: 'es' | 'en';
}

export const CLIENT_FORMS: Record<string, ClientForm> = ${JSON.stringify(data, null, 2)};
`;
}

/** La página por defecto (sin créditos): título + <MisRegistros>, con los colores y letras del tema del sitio. */
export function clientPageSource(config) {
  const name = pascal(config.title);
  const note = config.lang === 'en'
    ? `// Client page that Wyrd builds for the form «${config.id}». Only its look can change; <MisRegistros> brings the data.`
    : `// Página del panel de cliente que arma Wyrd para el formulario «${config.id}». Sólo cambia cómo se ve; los datos los trae <MisRegistros>.`;
  return `${note}
import { MisRegistros } from '@/modules/client-panel/MisRegistros';

export default function ${name}() {
  return (
    <section className="mx-auto max-w-4xl px-4 py-8">
      <h1 className="mb-6 text-2xl font-semibold text-foreground">${config.title}</h1>
      <MisRegistros formulario="${config.id}" />
    </section>
  );
}
`;
}

const lit = (s) => `'${String(s).replace(/'/g, "''")}'`;
const ownCondition = (chain) => (chain.kind === 'direct'
  ? `t.${chain.column} = auth.uid()`
  : `t.${chain.column} in (select id from public.${chain.table} where ${chain.ownerColumn} = auth.uid())`);

/** La función que cancela una fila de la clienta (security definer: comprueba la propiedad, el estado y la fecha). */
export function cancelFunctionSql(cfg, chain) {
  const c = cfg.cancel;
  const en = cfg.lang === 'en';
  const msg = {
    notFound: en ? 'We could not find that entry.' : 'No encontramos ese registro.',
    state: en ? 'This entry can no longer be cancelled.' : 'Este registro ya no se puede cancelar.',
    past: en ? 'This entry has already passed.' : 'Este registro ya pasó.',
  };
  const fn = `public.${c.fn}(${c.paramType})`;
  const date = c.dateColumn;
  const sql = `create or replace function public.${c.fn}(${c.param} ${c.paramType})
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_estado text;${date ? '\n  v_fecha date;' : ''}
begin
  select t.${cfg.estado.column}::text${date ? `, t.${date}::date` : ''} into v_estado${date ? ', v_fecha' : ''}
    from public.${cfg.table} t
   where t.${cfg.key} = ${c.param} and ${ownCondition(chain)};
  if not found then
    raise exception ${lit(msg.notFound)} using errcode = 'P0002';
  end if;
  if v_estado is null or not (v_estado = any (array[${c.states.map(lit).join(', ')}])) then
    raise exception ${lit(msg.state)};
  end if;${date ? `
  if v_fecha is not null and v_fecha < current_date then
    raise exception ${lit(msg.past)};
  end if;` : ''}
  update public.${cfg.table} set ${cfg.estado.column} = ${lit(c.cancelled)} where ${cfg.key} = ${c.param};
end;
$$;

revoke all on function ${fn} from public;
revoke all on function ${fn} from anon;
grant execute on function ${fn} to authenticated;`;
  return sql;
}

export const LINK_FN = 'wyrd_vincular_cuenta';

/**
 * La función que vincula la cuenta (security definer): SOLO con el correo CONFIRMADO de quien la llama (auth.users, no un dato
 * que mande el navegador) y SOLO filas sin dueño con ese mismo correo. Sin correo confirmado no hace nada.
 */
export function linkFunctionSql(targets) {
  const blocks = targets.map((t) => `  begin
    update public.${t.table} set ${t.ownerColumn} = auth.uid()
     where ${t.ownerColumn} is null and lower(trim(${t.emailColumn}::text)) = v_email;
  exception when unique_violation then null; -- la cuenta ya tiene su propia ficha: no se mezclan
  end;`).join('\n');
  const fn = `public.${LINK_FN}()`;
  return `create or replace function ${fn}
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_email text;
begin
  if auth.uid() is null then return; end if;
  select lower(trim(u.email)) into v_email from auth.users u where u.id = auth.uid() and u.email_confirmed_at is not null;
  if v_email is null or v_email = '' then return; end if;
${blocks}
end;
$$;

revoke all on function ${fn} from public;
revoke all on function ${fn} from anon;
grant execute on function ${fn} to authenticated;`;
}

/** La migración `<sello>_wyrd_roles_cliente_acciones.sql` con las funciones que faltan o cambiaron, o null. */
export function clientActionsMigration(files, live, now = Date.now()) {
  const schemas = tableSchemas([...files]);
  const have = [...files].filter(([p, c]) => isWyrdRolesMigration(p) && typeof c === 'string').map(([, c]) => c).join('\n');
  const fresh = live.flatMap((cfg) => {
    const chain = cfg.cancel ? ownerChain(cfg.table, schemas) : null;
    if (!chain) return [];
    const sql = cancelFunctionSql(cfg, chain);
    return have.includes(sql) ? [] : [{ table: cfg.table, sql }];
  });
  const targets = [...new Map(live.filter((cfg) => cfg.link).map((cfg) => [cfg.link.table, cfg.link])).values()];
  if (targets.length > 0) {
    const sql = linkFunctionSql(targets);
    if (!have.includes(sql)) fresh.push({ table: targets.map((t) => t.table).join('+'), sql });
  }
  if (fresh.length === 0) return null;
  return {
    path: `supabase/migrations/${wyrdStampAfter(files, now)}_wyrd_roles_cliente_acciones.sql`,
    tables: fresh.map((f) => f.table),
    sql: `-- Wyrd · panel de cliente: la clienta cancela SUS registros y adopta lo guardado con su correo confirmado, con funciones que lo comprueban (lo genera Wyrd; no se edita a mano).\n` +
      `-- Tablas: ${fresh.map((f) => f.table).join(', ')}.\n\n${fresh.map((f) => f.sql).join('\n\n')}\n`,
  };
}

const CLIENT_KIND = {
  key: 'clientPanels',
  moduleId: 'client-panel',
  formsPath: CLIENT_FORMS_PATH,
  src: CLIENT_SRC,
  gate: (manifest) => manifest.modules?.accounts?.mode === 'clientes',
  config: clientConfig,
  pageSource: clientPageSource,
  formsSource: clientFormsSource,
  migration: clientActionsMigration,
  takeover: true,
};

/** Qué hacer con el panel de cliente en este pedido (mismo resultado que planAdminPanels; `live` trae las configuraciones). */
export function planClientPanels(files, original, opts = {}) {
  return planPanels(CLIENT_KIND, files, original, opts);
}
