import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findFixLead } from '../src/utils/fixLead.js';

// 2026-10-25 — bloque 4: «arregla x» busca el texto citado en el código y lo que el SQL dice de las tablas que ese código toca.
const FORM = `export function ReservaForm() {
  useEffect(() => {
    async function fetchClases() {
      const { data, error } = await supabase
        .from('clases')
        .select('id, nombre')
        .order('nombre');
      if (error || !data || data.length === 0) {
        setClasesError(
          'No pudimos cargar las clases en este momento.'
        );
      }
    }
  }, []);
}`;
const MIG = 'supabase/migrations/20261025_create.sql';
const base = (sql) => new Map([
  ['src/components/sections/ReservaForm.tsx', FORM],
  ['src/components/Otro.tsx', 'export const A = () => <p>Hola</p>;'],
  [MIG, sql],
]);
const SAY = 'En el formulario de reserva veo que dice "No pudimos cargar las clases en este momento. El formulario no está disponible en este momento.", solucionalo.';

test('el texto citado lleva al archivo y a la tabla; la tabla creada sin filas se señala', () => {
  const lead = findFixLead(SAY, base('create table public.clases (id uuid primary key, nombre text);'));
  assert.ok(lead);
  assert.deepEqual(lead.hits, [{ path: 'src/components/sections/ReservaForm.tsx', line: 10 }]);
  assert.deepEqual(lead.tables, ['clases']);
  assert.match(lead.note, /ReservaForm\.tsx:10/);
  assert.match(lead.note, /table `clases` \(created in supabase\/migrations\/20261025_create\.sql\)\. No SQL file inserts any row/);
  assert.match(lead.note, /NEW migration/);
});

test('si el SQL sí inserta filas, lo dice (no afirma tabla vacía)', () => {
  const lead = findFixLead(SAY, base("create table public.clases (id uuid, nombre text);\ninsert into public.clases (nombre) values ('Mat');"));
  assert.match(lead.note, /Rows are inserted in supabase\/migrations\/20261025_create\.sql/);
  assert.doesNotMatch(lead.note, /EMPTY/);
});

test('tabla que ninguna migración crea → lo dice', () => {
  assert.match(findFixLead(SAY, base('select 1;')).note, /no migration in the project creates it/);
});

test('acentos y mayúsculas no impiden coincidir; el historial de la persona también cuenta', () => {
  const lead = findFixLead('arréglalo', base('select 1;'), [{ role: 'user', content: 'dice NO PUDIMOS cargar las CLASES en este momento' }, { role: 'assistant', content: 'x' }]);
  assert.ok(lead);
});

test('sin pista: pedidos vagos o textos que no están en el código → null', () => {
  const f = base('select 1;');
  for (const vago of ['arregla esto', 'esto no funciona', 'solucionalo', '', 'no sirve el botón de enviar el pedido']) {
    assert.equal(findFixLead(vago, f), null, vago);
  }
});

test('sólo mira código de src/: el mismo texto en un .md o en el SQL no cuenta', () => {
  const f = new Map([['README.md', 'No pudimos cargar las clases en este momento.'], [MIG, '-- No pudimos cargar las clases en este momento.']]);
  assert.equal(findFixLead(SAY, f), null);
});

// 2026-10-25 — pistas por NOMBRE (sin citar texto): «no salen las clases» → la tabla `clases` y lo que el SQL dice de ella.
const SQL_POL = "create table public.clases (id uuid primary key, nombre text);\nalter table public.clases enable row level security;\ncreate policy \"admins manage clases\" on public.clases for all to authenticated using (true);";

test('nombre sin texto citado: «no salen las clases» llega a la tabla, su vacío, RLS y políticas', () => {
  const lead = findFixLead('no salen las clases en la página de reservas', base(SQL_POL));
  assert.ok(lead);
  assert.deepEqual(lead.hits, []);
  assert.ok(lead.tables.includes('clases'));
  assert.match(lead.note, /The user mentions table `clases`/);
  assert.match(lead.note, /created EMPTY/);
  assert.match(lead.note, /Row level security: on/);
  assert.match(lead.note, /admins manage clases \(all to authenticated\)/);
  assert.match(lead.note, /ReservaForm\.tsx is named like something the user mentions/);
});

test('singular y plural coinciden; otra tabla cualquiera funciona igual', () => {
  const files = new Map([['src/pages/Citas.tsx', 'export default () => null;'], ['supabase/migrations/1.sql', 'create table public.tipos_de_reunion (id int);']]);
  const lead = findFixLead('arregla el tipo de reunion que no se guarda', files);
  assert.ok(lead.tables.includes('tipos_de_reunion'));
});

test('palabras genéricas no son pista: «el botón del formulario de la página no funciona» → null', () => {
  assert.equal(findFixLead('el botón del formulario de la página no funciona', base(SQL_POL)), null);
});

// 2026-10-26 (check conjunto): /admin/reservas pedía `clases(...)` y `clientes.nombre`; la pista ahora lo dice leyendo el select contra las migraciones.
const SQL_JOIN = "create table public.clientes (id uuid primary key, name text, email text);\ncreate table public.reservas (id uuid primary key, cliente_id uuid references public.clientes(id), clase text);";
const adminPage = (sel) => `export default function R() {\n  supabase.from('reservas').select('${sel}');\n}`;
const joinFiles = (sel, sql = SQL_JOIN) => new Map([['src/pages/admin/Reservas.tsx', adminPage(sel)], [MIG, sql]]);

test('select con tabla anidada inexistente y columna que no existe → la pista los dice con la línea', () => {
  const lead = findFixLead('en /reservas no veo ninguna', joinFiles('id, clientes(nombre, email), clases(nombre)'));
  assert.match(lead.note, /Reservas\.tsx:2 reads `reservas` and asks for a column `nombre` that `clientes` does not have \(its columns: id, name, email\)/);
  assert.match(lead.note, /a nested table `clases` .* that does not exist/);
});

test('select correcto, o con columna añadida por alter table → sin aviso', () => {
  assert.doesNotMatch(findFixLead('en /reservas no veo ninguna', joinFiles('id, clase, clientes(name, email)')).note, /does not have|does not exist: no migration/);
  const alter = `${SQL_JOIN}\nalter table public.clientes add column nombre text;`;
  assert.doesNotMatch(findFixLead('en /reservas no veo ninguna', joinFiles('id, clientes(nombre)', alter)).note, /does not have/);
});
