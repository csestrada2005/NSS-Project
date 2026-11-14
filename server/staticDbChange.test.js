import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DB_LIMITS, SCHEMA_QUERY, accessOf, dbSystemText, normalizeType, parseDbChange, planCellUpdate, planDbChange, shapeSchema, NO_BASE_MESSAGE } from './staticDbChange.js';
import { systemPrompt } from './staticEdit.js';
import { EXEC_SQL_DDL } from './bootstrapProject.js';
import { newDb, asAnon, asUser, rejected, count } from './pgHarness.js';

// D2 (2026-11-14): validación del formato cerrado, SQL que arma el servidor, y — contra un Postgres real (PGlite) — que ese SQL
// se ejecute de verdad, sea atómico, resista inyección y deje a un visitante (anon) con lo mínimo: leer un catálogo, enviar a un buzón.
const plan = (change, schema = []) => planDbChange(change, schema);
const col = (name, type = 'text', extra = {}) => ({ name, type, ...extra });
const catalog = (name = 'productos', columns = [col('nombre'), col('precio', 'numeric')]) => ({ name, access: 'catalog', columns });

test('parseDbChange: bloque válido, sin cierre, JSON roto, dos bloques y json en ```', () => {
  const ok = parseDbChange('DB_CHANGE:\n{"create_tables":[]}\nEND_DB_CHANGE\nSUMMARY: x');
  assert.equal(ok.present, true);
  assert.deepEqual(ok.change, { create_tables: [] });
  assert.equal(parseDbChange('SUMMARY: nada').present, false);
  assert.match(parseDbChange('DB_CHANGE:\n{}\nSUMMARY: x').errors[0], /END_DB_CHANGE/);
  assert.match(parseDbChange('DB_CHANGE:\n{roto\nEND_DB_CHANGE').errors[0], /not valid/);
  assert.match(parseDbChange('DB_CHANGE:\n{}\nEND_DB_CHANGE\nDB_CHANGE:\n{}\nEND_DB_CHANGE').errors[0], /ONE DB_CHANGE/);
  assert.deepEqual(parseDbChange('DB_CHANGE:\n```json\n{"a":1}\n```\nEND_DB_CHANGE').change, { a: 1 });
  assert.match(parseDbChange('DB_CHANGE:\n[1]\nEND_DB_CHANGE').errors[0], /JSON object/);
});

test('validación: nombre inválido, palabra reservada, prefijos, tipo desconocido, acceso desconocido', () => {
  const bad = (t) => plan({ create_tables: [t] }).errors.join(' | ');
  assert.match(bad(catalog('Productos')), /not valid/);
  assert.match(bad(catalog('1abc')), /not valid/);
  assert.match(bad(catalog('a-b')), /not valid/);
  assert.match(bad(catalog('x'.repeat(41))), /not valid/);
  assert.match(bad(catalog('select')), /reserved/);
  assert.match(bad(catalog('order')), /reserved/);
  assert.match(bad(catalog('pg_cosas')), /pg_ or wyrd_/);
  assert.match(bad(catalog('wyrd_mia')), /pg_ or wyrd_/);
  assert.match(bad(catalog('ok', [col('user')])), /reserved/);
  assert.match(bad(catalog('ok', [col('id')])), /automatically/);
  assert.match(bad(catalog('ok', [col('a', 'serial')])), /type must be one of/);
  assert.match(bad({ ...catalog(), access: 'public' }), /access must be one of/);
  assert.match(bad(catalog('ok', [])), /non-empty/);
  assert.match(bad(catalog('ok', [col('a'), col('a')])), /already exists or is repeated/);
  assert.match(bad(catalog('ok', [col('a', 'integer', { max_length: 5 })])), /max_length applies to text/);
  assert.match(bad(catalog('ok', [col('a', 'text', { max_length: 10001 })])), /max_length/);
  assert.match(bad(catalog('ok', [col('a', 'text', { references: 'x' })])), /references needs a uuid/);
  assert.match(plan({ borrar: [] }).errors[0], /not allowed/);
  assert.match(plan({ drop_tables: ['x'] }).errors[0], /not allowed/);
  assert.match(plan({}).errors[0], /empty/);
});

test('topes: más de 3 tablas nuevas, 20 en total, 31 columnas, más de 100 filas y fila de más de 4 KB', () => {
  const four = ['a', 'b', 'c', 'd'].map((n) => catalog(`t${n}`));
  assert.match(plan({ create_tables: four }).errors.join(), /At most 3 new tables/);
  const existing = Array.from({ length: 19 }, (_, i) => ({ name: `e${i}`, access: 'private', columns: [] }));
  assert.match(plan({ create_tables: [catalog('x1'), catalog('x2')] }, existing).errors.join(), /at most 20 tables/);
  assert.equal(plan({ create_tables: [catalog('x1')] }, existing).errors.length, 0);
  const many = Array.from({ length: 31 }, (_, i) => col(`c${i}`));
  assert.match(plan({ create_tables: [catalog('ok', many)] }).errors.join(), /at most 30 columns/);
  assert.equal(plan({ create_tables: [catalog('ok', many.slice(0, 30))] }).errors.length, 0);
  const rows = Array.from({ length: 101 }, (_, i) => ({ nombre: `n${i}` }));
  assert.match(plan({ create_tables: [catalog()], insert_rows: [{ table: 'productos', rows }] }).errors.join(), /At most 100 rows/);
  const big = { nombre: 'x'.repeat(4100) };
  assert.match(plan({ create_tables: [catalog('productos', [col('nombre', 'text', { max_length: 10000 })])], insert_rows: [{ table: 'productos', rows: [big] }] }).errors.join(), /4 KB/);
});

test('references: a una tabla existente o del mismo cambio (en cualquier orden); a una inexistente se rechaza; ciclos también', () => {
  const pedidos = { name: 'items', access: 'inbox', columns: [col('pedido', 'uuid', { references: 'pedidos' })] };
  const padre = { name: 'pedidos', access: 'inbox', columns: [col('cliente')] };
  const ok = plan({ create_tables: [pedidos, padre] });
  assert.deepEqual(ok.errors, []);
  assert.ok(ok.sql.indexOf('create table public."pedidos"') < ok.sql.indexOf('create table public."items"'), 'la referenciada se crea primero');
  assert.match(plan({ create_tables: [pedidos] }).errors.join(), /does not exist and is not created/);
  assert.deepEqual(plan({ create_tables: [pedidos] }, [{ name: 'pedidos', access: 'private', columns: [] }]).errors, []);
  const a = { name: 'a1', access: 'private', columns: [col('b', 'uuid', { references: 'b1' })] };
  const b = { name: 'b1', access: 'private', columns: [col('a', 'uuid', { references: 'a1' })] };
  assert.match(plan({ create_tables: [a, b] }).errors.join(), /cycle/);
});

test('add_columns: solo en tablas que existen, sin columnas obligatorias ni repetidas', () => {
  const schema = [{ name: 'productos', access: 'catalog', columns: [{ name: 'id', type: 'uuid', required: false }, { name: 'nombre', type: 'text', required: true }] }];
  assert.deepEqual(plan({ add_columns: [{ table: 'productos', columns: [col('foto')] }] }, schema).errors, []);
  assert.match(plan({ add_columns: [{ table: 'otra', columns: [col('foto')] }] }, schema).errors.join(), /does not exist/);
  assert.match(plan({ add_columns: [{ table: 'productos', columns: [col('nombre')] }] }, schema).errors.join(), /already exists/);
  assert.match(plan({ add_columns: [{ table: 'productos', columns: [col('foto', 'text', { required: true })] }] }, schema).errors.join(), /cannot be required/);
});

test('insert_rows: valida cada valor contra su tipo, columnas desconocidas, obligatorias y nulos', () => {
  const t = { name: 'p', access: 'catalog', columns: [col('nombre', 'text', { required: true }), col('precio', 'numeric'), col('n', 'integer'), col('ok', 'boolean'), col('dia', 'date'), col('cuando', 'timestamptz'), col('meta', 'jsonb'), col('u', 'uuid')] };
  const run = (rows) => plan({ create_tables: [t], insert_rows: [{ table: 'p', rows }] }).errors.join(' | ');
  assert.equal(run([{ nombre: 'a', precio: 12.5, n: 3, ok: true, dia: '2026-11-14', cuando: '2026-11-14T10:00:00Z', meta: { a: [1] }, u: '123e4567-e89b-12d3-a456-426614174000' }]), '');
  assert.match(run([{ precio: 1 }]), /"nombre" is required/);
  assert.match(run([{ nombre: null }]), /"nombre" is required/);
  assert.match(run([{ nombre: 'a', raro: 1 }]), /unknown or automatic/);
  assert.match(run([{ nombre: 'a', id: 'x' }]), /unknown or automatic/);
  assert.match(run([{ nombre: 5 }]), /must be text/);
  assert.match(run([{ nombre: 'a', n: 1.5 }]), /integer/);
  assert.match(run([{ nombre: 'a', precio: 'abc' }]), /plain number/);
  assert.match(run([{ nombre: 'a', ok: 'si' }]), /true or false/);
  assert.match(run([{ nombre: 'a', dia: '14/11/2026' }]), /YYYY-MM-DD/);
  assert.match(run([{ nombre: 'a', u: 'no' }]), /uuid/);
  assert.match(run([{ nombre: 'x'.repeat(2001) }]), /longer than 2000/);
  assert.match(plan({ insert_rows: [{ table: 'nada', rows: [{}] }] }).errors.join(), /does not exist/);
});

test('SQL: identificadores entre comillas, check de longitud, reglas por modo y NUNCA update ni delete', () => {
  const sqlOf = (access) => plan({ create_tables: [{ name: 'pedidos', access, columns: [col('cliente', 'text', { required: true, max_length: 80 }), col('nota')] }] }).sql;
  const inbox = sqlOf('inbox');
  assert.match(inbox, /create table public\."pedidos"/);
  assert.match(inbox, /id uuid primary key default gen_random_uuid\(\)/);
  assert.match(inbox, /created_at timestamptz default now\(\)/);
  assert.match(inbox, /"cliente" text not null check \(char_length\("cliente"\) <= 80\)/);
  assert.match(inbox, /"nota" text check \(char_length\("nota"\) <= 2000\)/);
  assert.match(inbox, /enable row level security/);
  assert.match(inbox, /create policy wyrd_public_insert on public\."pedidos" for insert to anon, authenticated with check \(true\)/);
  assert.doesNotMatch(inbox, /for select/);
  const cat = sqlOf('catalog');
  assert.match(cat, /comment on table public\."pedidos" is E'wyrd:access=catalog wyrd:read=public'/);
  assert.match(cat, /create policy wyrd_public_read .* for select to anon, authenticated using \(true\)/);
  assert.doesNotMatch(cat, /wyrd_public_insert/);
  const priv = sqlOf('private');
  assert.doesNotMatch(priv, /create policy/);
  for (const s of [inbox, cat, priv]) assert.doesNotMatch(s, /for (update|delete|all)/i);
});

test('modo de acceso: la marca del comentario manda; sin marca se deduce de las reglas; tipos de la base se normalizan', () => {
  assert.equal(accessOf({ comment: 'wyrd:access=inbox' }), 'inbox');
  assert.equal(accessOf({ comment: 'wyrd:access=catalog wyrd:read=public' }), 'catalog');
  assert.equal(accessOf({ comment: 'wyrd:read=public' }), 'catalog');
  assert.equal(accessOf({ has_read: true }), 'catalog');
  assert.equal(accessOf({ has_insert: true }), 'inbox');
  assert.equal(accessOf({}), 'private');
  assert.deepEqual(['character varying(80)', 'bigint', 'numeric(10,2)', 'timestamp with time zone', 'jsonb', 'uuid', 'point'].map(normalizeType), ['text', 'integer', 'numeric', 'timestamptz', 'jsonb', 'uuid', 'other']);
  const s = shapeSchema([{ table_name: 'a', comment: null, has_read: false, has_insert: true, columns: [{ name: 'x', type: 'text', required: true }] }]);
  assert.deepEqual(s, [{ name: 'a', access: 'inbox', columns: [{ name: 'x', type: 'text', required: true }] }]);
});

test('el texto para el modelo: sin base solo avisa; con base lleva el esquema y las reglas del sitio', () => {
  assert.match(dbSystemText({ ready: false, schema: [] }), /has NO database yet/);
  assert.doesNotMatch(dbSystemText({ ready: false, schema: [] }), /db_change tool|DB_CHANGE/);
  const t = dbSystemText({ ready: true, schema: [{ name: 'productos', access: 'catalog', columns: [{ name: 'nombre', type: 'text', required: true }] }] });
  assert.match(t, /productos \[catalog\]: nombre text required/);
  assert.match(t, /window\.wyrdDb already exists/);
  assert.match(t, /do NOT chain \.select\(\)/);
  assert.match(t, /Ajustes → Base de datos → Tablas/);
  assert.doesNotMatch(t, /NO_PUEDO|SEARCH|SUMMARY|DB_CHANGE/);
  assert.match(t, /db_change tool ONCE/);
  assert.doesNotMatch(t, /service/i);
});

// ---- Postgres REAL ----
async function world() {
  const db = await newDb();
  await db.exec(EXEC_SQL_DDL);
  return db;
}
const exec = (db, sql) => db.query('select public.exec_sql($1) as r', [sql]);
const schemaOf = async (db) => shapeSchema((await exec(db, SCHEMA_QUERY)).rows[0].r);

test('PG real: crear + insertar en una sola llamada; el esquema se lee con su modo; catálogo se lee, buzón solo recibe, update/delete no hacen nada', async () => {
  const db = await world();
  const change = {
    create_tables: [catalog('productos', [col('nombre', 'text', { required: true }), col('precio', 'numeric'), col('meta', 'jsonb')]),
      { name: 'pedidos', access: 'inbox', columns: [col('cliente', 'text', { required: true }), col('total', 'integer')] },
      { name: 'secretos', access: 'private', columns: [col('dato')] }],
    insert_rows: [{ table: 'productos', rows: [{ nombre: 'Juul 600', precio: 600, meta: { color: 'rojo' } }, { nombre: 'Pod', precio: '55.5' }] }],
  };
  const p = plan(change);
  assert.deepEqual(p.errors, []);
  await exec(db, p.sql);                                      // varias sentencias en UNA llamada de exec_sql
  const schema = await schemaOf(db);
  assert.deepEqual(schema.map((t) => [t.name, t.access]), [['pedidos', 'inbox'], ['productos', 'catalog'], ['secretos', 'private']]);
  assert.equal(schema.find((t) => t.name === 'productos').columns.find((c) => c.name === 'nombre').required, true);
  assert.equal(await count(db, 'productos'), 2);
  await db.exec('insert into public.secretos (dato) values (\'solo dueño\'), (\'otro\')');
  await db.exec('insert into public.pedidos (cliente, total) values (\'Ana\', 600)');

  await asAnon(db, async () => {
    assert.equal(await count(db, 'productos'), 2);            // catálogo: lectura pública
    assert.equal(await count(db, 'pedidos'), 0);              // buzón: NO se puede leer
    assert.equal(await count(db, 'secretos'), 0);             // privada: NO se puede leer
    assert.equal(await rejected(db, "insert into public.pedidos (cliente) values ('visitante')"), false);   // buzón: enviar sí
    assert.equal(await rejected(db, "insert into public.productos (nombre) values ('colado')"), true);      // catálogo: no se escribe
    assert.equal(await rejected(db, "insert into public.secretos (dato) values ('x')"), true);
    assert.equal((await db.query("update public.productos set precio = 1")).affectedRows ?? 0, 0);          // nunca update
    assert.equal((await db.query('delete from public.productos')).affectedRows ?? 0, 0);                    // nunca delete
    assert.equal((await db.query("update public.pedidos set cliente = 'x'")).affectedRows ?? 0, 0);
    assert.equal((await db.query('delete from public.pedidos')).affectedRows ?? 0, 0);
  });
  assert.equal(await count(db, 'pedidos'), 2);                // la fila del visitante quedó (y la del dueño intacta)
  assert.equal(await count(db, 'productos'), 2);
});

test('PG real: el check de longitud rechaza un texto largo; una columna requerida rechaza null', async () => {
  const db = await world();
  await exec(db, plan({ create_tables: [{ name: 'msgs', access: 'inbox', columns: [col('texto', 'text', { max_length: 5, required: true })] }] }).sql);
  await asAnon(db, async () => {
    assert.equal(await rejected(db, "insert into public.msgs (texto) values ('123456')"), true);
    assert.equal(await rejected(db, "insert into public.msgs (texto) values ('12345')"), false);
    assert.equal(await rejected(db, 'insert into public.msgs (texto) values (null)'), true);
  });
});

test('PG real: valores con comillas, saltos de línea, barras y un intento de inyección se guardan tal cual y no rompen nada', async () => {
  const db = await world();
  const nasty = ["O'Brien", 'línea 1\nlínea 2', 'ruta C:\\temp\\nuevo', "x'); drop table productos; --", "$$; select 1; $$", 'tab\tpegado', 'emoji 🔥 y "comillas"'];
  const p = plan({ create_tables: [catalog('productos', [col('nombre'), col('meta', 'jsonb')])], insert_rows: [{ table: 'productos', rows: nasty.map((n) => ({ nombre: n, meta: { dato: n } })) }] });
  assert.deepEqual(p.errors, []);
  await exec(db, p.sql);
  const got = (await db.query('select nombre, meta from public.productos order by created_at, nombre')).rows;
  assert.deepEqual(got.map((r) => r.nombre).sort(), [...nasty].sort());
  assert.deepEqual(got.map((r) => r.meta.dato).sort(), [...nasty].sort());
  assert.equal(await count(db, 'productos'), nasty.length);
  // un NOMBRE con intento de inyección nunca llega al SQL: la validación lo rechaza
  for (const evil of ['x"; drop table productos; --', 'x; drop table productos', "x'", 'x y', 'x"']) {
    assert.ok(plan({ create_tables: [catalog(evil)] }).errors.length > 0, evil);
    assert.ok(plan({ create_tables: [catalog('ok', [col(evil)])] }).errors.length > 0, evil);
    assert.ok(plan({ add_columns: [{ table: evil, columns: [col('a')] }] }, [{ name: 'ok', access: 'private', columns: [] }]).errors.length > 0, evil);
  }
  assert.equal(plan({ create_tables: [catalog('ok')], insert_rows: [{ table: 'ok', rows: [{ 'nombre"); drop table x; --': 'a' }] }] }).errors.length, 1);
});

test('PG real: todo o nada. Si una sentencia del cambio falla, no queda NINGUNA tabla a medias', async () => {
  const db = await world();
  await exec(db, plan({ create_tables: [{ name: 'viejas', access: 'private', columns: [col('a')] }] }).sql);
  // la tabla «viejas» ya existe pero el esquema que ve el servidor está desactualizado: la segunda sentencia revienta
  const p = plan({ create_tables: [catalog('nuevas'), { name: 'viejas', access: 'private', columns: [col('a')] }] });
  assert.deepEqual(p.errors, []);
  await assert.rejects(() => exec(db, p.sql), /already exists/);
  const names = (await schemaOf(db)).map((t) => t.name);
  assert.deepEqual(names, ['viejas']);                        // «nuevas» NO quedó
});

test('PG real: add_columns y filas en una tabla que ya existe', async () => {
  const db = await world();
  await exec(db, plan({ create_tables: [catalog('productos', [col('nombre')])] }).sql);
  const schema = await schemaOf(db);
  const p = plan({ add_columns: [{ table: 'productos', columns: [col('stock', 'integer'), col('nota', 'text', { max_length: 10 })] }], insert_rows: [{ table: 'productos', rows: [{ nombre: 'A', stock: 3 }, { nombre: 'B' }] }] }, schema);
  assert.deepEqual(p.errors, []);
  await exec(db, p.sql);
  const rows = (await db.query('select nombre, stock from public.productos order by nombre')).rows;
  assert.deepEqual(rows, [{ nombre: 'A', stock: 3 }, { nombre: 'B', stock: null }]);
  assert.deepEqual(p.changed.map((c) => c.action), ['columns_added', 'rows_added']);
});

test('PG real: references crea la llave y la fila hija respeta a la madre', async () => {
  const db = await world();
  const p = plan({ create_tables: [{ name: 'pedidos', access: 'inbox', columns: [col('cliente')] }, { name: 'lineas', access: 'inbox', columns: [col('pedido', 'uuid', { references: 'pedidos' })] }] });
  await exec(db, p.sql);
  assert.equal(await rejected(db, "insert into public.lineas (pedido) values ('123e4567-e89b-12d3-a456-426614174000')"), true);
  const id = (await db.query("insert into public.pedidos (cliente) values ('x') returning id")).rows[0].id;
  assert.equal(await rejected(db, 'insert into public.lineas (pedido) values ($1)', [id]), false);
});

test('los topes de DB_LIMITS son los del brief', () => {
  assert.deepEqual(DB_LIMITS, { newTables: 3, tables: 20, columns: 30, rows: 100, rowBytes: 4096, textDefault: 2000, textMax: 10000 });
});

// ---- B: cambiar UNA celda desde Ajustes → Tablas ----
const ID = '123e4567-e89b-12d3-a456-426614174000';
const cellSchema = [
  { name: 'productos', access: 'catalog', columns: [{ name: 'id', type: 'uuid', required: false }, { name: 'created_at', type: 'timestamptz', required: false }, { name: 'nombre', type: 'text', required: true }, { name: 'precio', type: 'numeric', required: false }, { name: 'activo', type: 'boolean', required: false }] },
  { name: 'pedidos', access: 'inbox', columns: [{ name: 'id', type: 'uuid', required: false }, { name: 'cliente', type: 'text', required: true }] },
  { name: 'raros', access: 'private', columns: [{ name: 'id', type: 'uuid', required: false }, { name: 'forma', type: 'other', required: false }] },
];
const cell = (o) => planCellUpdate({ table: 'productos', id: ID, column: 'precio', value: 700, ...o }, cellSchema);

test('celda: valida tabla, buzón de solo lectura, fila, columna y valor', () => {
  assert.match(cell({}).sql, /^update public\."productos" set "precio" = 700 where id = E'123e4567-e89b-12d3-a456-426614174000'::uuid;$/);
  assert.equal(cell({}).type, 'numeric');
  assert.equal(cell({ table: 'nada' }).code, 'NO_TABLE');
  assert.equal(cell({ table: 'pedidos', column: 'cliente', value: 'x' }).code, 'READ_ONLY');
  assert.equal(cell({ id: 'no-es-uuid' }).code, 'BAD_ROW');
  assert.equal(cell({ id: `${ID}'; drop table productos; --` }).code, 'BAD_ROW');
  assert.equal(cell({ column: 'id', value: ID }).code, 'NO_COLUMN');
  assert.equal(cell({ column: 'created_at', value: '2026-01-01T00:00:00Z' }).code, 'NO_COLUMN');
  assert.equal(cell({ column: 'no_existe' }).code, 'NO_COLUMN');
  assert.deepEqual([cell({ value: 'abc' }).code, cell({ value: 'abc' }).type], ['INVALID_VALUE', 'numeric']);
  assert.equal(cell({ column: 'activo', value: 'si' }).code, 'INVALID_VALUE');
  assert.equal(cell({ column: 'nombre', value: null }).code, 'INVALID_VALUE');          // obligatoria: no se vacía
  assert.match(cell({ column: 'precio', value: null }).sql, /set "precio" = null/);    // opcional: sí
  assert.equal(cell({ column: 'nombre', value: 'x'.repeat(10001) }).code, 'INVALID_VALUE');
  assert.equal(planCellUpdate({ table: 'raros', id: ID, column: 'forma', value: 'x' }, cellSchema).code, 'INVALID_VALUE');   // tipo que no se rellena desde aquí
});

test('celda, PG real: cambia SOLO esa fila y esa columna; comillas e inyección se guardan tal cual; una tabla con nombre raro funciona', async () => {
  const db = await world();
  await exec(db, plan({ create_tables: [catalog('productos', [col('nombre', 'text', { required: true }), col('precio', 'numeric')])], insert_rows: [{ table: 'productos', rows: [{ nombre: 'Device', precio: 19.99 }, { nombre: 'Pod', precio: 5 }] }] }).sql);
  const schema = await schemaOf(db);
  const ids = Object.fromEntries((await db.query('select id, nombre from public.productos')).rows.map((r) => [r.nombre, r.id]));
  const run = async (o) => { const p = planCellUpdate({ table: 'productos', ...o }, schema); assert.equal(p.error, undefined, p.error); await exec(db, p.sql); };
  await run({ id: ids.Device, column: 'precio', value: '24.5' });
  const got = Object.fromEntries((await db.query('select nombre, precio::float8 as precio from public.productos')).rows.map((r) => [r.nombre, r.precio]));
  assert.deepEqual(got, { Device: 24.5, Pod: 5 });                                  // la otra fila NO cambió
  const nasty = "x'); drop table productos; -- \\ \n";
  await run({ id: ids.Pod, column: 'nombre', value: nasty });
  assert.equal((await db.query('select nombre from public.productos where id = $1', [ids.Pod])).rows[0].nombre, nasty);
  assert.equal(await count(db, 'productos'), 2);
  // el chequeo de existencia usa el mismo where: una fila inventada no existe
  const ghost = planCellUpdate({ table: 'productos', id: '00000000-0000-4000-8000-000000000000', column: 'precio', value: 1 }, schema);
  assert.deepEqual((await exec(db, ghost.existsSql)).rows[0].r, []);
  assert.equal((await exec(db, planCellUpdate({ table: 'productos', id: ids.Device, column: 'precio', value: 1 }, schema).existsSql)).rows[0].r.length, 1);
  // tabla creada «a mano» con un nombre con comillas y espacios
  await db.exec('create table public."Mi ""Tabla""" (id uuid primary key default gen_random_uuid(), dato text)');
  await db.exec("insert into public.\"Mi \"\"Tabla\"\"\" (dato) values ('a')");
  const s2 = await schemaOf(db);
  const rid = (await db.query('select id from public."Mi ""Tabla"""')).rows[0].id;
  const p2 = planCellUpdate({ table: 'Mi "Tabla"', id: rid, column: 'dato', value: 'b' }, s2);
  assert.equal(p2.error, undefined);
  await exec(db, p2.sql);
  assert.equal((await db.query('select dato from public."Mi ""Tabla"""')).rows[0].dato, 'b');
});

test('el modelo recibe la regla: cambia los datos de las tablas con update_rows y no puede borrar filas', () => {
  const t = dbSystemText({ ready: true, schema: [] });
  assert.match(t, /update_rows { table, changes/);
  assert.doesNotMatch(systemPrompt(false, { dbOn: true, dbReady: true }), /haz clic en la celda/);
  assert.match(t, /still shows a value as fixed text in the HTML, connect it/);
});

// ============================ D3: cuentas, «user» y «members» ============================
const userTable = (name = 'pedidos', columns = [col('total', 'integer'), col('nota')]) => ({ name, access: 'user', columns });
const membersTable = (name = 'recetas', columns = [col('titulo', 'text', { required: true })]) => ({ name, access: 'members', columns });

test('D3 SQL: «user» agrega user_id con default y llave a auth.users, y SOLO las cuatro reglas to authenticated con user_id = auth.uid()', () => {
  const p = plan({ accounts: true, create_tables: [userTable()] });
  assert.deepEqual(p.errors, []);
  assert.equal(p.accounts, true);
  assert.match(p.sql, /user_id uuid not null default auth\.uid\(\) references auth\.users\(id\) on delete cascade/);
  assert.match(p.sql, /create policy wyrd_user_select on public\."pedidos" for select to authenticated using \(user_id = auth\.uid\(\)\);/);
  assert.match(p.sql, /create policy wyrd_user_insert on public\."pedidos" for insert to authenticated with check \(user_id = auth\.uid\(\)\);/);
  assert.match(p.sql, /create policy wyrd_user_update on public\."pedidos" for update to authenticated using \(user_id = auth\.uid\(\)\) with check \(user_id = auth\.uid\(\)\);/);
  assert.match(p.sql, /create policy wyrd_user_delete on public\."pedidos" for delete to authenticated using \(user_id = auth\.uid\(\)\);/);
  assert.equal((p.sql.match(/create policy/g) ?? []).length, 4);
  assert.doesNotMatch(p.sql, /to anon/);
  assert.match(p.sql, /comment on table public\."pedidos" is E'wyrd:access=user'/);
});

test('D3 SQL: «members» solo lee, to authenticated, sin escritura ni anon', () => {
  const p = plan({ accounts: true, create_tables: [membersTable()] });
  assert.deepEqual(p.errors, []);
  assert.match(p.sql, /create policy wyrd_members_read on public\."recetas" for select to authenticated using \(true\);/);
  assert.equal((p.sql.match(/create policy/g) ?? []).length, 1);
  assert.doesNotMatch(p.sql, /to anon|user_id|for (insert|update|delete)/);
});

test('D3: «accounts» es obligatorio al crear «user» o «members»; solo vale true; un cambio de solo cuentas es válido', () => {
  assert.match(plan({ create_tables: [userTable()] }).errors.join(), /needs "accounts": true/);
  assert.match(plan({ create_tables: [membersTable()] }).errors.join(), /needs "accounts": true/);
  assert.match(plan({ accounts: false, create_tables: [userTable()] }).errors.join(), /accounts can only be true/);
  assert.match(plan({ accounts: 'si' }).errors.join(), /accounts can only be true/);
  const only = plan({ accounts: true });
  assert.deepEqual([only.errors, only.sql, only.accounts], [[], '', true]);
  const noAcc = plan({ create_tables: [catalog()] });
  assert.deepEqual([noAcc.errors, noAcc.accounts], [[], false]);
});

test('D3: el modelo no declara user_id en «user», no puede insertar filas ahí, ni mandar user_id', () => {
  assert.match(plan({ accounts: true, create_tables: [userTable('p', [col('user_id', 'uuid')])] }).errors.join(), /user_id is added automatically/);
  assert.match(plan({ accounts: true, create_tables: [userTable()], insert_rows: [{ table: 'pedidos', rows: [{ total: 1 }] }] }).errors.join(), /"user" table: every row belongs to a signed-in visitor/);
  const schema = [{ name: 'mios', access: 'user', columns: [{ name: 'id', type: 'uuid', required: false }, { name: 'user_id', type: 'uuid', required: false }, { name: 'total', type: 'integer', required: false }] }];
  assert.match(plan({ insert_rows: [{ table: 'mios', rows: [{ total: 1 }] }] }, schema).errors.join(), /"user" table/);
  assert.match(plan({ add_columns: [{ table: 'mios', columns: [col('user_id', 'uuid')] }] }, schema).errors.join(), /already exists/);
  // en «members» sí se pueden cargar filas desde el chat
  assert.deepEqual(plan({ accounts: true, create_tables: [membersTable()], insert_rows: [{ table: 'recetas', rows: [{ titulo: 'Pan' }] }] }).errors, []);
  assert.equal(plan({ accounts: true, create_tables: [userTable()], add_columns: [] }).errors.length, 0);
});

test('D3: accessOf reconoce los CINCO modos (por marca y por reglas) y el esquema los trae', () => {
  for (const m of ['catalog', 'inbox', 'private', 'user', 'members']) assert.equal(accessOf({ comment: `wyrd:access=${m}` }), m);
  assert.equal(accessOf({ has_user: true }), 'user');
  assert.equal(accessOf({ has_members: true }), 'members');
  assert.equal(accessOf({ has_read: true, has_user: true }), 'catalog');
  assert.match(SCHEMA_QUERY, /wyrd_user_select/);
  assert.match(SCHEMA_QUERY, /wyrd_members_read/);
  const t = dbSystemText({ ready: true, schema: [{ name: 'pedidos', access: 'user', columns: [] }, { name: 'recetas', access: 'members', columns: [] }], accounts: true });
  assert.match(t, /pedidos \[user\]/);
  assert.match(t, /recetas \[members\]/);
});

test('D3 celda: una tabla «user» es de solo lectura para el dueño; «members» se puede editar', () => {
  const schema = [
    { name: 'mios', access: 'user', columns: [{ name: 'id', type: 'uuid', required: false }, { name: 'nota', type: 'text', required: false }] },
    { name: 'recetas', access: 'members', columns: [{ name: 'id', type: 'uuid', required: false }, { name: 'titulo', type: 'text', required: true }] },
  ];
  assert.equal(planCellUpdate({ table: 'mios', id: ID, column: 'nota', value: 'x' }, schema).code, 'READ_ONLY');
  assert.equal(planCellUpdate({ table: 'recetas', id: ID, column: 'titulo', value: 'Pan' }, schema).error, undefined);
});

test('D3 texto para el modelo: cuentas encendidas/apagadas, uso de wyrdDb.auth, mensajes y los NO_PUEDO de roles y Google/correo', () => {
  const off = dbSystemText({ ready: true, schema: [], accounts: false });
  const on = dbSystemText({ ready: true, schema: [], accounts: true });
  assert.match(off, /Accounts are currently OFF/);
  assert.match(on, /Accounts are currently ON/);
  for (const t of [off, on]) {
    assert.match(t, /signInWithPassword/);
    assert.match(t, /onAuthStateChange/);
    assert.match(t, /minimum password 8/);
    assert.match(t, /NEVER show the raw technical message/);
    assert.match(t, /do NOT send user_id/);
    assert.match(t, /Never store passwords or tokens/);
    assert.doesNotMatch(t, /NO_PUEDO/);
    assert.match(systemPrompt(false, { dbOn: true, dbReady: true }), /Eso necesita roles de administrador; llega en un siguiente bloque. Mientras, lo recibido se ve en Ajustes → Base de datos./);
    assert.match(t, /En la vista previa la sesión no se conserva al recargar; en el sitio publicado sí\./);
    assert.doesNotMatch(t, /service_role|SERVICE_ROLE|eyJ/);
  }
});

// ---- Postgres REAL: dos usuarios A y B ----
async function accountsWorld() {
  const db = await world();
  await exec(db, plan({ accounts: true, create_tables: [userTable('pedidos', [col('total', 'integer'), col('nota')]), membersTable(), catalog('productos', [col('nombre')])] }).sql);
  const mk = async (email) => (await db.query('insert into auth.users (email) values ($1) returning id', [email])).rows[0].id;
  const A = await mk('a@ejemplo.test');
  const B = await mk('b@ejemplo.test');
  await db.exec("insert into public.recetas (titulo) values ('Pan de la casa')");
  await db.exec("insert into public.productos (nombre) values ('Juul')");
  return { db, A, B };
}

test('PG real (dos usuarios): A inserta lo suyo sin mandar user_id y solo ve lo suyo; no lee, cambia ni borra lo de B', async () => {
  const { db, A, B } = await accountsWorld();
  await asUser(db, A, async () => { await db.query("insert into public.pedidos (total, nota) values (10, 'de A')"); });
  await asUser(db, B, async () => { await db.query("insert into public.pedidos (total, nota) values (20, 'de B')"); await db.query("insert into public.pedidos (total, nota) values (21, 'de B 2')"); });
  assert.equal(await count(db, 'pedidos'), 3);                                           // el dueño (rol de servicio) ve todo
  await asUser(db, A, async () => {
    const rows = (await db.query('select nota, user_id from public.pedidos order by nota')).rows;
    assert.deepEqual(rows.map((r) => r.nota), ['de A']);                                  // A ve solo lo suyo
    assert.equal(rows[0].user_id, A);                                                     // y el user_id lo puso la base
    assert.equal((await db.query("update public.pedidos set nota = 'robado' where nota like 'de B%'")).affectedRows ?? 0, 0);   // no cambia lo de B
    assert.equal((await db.query("delete from public.pedidos where nota like 'de B%'")).affectedRows ?? 0, 0);                   // no borra lo de B
  });
  assert.deepEqual((await db.query("select nota from public.pedidos where user_id = $1 order by nota", [B])).rows.map((r) => r.nota), ['de B', 'de B 2']);   // lo de B intacto
  await asUser(db, B, async () => { assert.equal(await count(db, 'pedidos'), 2); });
});

test('PG real (dos usuarios): A no puede insertar con el user_id de B ni pasar su propia fila a B; sí cambia y borra lo suyo', async () => {
  const { db, A, B } = await accountsWorld();
  await asUser(db, A, async () => {
    await db.query("insert into public.pedidos (total, nota) values (1, 'mía')");
    assert.equal(await rejected(db, 'insert into public.pedidos (user_id, total) values ($1, 5)', [B]), true);        // insertar a nombre de B
    assert.equal(await rejected(db, "update public.pedidos set user_id = $1 where nota = 'mía'", [B]), true);        // regalar/traspasar su fila a B
    assert.equal((await db.query("update public.pedidos set nota = 'editada' where nota = 'mía'")).affectedRows ?? 0, 1);   // lo suyo sí
    assert.equal((await db.query("delete from public.pedidos where nota = 'editada'")).affectedRows ?? 0, 1);
    assert.equal(await count(db, 'pedidos'), 0);
  });
  assert.equal(await count(db, 'pedidos'), 0);
});

test('PG real: un visitante SIN sesión no lee ni escribe nada de «user» ni de «members»; con sesión «members» se lee pero no se escribe', async () => {
  const { db, A } = await accountsWorld();
  await asUser(db, A, async () => { await db.query("insert into public.pedidos (total) values (7)"); });
  await asAnon(db, async () => {
    assert.equal(await count(db, 'pedidos'), 0);
    assert.equal(await count(db, 'recetas'), 0);
    assert.equal(await rejected(db, 'insert into public.pedidos (total) values (1)'), true);
    assert.equal(await rejected(db, "insert into public.recetas (titulo) values ('colado')"), true);
    assert.equal((await db.query("update public.recetas set titulo = 'x'")).affectedRows ?? 0, 0);
    assert.equal((await db.query('delete from public.pedidos')).affectedRows ?? 0, 0);
    assert.equal(await count(db, 'productos'), 1);                                         // el catálogo sigue siendo público
  });
  await asUser(db, A, async () => {
    assert.equal(await count(db, 'recetas'), 1);                                           // miembros leen
    assert.equal(await rejected(db, "insert into public.recetas (titulo) values ('colado')"), true);
    assert.equal((await db.query("update public.recetas set titulo = 'x'")).affectedRows ?? 0, 0);
    assert.equal((await db.query('delete from public.recetas')).affectedRows ?? 0, 0);
  });
  assert.equal(await count(db, 'recetas'), 1);
});

test('PG real: borrar un usuario borra sus filas (on delete cascade) y la tabla se lee con su modo «user»', async () => {
  const { db, A, B } = await accountsWorld();
  await asUser(db, A, async () => { await db.query('insert into public.pedidos (total) values (1)'); });
  await asUser(db, B, async () => { await db.query('insert into public.pedidos (total) values (2)'); });
  const schema = await schemaOf(db);
  assert.deepEqual(schema.map((t) => [t.name, t.access]), [['pedidos', 'user'], ['productos', 'catalog'], ['recetas', 'members']]);
  assert.ok(schema.find((t) => t.name === 'pedidos').columns.some((c) => c.name === 'user_id'));
  await db.query('delete from auth.users where id = $1', [A]);
  assert.equal(await count(db, 'pedidos'), 1);
});

test('D3b: recuperar contraseña y confirmación solo se ofrecen con el correo activo; Google siempre', () => {
  const off = dbSystemText({ ready: true, schema: [], accounts: true });
  assert.doesNotMatch(off, /PASSWORD RECOVERY/);
  assert.match(off, /GOOGLE SIGN-IN/);
  assert.match(off, /wyrdAuth\.google\(\)/);
  const on = dbSystemText({ ready: true, schema: [], accounts: true, mail: { email: true, confirm: false, published: true } });
  assert.match(on, /resetPasswordForEmail/);
  assert.match(on, /PASSWORD_RECOVERY/);
  assert.match(on, /Si ese correo tiene cuenta, te llegará un enlace/);
  assert.doesNotMatch(on, /funcionará cuando publiques/);
  assert.doesNotMatch(on, /Email confirmation is ON/);
  const unpublished = dbSystemText({ ready: true, schema: [], accounts: true, mail: { email: true, confirm: true, published: false } });
  assert.match(unpublished, /Recuperar contraseña funcionará cuando publiques el sitio\./);
  assert.match(unpublished, /Email confirmation is ON/);
  assert.match(unpublished, /Revisa tu correo para activar tu cuenta/);
});

test('D3b: la negativa de recuperar contraseña desaparece solo con el correo activo', () => {
  assert.match(systemPrompt(false, { dbOn: true, dbReady: true }), /Recuperar la contraseña y confirmar el correo todavía no están disponibles/);
  assert.doesNotMatch(systemPrompt(false, { dbOn: true, dbReady: true, mailOn: true }), /Recuperar la contraseña y confirmar/);
  assert.doesNotMatch(systemPrompt(false, { dbOn: true, dbReady: true }), /correo y Google/);   // Google ya no es «un siguiente bloque»
});
