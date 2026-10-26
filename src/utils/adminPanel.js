/**
 * adminPanel — Wyrd arma el panel de admin de cada formulario registrado (2026-10-23, diseño de Samuel «Panel de admin
 * automático para formularios», bloques P1–P4). Sin modelo, sin red.
 *
 * Cuándo: proyecto NUEVO (el manifiesto de módulos trae `adminPanels`, que se crea en la primera construcción), con el
 * módulo de cuentas instalado y al menos un formulario en el registro (formRegistry.js, el mismo de site.json).
 *  - lead: la tabla del insert.
 *  - reserva: de las tablas donde escribe la función (`escribe`), la principal es la que ninguna otra referencia; la ficha
 *    (clientes) se muestra como columnas (nombre, correo, teléfono). Sin `escribe`, o con más de una principal: sin panel.
 *  - Si una página de admin que NO es de Wyrd ya lee esa tabla, el usuario pidió su propio panel: no se agrega.
 *
 * Qué escribe:
 *  - `src/modules/admin-panel/forms.ts`: columnas, etiquetas y estados de cada formulario (se regenera siempre: una columna
 *    nueva aparece sola). Estados = la lista cerrada de la migración; un lead sin lista usa nuevo/contactado/cerrado; cualquier
 *    otro tipo sin lista muestra el estado como texto (no se inventan valores).
 *  - `src/pages/admin/<Título>.tsx`: la página por defecto con <AdminTable>; su huella queda en el manifiesto. Si la huella
 *    ya no coincide, la página está PERSONALIZADA y Wyrd no la vuelve a escribir.
 *  - `<sello>_wyrd_roles_admin.sql`: la política `wyrd_admin_<tabla>` (for all, sólo admin; el mismo nombre que usa la
 *    guardia de tablas del panel) para cada tabla que todavía no la tenga. Idempotente, sin DROP.
 *
 * Personalización (P3): en una página de Wyrd, leer o escribir una tabla de formulario con `supabase.from(...)` está
 * prohibido; si la IA lo hace, se descarta su cambio (vuelve la versión anterior). Formulario que desaparece: página sin
 * personalizar → se quita; personalizada → se pregunta una vez.
 *
 * shortcut: las etiquetas salen de un diccionario de nombres de columna, no de los <label> del formulario; subir a leer las
 * etiquetas del JSX si los nombres de columna resultan poco claros.
 */
import { collectForms } from './formRegistry.js';
import { tableSchemas } from './publicFormGuard.js';
import { kitHash } from './kitMaterialize.js';
import { wyrdStampAfter } from './roleSpec.js';
import { adminOnlyTables } from './rlsPolicyGuard.js';
import { siteLangOf } from './routeLocale.js';
import { readModuleManifest, moduleHash } from './moduleMaterialize.js';
import { MODULES } from '../services/modules/catalog.js';

export const ADMIN_FORMS_PATH = 'src/modules/admin-panel/forms.ts';
const MANIFEST = 'src/modules/manifest.json';
const ADMIN_SRC = /^src\/(?:pages|components)\/admin\/.+\.[jt]sx?$/;
export const CLIENT_SRC = /^src\/(?:pages|components)\/cliente\/.+\.[jt]sx?$/;
const FROM_LITERAL = /\.from\(\s*['"`](?:public\.)?([A-Za-z_]\w*)['"`]\s*\)/g;
const MIGRATION = /^supabase\/migrations\/.+\.sql$/;

const ORDER_COLS = ['created_at', 'creado_en', 'fecha_creacion', 'inserted_at', 'fecha'];
const STATUS_COLS = ['estado', 'status'];
// Son valores de la base (la receta de lead nace con default 'nuevo'), no textos: iguales en cualquier idioma.
const LEAD_STATES = ['nuevo', 'contactado', 'cerrado'];
const FICHA_COLS = [/^(nombre|name|full_name|nombre_completo)$/i, /^(email|correo|mail|correo_electronico)$/i, /^(telefono|phone|tel|celular|whatsapp)$/i];
const CONTACT_TABLE = /contact|mensaje|message|solicitud|lead|consulta|inquir/i;

const LABELS = {
  es: {
    created_at: 'Recibido', creado_en: 'Recibido', fecha_creacion: 'Recibido', inserted_at: 'Recibido', fecha: 'Fecha',
    nombre: 'Nombre', name: 'Nombre', full_name: 'Nombre', nombre_completo: 'Nombre',
    email: 'Correo', correo: 'Correo', mail: 'Correo', correo_electronico: 'Correo',
    telefono: 'Teléfono', phone: 'Teléfono', tel: 'Teléfono', celular: 'Celular', whatsapp: 'WhatsApp',
    mensaje: 'Mensaje', message: 'Mensaje', asunto: 'Asunto', subject: 'Asunto', empresa: 'Empresa', company: 'Empresa',
    estado: 'Estado', status: 'Estado', notas: 'Notas', notes: 'Notas', comentarios: 'Comentarios', servicio: 'Servicio',
    hora: 'Hora', dia: 'Día', direccion: 'Dirección', cantidad: 'Cantidad', personas: 'Personas',
  },
  en: {
    created_at: 'Received', creado_en: 'Received', fecha_creacion: 'Received', inserted_at: 'Received', fecha: 'Date',
    nombre: 'Name', name: 'Name', full_name: 'Name', nombre_completo: 'Name',
    email: 'Email', correo: 'Email', mail: 'Email', correo_electronico: 'Email',
    telefono: 'Phone', phone: 'Phone', tel: 'Phone', celular: 'Mobile', whatsapp: 'WhatsApp',
    mensaje: 'Message', message: 'Message', asunto: 'Subject', subject: 'Subject', empresa: 'Company', company: 'Company',
    estado: 'Status', status: 'Status', notas: 'Notes', notes: 'Notes', comentarios: 'Comments', servicio: 'Service',
    hora: 'Time', dia: 'Day', direccion: 'Address', cantidad: 'Quantity', personas: 'People',
  },
};

export const humanize = (name) => {
  const s = String(name).replace(/_id$/, '').replace(/_/g, ' ').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
};
export const labelOf = (name, lang) => LABELS[lang][name] ?? humanize(name);
export const pascal = (title) => title.normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^A-Za-z0-9]+/).filter(Boolean)
  .map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join('') || 'Formulario';

/** Tabla → páginas del panel (admin o cliente) que NO son de Wyrd y la leen a mano (un panel propio, o el que escribió la IA). */
function ownPanelPages(files, wyrdPages, srcRe) {
  const out = new Map();
  for (const [path, content] of files) {
    if (!srcRe.test(path) || /\.test\./.test(path) || wyrdPages.has(path) || typeof content !== 'string') continue;
    for (const m of content.matchAll(FROM_LITERAL)) {
      // Un conteo (`head: true`, p. ej. las tarjetas del Dashboard) no lista filas: no es un panel de la tabla ni se sustituye.
      if (/head\s*:\s*true/.test(content.slice(m.index, m.index + 200).split(';')[0])) continue;
      const table = m[1].toLowerCase();
      if (!out.has(table)) out.set(table, []);
      if (!out.get(table).includes(path)) out.get(table).push(path);
    }
  }
  return out;
}

/**
 * La configuración del panel de un formulario, o null si no se puede armar sin adivinar.
 * @param {{ id: string, tipo: string, tabla?: string, escribe?: string[] }} form
 */
export function panelConfig(form, schemas, lang = 'es') {
  let table = null;
  let fichaLink = null;
  if (form.tipo === 'lead') {
    table = form.tabla ?? null;
  } else {
    const targets = (form.escribe ?? []).filter((t) => schemas.has(t));
    const referenced = new Set();
    for (const t of targets) for (const c of schemas.get(t).cols.values()) if (c.refTable && c.refTable !== t && targets.includes(c.refTable)) referenced.add(c.refTable);
    const main = targets.filter((t) => !referenced.has(t));
    if (main.length !== 1) return null;
    table = main[0];
    const fks = [...schemas.get(table).cols].filter(([, c]) => c.refTable && c.refTable !== table && targets.includes(c.refTable));
    if (fks.length === 1) fichaLink = { table: fks[0][1].refTable, column: fks[0][0] };
  }
  const schema = table ? schemas.get(table) : null;
  if (!schema) return null;
  const cols = [...schema.cols];
  const statusCol = STATUS_COLS.find((n) => schema.cols.has(n)) ?? null;
  const orderBy = ORDER_COLS.find((n) => schema.cols.has(n)) ?? null;
  const key = cols.find(([, c]) => c.isPk)?.[0] ?? null;

  let ficha = null;
  if (fichaLink) {
    const fichaCols = schemas.get(fichaLink.table)?.cols;
    const names = FICHA_COLS.map((re) => [...(fichaCols?.keys() ?? [])].find((n) => re.test(n))).filter(Boolean);
    if (names.length > 0) ficha = { table: fichaLink.table, column: fichaLink.column, columns: names };
  }

  const shown = cols.filter(([name, c]) => !c.isPk && !c.refAuthUsers && name !== 'user_id' && name !== statusCol && name !== fichaLink?.column);
  // La fecha primero, luego la ficha (quién), luego lo demás en el orden de la migración.
  shown.sort(([a], [b]) => (a === orderBy ? -1 : b === orderBy ? 1 : 0));
  const columns = shown.map(([name, c]) => ({ name, label: labelOf(name, lang), type: c.type ?? '' }));
  if (ficha) {
    const at = orderBy ? 1 : 0;
    const fichaCols = schemas.get(ficha.table).cols;
    columns.splice(at, 0, ...ficha.columns.map((name) => ({ name, label: labelOf(name, lang), type: fichaCols.get(name)?.type ?? '', from: 'ficha' })));
  }

  let estado = null;
  if (statusCol) {
    const listed = schema.cols.get(statusCol).values;
    const values = listed?.length ? listed : form.tipo === 'lead' ? LEAD_STATES : null;
    estado = { column: statusCol, label: labelOf(statusCol, lang), values };
  }
  const title = form.tipo === 'lead' && CONTACT_TABLE.test(table) ? (lang === 'en' ? 'Messages' : 'Mensajes') : humanize(table);
  return {
    id: form.id, title, file: table, table, key, orderBy, columns, estado, ficha, lang,
    page: `src/pages/admin/${pascal(title)}.tsx`,
  };
}

/** El archivo forms.ts que leen useAdminTable y AdminTable. */
export function formsModuleSource(configs) {
  const data = Object.fromEntries(configs.map((c) => [c.id, {
    id: c.id, title: c.title, file: c.file, table: c.table, key: c.key, orderBy: c.orderBy,
    columns: c.columns, estado: c.estado, ficha: c.ficha, lang: c.lang,
  }]));
  return `// Lo escribe Wyrd desde los formularios registrados (site.json) y las migraciones. No se edita: se regenera.
export interface AdminColumn { name: string; label: string; type: string; from?: string }
export interface AdminForm {
  id: string;
  title: string;
  file: string;
  table: string;
  key: string | null;
  orderBy: string | null;
  columns: AdminColumn[];
  estado: { column: string; label: string; values: string[] | null } | null;
  ficha: { table: string; column: string; columns: string[] } | null;
  lang: 'es' | 'en';
}

export const ADMIN_FORMS: Record<string, AdminForm> = ${JSON.stringify(data, null, 2)};
`;
}

/** La página por defecto (sin créditos): título + <AdminTable>, con los colores y letras del tema del sitio. */
export function adminPageSource(config) {
  const name = pascal(config.title);
  const note = config.lang === 'en'
    ? `// Admin page that Wyrd builds for the form «${config.id}». Only its look can change; <AdminTable> brings the data.`
    : `// Página del panel que arma Wyrd para el formulario «${config.id}». Sólo cambia cómo se ve; los datos los trae <AdminTable>.`;
  return `${note}
import { AdminTable } from '@/modules/admin-panel/AdminTable';

export default function ${name}() {
  return (
    <section className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="mb-6 text-2xl font-semibold text-foreground">${config.title}</h1>
      <AdminTable formulario="${config.id}" />
    </section>
  );
}
`;
}

/**
 * Tablas que ya tienen una política sólo-admin para todo (la de la receta, la de la guardia o una de Wyrd): otra igual
 * sería un duplicado.
 */
function tablesWithAdminPolicy(files) {
  const sql = [...files].filter(([path, c]) => MIGRATION.test(path) && typeof c === 'string').map(([, c]) => c);
  const out = adminOnlyTables(sql);
  for (const text of sql) for (const m of text.matchAll(/["']wyrd_admin_([a-z0-9_]+)["']/g)) out.add(m[1]);
  return out;
}

/** La migración `<sello>_wyrd_roles_admin.sql` con las políticas sólo-admin que faltan, o null. */
export function adminPolicyMigration(files, tables, now = Date.now()) {
  const have = tablesWithAdminPolicy(files);
  const fresh = [...new Set(tables)].filter((t) => /^[a-z_][a-z0-9_]{0,62}$/.test(t) && !have.has(t)).sort();
  if (fresh.length === 0) return null;
  const block = (t) => `do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = '${t}' and policyname = 'wyrd_admin_${t}') then
    create policy "wyrd_admin_${t}" on public.${t} for all to authenticated
      using (public.has_role(auth.uid(), 'admin'))
      with check (public.has_role(auth.uid(), 'admin'));
  end if;
end $$;`;
  return {
    path: `supabase/migrations/${wyrdStampAfter(files, now)}_wyrd_roles_admin.sql`,
    tables: fresh,
    sql: `-- Wyrd · panel de administración: el admin lee y cambia el estado de lo que llega por los formularios (lo genera Wyrd; no se edita a mano).\n` +
      `-- Tablas: ${fresh.join(', ')}.\n\n${fresh.map(block).join('\n\n')}\n`,
  };
}

/** Lee o escribe a mano una tabla de formulario (prohibido en una página de Wyrd). */
export function handTableAccess(content, tables) {
  for (const m of String(content).matchAll(FROM_LITERAL)) if (tables.has(m[1].toLowerCase())) return m[1];
  return null;
}

/**
 * Qué hacer con el panel en este pedido.
 * @param {Map<string,string>} files todo el proyecto con lo que escribió este pedido
 * @param {Map<string,string>} original el proyecto antes del pedido
 * @param {{ init?: boolean, deleted?: Iterable<string>, now?: number }} [opts]
 * @returns {null | { writes: Map<string,string>, removed: string[], ask: { id: string, page: string, title: string }[],
 *   added: { title: string, page: string }[], reverted: { page: string, table: string }[], customized: string[], install: boolean }}
 */
export function planAdminPanels(files, original, opts = {}) {
  return planPanels(ADMIN_KIND, files, original, opts);
}

/**
 * El mismo planificador sirve al panel de admin y al de cliente (clientPanel.js); `kind` dice qué cambia: la llave del
 * manifiesto, el módulo, las páginas que cuentan como «propias», cuándo aplica y qué migración extra lleva.
 */
export function planPanels(kind, files, original, { init = false, deleted = [], now = Date.now() } = {}) {
  const manifest = readModuleManifest(files, MANIFEST);
  if (!manifest || !kind.gate(manifest)) {
    // Sin cuentas (o sin la modalidad que pide) todavía: el proyecto nuevo igual queda marcado para cuando las tenga.
    if (!manifest || !init || manifest[kind.key]) return null;
    const next = { ...manifest, [kind.key]: {} };
    return { writes: new Map([[MANIFEST, JSON.stringify(next, null, 2) + '\n']]), removed: [], ask: [], added: [], reverted: [], customized: [], install: false };
  }
  if (!manifest[kind.key] && !init) return null; // proyecto de antes de este bloque: no se toca
  const panels = { ...(manifest[kind.key] ?? {}) };
  const gone = new Set(deleted);
  const { lang } = siteLangOf(files);
  const schemas = tableSchemas([...files]);
  const wyrdPages = new Set(Object.values(panels).map((p) => p.page));
  const ownPages = ownPanelPages(files, wyrdPages, kind.src);
  // kind.takeover (panel de cliente, 2026-10-25): las páginas que la IA escribió EN ESTE pedido para una tabla que Wyrd ya sabe armar
  // se sustituyen por la de Wyrd (la clienta tiene que ver lo suyo y vincular su correo igual en todos los sitios). Una página que ya
  // estaba antes y no cambió se respeta.
  const takeover = new Map();
  if (kind.takeover) for (const [table, paths] of ownPages) if (paths.every((p) => init || original.get(p) !== files.get(p))) takeover.set(table, paths);
  const own = new Set([...ownPages.keys()].filter((t) => !takeover.has(t)));
  const taken = [];
  const configs = [];
  const usedPages = new Set();
  for (const form of collectForms(files)) {
    const cfg = kind.config(form, schemas, lang === 'en' ? 'en' : 'es');
    if (!cfg || own.has(cfg.table)) continue;
    if (panels[cfg.id]?.page) cfg.page = panels[cfg.id].page;
    else if (usedPages.has(cfg.page)) cfg.page = cfg.page.replace(/\.tsx$/, `${pascal(cfg.table)}.tsx`);
    usedPages.add(cfg.page);
    configs.push(cfg);
  }

  const writes = new Map();
  const removed = [];
  const ask = [];
  const added = [];
  const reverted = [];
  const customized = [];
  const live = [];
  for (const cfg of configs) {
    const rec = panels[cfg.id];
    const source = kind.pageSource(cfg);
    const current = files.get(cfg.page);
    if (rec?.quitada) continue; // el dueño la borró: no vuelve
    if (rec && gone.has(cfg.page)) { panels[cfg.id] = { ...rec, quitada: true }; continue; }
    if (!rec) {
      const replacing = takeover.get(cfg.table) ?? [];
      if (typeof current === 'string' && !replacing.includes(cfg.page)) continue; // ya hay una página con ese nombre que no es de Wyrd
      writes.set(cfg.page, source);
      panels[cfg.id] = { page: cfg.page, hash: kitHash(source) };
      added.push({ title: cfg.title, page: cfg.page });
      live.push(cfg);
      if (replacing.length > 0) {
        taken.push({ page: cfg.page, table: cfg.table, replaced: replacing });
        for (const p of replacing) if (p !== cfg.page && !removed.includes(p)) removed.push(p);
        takeover.delete(cfg.table);
      }
      continue;
    }
    live.push(cfg);
    if (typeof current !== 'string') { writes.set(cfg.page, source); panels[cfg.id] = { page: cfg.page, hash: kitHash(source) }; continue; }
    // P3: una página de Wyrd no lee ni escribe tablas de formulario a mano; el cambio de la IA se descarta.
    const tables = new Set([cfg.table, cfg.ficha?.table].filter(Boolean));
    const hand = handTableAccess(current, tables);
    if (hand && current !== original.get(cfg.page)) {
      const back = typeof original.get(cfg.page) === 'string' && !handTableAccess(original.get(cfg.page), tables) ? original.get(cfg.page) : source;
      writes.set(cfg.page, back);
      reverted.push({ page: cfg.page, table: hand });
      if (back === source) panels[cfg.id] = { page: cfg.page, hash: kitHash(source) };
      continue;
    }
    if (kitHash(current) !== rec.hash) {
      if (!rec.personalizada) panels[cfg.id] = { ...rec, personalizada: true };
      customized.push(cfg.page);
      continue;
    }
    if (current !== source) { writes.set(cfg.page, source); panels[cfg.id] = { page: cfg.page, hash: kitHash(source) }; }
  }
  // Formularios que ya no están (o ya no tienen panel posible).
  const liveIds = new Set(configs.map((c) => c.id));
  for (const [id, rec] of Object.entries(panels)) {
    if (liveIds.has(id) || rec.quitada) continue;
    const current = files.get(rec.page);
    if (typeof current !== 'string' || gone.has(rec.page)) { delete panels[id]; continue; }
    if (kitHash(current) === rec.hash) { removed.push(rec.page); delete panels[id]; continue; }
    if (!rec.preguntada) {
      ask.push({ id: `panel-page:${rec.page}`, page: rec.page, title: rec.page.replace(/^.*\/|\.tsx$/g, '') });
      panels[id] = { ...rec, preguntada: true };
    }
  }

  const install = live.length > 0 && !manifest.modules[kind.moduleId];
  if (live.length > 0 || typeof files.get(kind.formsPath) === 'string') {
    const forms = kind.formsSource(live);
    if (files.get(kind.formsPath) !== forms) writes.set(kind.formsPath, forms);
  }
  const policy = kind.migration(files, live, now);
  if (policy) writes.set(policy.path, policy.sql);
  const modules = { ...manifest.modules };
  if (install) {
    // El módulo entra con el primer panel. Directo y no por materializeModules: con otro `allowed`, ese paso pasaría las
    // cuentas de solo-admin a «clientes» (registro público abierto). Lo encontró server/adminPanel.test.js.
    const m = MODULES.find((x) => x.id === kind.moduleId);
    for (const f of m.files) writes.set(f.path, f.content);
    modules[m.id] = { version: m.version, hash: moduleHash(m) };
  }
  const nextManifest = JSON.stringify({ ...manifest, modules, [kind.key]: panels }, null, 2) + '\n';
  if (nextManifest !== files.get(MANIFEST)) writes.set(MANIFEST, nextManifest);
  return { writes, removed, ask, added, reverted, customized, install, policy: policy ? policy.tables : [], live, taken };
}

const ADMIN_KIND = {
  key: 'adminPanels',
  moduleId: 'admin-panel',
  formsPath: ADMIN_FORMS_PATH,
  src: ADMIN_SRC,
  gate: (manifest) => Boolean(manifest.modules?.accounts),
  config: panelConfig,
  pageSource: adminPageSource,
  formsSource: formsModuleSource,
  migration: (files, live, now) => adminPolicyMigration(files, live.flatMap((c) => [c.table, c.ficha?.table].filter(Boolean)), now),
  // 2026-10-26: igual que el panel de cliente. La página de admin que la IA escribe en este pedido para una tabla que Wyrd sabe armar
  // se sustituye (Pilates: la IA pidió `clases(...)` y `clientes.nombre`, que no existen, y /admin/reservas salía vacío).
  takeover: true,
};
