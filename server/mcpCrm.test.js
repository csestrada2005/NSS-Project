// WN6 M2: herramientas del CRM (solo lectura). Se llaman directo, sin HTTP; el flujo con ficha ya lo cubre mcp.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakeDb.js';
import { registerCrmTools, todayMx, cleanSearch } from './mcpCrm.js';
import { toolResult, fitResult } from './routes/mcp.js';

const NOW = new Date('2026-12-01T18:00:00Z');   // 12:00 en México
const G1 = '11111111-1111-4111-8111-111111111111';
const G2 = '22222222-2222-4222-8222-222222222222';
const L1 = '33333333-3333-4333-8333-333333333333';

function setup(role, { userId = 'u1', rpc = {} } = {}) {
  const tables = {
    profiles: [{ id: 'u1', role }, { id: 'u2', role: 'vendedor' }],
    crm_tasks: [
      { id: 't1', title: 'Vencida', status: 'pendiente', due_date: '2026-11-28', assigned_to: 'u1' },
      { id: 't2', title: 'De hoy', status: 'en_curso', due_date: '2026-12-01', assigned_to: 'u1' },
      { id: 't3', title: 'Mañana', status: 'pendiente', due_date: '2026-12-02', assigned_to: 'u1' },
      { id: 't4', title: 'Hecha', status: 'hecha', due_date: '2026-11-20', assigned_to: 'u1' },
      { id: 't5', title: 'De otra', status: 'pendiente', due_date: '2026-11-20', assigned_to: 'u2' },
      { id: 't6', title: 'Cancelada', status: 'cancelada', due_date: '2026-11-20', assigned_to: 'u1' },
    ],
    crm_meetings: [
      { id: 'm1', topic: 'Mía', proposed_at: '2026-12-01T10:00:00-06:00', status: 'confirmed', requested_by: 'u1' },
      { id: 'm2', topic: 'Ajena', proposed_at: '2026-12-01T11:00:00-06:00', status: 'confirming', requested_by: 'u2' },
      { id: 'm3', topic: 'Cancelada', proposed_at: '2026-12-01T12:00:00-06:00', status: 'cancelled', requested_by: 'u1' },
      { id: 'm4', topic: 'Ayer', proposed_at: '2026-11-30T10:00:00-06:00', status: 'confirmed', requested_by: 'u1' },
    ],
    contacts: [{ id: L1, name: 'Ana', email: 'Ana@Test.mx', phone: '5512345678', in_pool: true, owner_id: null, created_at: '2026-11-01' }],
    crm_change_requests: [{ id: 'cr1', group_id: G1, author_id: 'c1', body: 'Cambia el logo', status: 'nuevo', created_at: '2026-11-05' }],
    crm_project_updates: [{ id: 'up1', group_id: G1, body: 'Avance 1', created_at: '2026-11-04' }],
    deals: [{ id: 'd1', title: 'Sitio Ana', stage: 'proposal', contact_id: L1, created_at: '2026-11-02' }],
    deal_stage_history: [{ id: 'h1', deal_id: 'd1', stage: 'proposal', created_at: '2026-11-02' }],
    crm_client_files: [
      { id: 'f1', group_id: G1, kind: 'file', name: 'logo.png', path: `${G1}/logo.png`, created_at: '2026-11-03' },
      { id: 'f2', group_id: G1, kind: 'link', name: 'Drive', url: 'https://drive.test/x', created_at: '2026-11-04' },
    ],
  };
  const touched = [];
  const watch = (db) => ({ ...db, from: (t) => { touched.push(t); return db.from(t); } });
  const user = fakeDb(tables, { rpc });
  const userDb = watch({ ...user, storage: { from: (b) => ({ createSignedUrl: async (p, s) => ({ data: { signedUrl: `https://sb.test/${b}/${p}?t=${s}` } }) }) } });
  const admin = watch(fakeDb(tables));
  const tools = {};
  registerCrmTools({
    tool: (name, _c, scope, run) => { tools[name] = { scope, run }; },
    userDb: async () => userDb, admin, userId, toolResult, fitResult,
    toolError: (m) => ({ isError: true, content: [{ type: 'text', text: m }] }), now: () => NOW,
  });
  const call = async (name, args = {}) => {
    const r = await tools[name].run(args);
    return r.isError ? { error: r.content[0].text } : JSON.parse(r.content[0].text).datos;
  };
  return { tools, call, touched, tables: user._store };
}

test('auxiliares: hoy en México y limpiar búsqueda', () => {
  assert.equal(todayMx(new Date('2026-12-02T05:00:00Z')), '2026-12-01');   // 23:00 del 1 en México
  assert.equal(cleanSearch('ana,(x)*%"'), 'ana  x');
});

test('herramientas: 10 de lectura (crm:read) y 4 de escritura (crm:write)', () => {
  const { tools } = setup('admin');
  const by = (scope) => Object.keys(tools).filter((n) => tools[n].scope === scope).sort();
  assert.deepEqual(by('crm:read'), ['crm_draft_project_update', 'crm_finance_month', 'crm_get_design_brief', 'crm_get_lead', 'crm_list_change_requests', 'crm_list_deals', 'crm_list_projects', 'crm_list_tasks', 'crm_search_leads', 'crm_today']);
  assert.deepEqual(by('crm:write'), ['crm_create_leads', 'crm_create_task', 'crm_mark_change_request', 'crm_update_lead']);
});

test('crm_create_leads: salta repetidos (contra lo que ves y dentro de la lista) y crea el resto con la sesión', async () => {
  const s = setup('vendedor');
  const r = await s.call('crm_create_leads', { al_pool: true, leads: [
    { nombre: 'PRUEBA-M4 Uno', correo: 'uno@test.mx' },
    { nombre: 'Ana otra vez', correo: 'ana@test.mx' },          // ya existe (otra capitalización)
    { nombre: 'PRUEBA-M4 Dos', telefono: '5598765432' },
    { nombre: 'Uno repetido', correo: 'UNO@test.mx' },          // repetido dentro de la lista
  ] });
  assert.deepEqual(r.creados.map((c) => c.nombre), ['PRUEBA-M4 Uno', 'PRUEBA-M4 Dos']);
  assert.deepEqual(r.repetidos, [{ nombre: 'Ana otra vez', motivo: 'correo repetido' }, { nombre: 'Uno repetido', motivo: 'correo repetido' }]);
  const nuevo = s.tables.contacts.find((c) => c.name === 'PRUEBA-M4 Uno');
  assert.deepEqual([nuevo.user_id, nuevo.in_pool, nuevo.type, nuevo.status, nuevo.source], ['u1', true, 'lead', 'new', 'Claude']);
});

test('crm_update_lead, crm_create_task y crm_mark_change_request', async () => {
  const s = setup('admin');
  const u = await s.call('crm_update_lead', { lead_id: L1, cambios: { empresa: 'Ana SA', etapa: 'contacted' } });
  assert.deepEqual([u.contacto.company, u.contacto.status], ['Ana SA', 'contacted']);
  assert.equal((await s.call('crm_update_lead', { lead_id: G2, cambios: { empresa: 'X' } })).error, 'Contacto no encontrado, o no eres su dueño.');
  assert.equal((await s.call('crm_update_lead', { lead_id: L1, cambios: {} })).error, 'No hay nada que cambiar.');
  const t = await s.call('crm_create_task', { titulo: 'PRUEBA-M4 tarea', fecha: '2026-12-01' });
  assert.deepEqual([t.tarea.assigned_to, s.tables.crm_tasks.at(-1).created_by], ['u1', 'u1']);
  const m = await s.call('crm_mark_change_request', { cambio_id: '55555555-5555-4555-8555-555555555555', estado: 'hecho' });
  assert.equal(m.error, 'Cambio no encontrado, o no eres del equipo de ese proyecto.');
  s.tables.crm_change_requests[0].id = '55555555-5555-4555-8555-555555555555';
  assert.equal((await s.call('crm_mark_change_request', { cambio_id: '55555555-5555-4555-8555-555555555555', estado: 'en_curso' })).cambio.status, 'en_curso');
});

test('crm_draft_project_update no escribe nada', async () => {
  const s = setup('admin', { rpc: { crm_group_brief: () => ({ company: 'Ana SA' }) } });
  const before = JSON.stringify(s.tables);
  const r = await s.call('crm_draft_project_update', { proyecto_id: G1 });
  assert.deepEqual([r.brief.company, r.ultimos_avisos.length, r.cambios_pedidos[0].estado], ['Ana SA', 1, 'nuevo']);
  assert.equal(JSON.stringify(s.tables), before);
});

test('crm_today: vencidas y de hoy; juntas de hoy sin canceladas; vendedor solo las suyas, admin todas', async () => {
  const v = await setup('vendedor').call('crm_today');
  assert.equal(v.hoy, '2026-12-01');
  assert.deepEqual(v.tareas_vencidas.map((t) => t.id), ['t1']);
  assert.deepEqual(v.tareas_de_hoy.map((t) => t.id), ['t2']);
  assert.deepEqual(v.juntas_de_hoy.map((m) => m.id), ['m1']);
  const a = await setup('admin').call('crm_today');
  assert.deepEqual(a.juntas_de_hoy.map((m) => [m.id, m.status, m.mia]), [['m1', 'confirmed', true], ['m2', 'pending', false]]);
  assert.ok(!('requested_by' in a.juntas_de_hoy[0]));
});

test('crm_list_tasks: abiertas por defecto, vencidas y sin canceladas', async () => {
  const { call } = setup('admin');
  assert.deepEqual((await call('crm_list_tasks')).filas.map((t) => t.id).sort(), ['t1', 't2', 't3', 't5']);
  assert.deepEqual((await call('crm_list_tasks', { filtro: 'vencidas' })).filas.map((t) => t.id).sort(), ['t1', 't5']);
  const all = await call('crm_list_tasks', { filtro: 'todas', persona_id: '00000000-0000-4000-8000-000000000000' });
  assert.deepEqual(all.filas, []);
  assert.equal(all.total, 0);
});

test('crm_get_lead: datos, tratos con historial; inexistente = no encontrado', async () => {
  const { call } = setup('admin');
  const r = await call('crm_get_lead', { lead_id: L1 });
  assert.equal(r.contacto.name, 'Ana');
  assert.deepEqual(r.tratos[0].historial.map((h) => h.id), ['h1']);
  assert.equal((await call('crm_get_lead', { lead_id: G2 })).error, 'Contacto no encontrado.');
});

test('crm_search_leads pagina con total', async () => {
  const r = await setup('admin').call('crm_search_leads', { solo_pool: true });
  assert.deepEqual([r.filas.length, r.total, r.hay_mas], [1, 1, false]);
});

test('crm_get_design_brief: brief + archivos con enlace de 10 min; sin brief = no encontrado', async () => {
  const brief = { company: 'Ana SA', scope: 'Sitio', timeline: '2 semanas', deadline: '2026-12-20', forge_project_id: null };
  const { call } = setup('admin', { rpc: { crm_group_brief: ({ gid }) => (gid === G1 ? brief : null) } });
  const r = await call('crm_get_design_brief', { proyecto_id: G1 });
  assert.equal(r.brief.company, 'Ana SA');
  assert.deepEqual(r.archivos.map((f) => [f.tipo, f.url]), [['archivo', `https://sb.test/client-files/${G1}/logo.png?t=600`], ['enlace', 'https://drive.test/x']]);
  assert.equal((await call('crm_get_design_brief', { proyecto_id: G2 })).error, 'Proyecto no encontrado.');
});

test('crm_finance_month: cifras del mes; sin permiso para otros roles; nunca toca bancos ni pagos al equipo', async () => {
  const overview = { income_by_month: [{ month: '2026-12-01', paid: '1500' }], pending_total: '300', overdue_total: '0', receivables: [], mrr: '999' };
  const ok = setup('admin', { rpc: { crm_finance_overview: ({ p_from }) => (p_from === '2026-12-01' ? overview : null) } });
  assert.deepEqual(await ok.call('crm_finance_month'), { mes: '2026-12', cobrado: 1500, pendiente_total: 300, vencido: 0, mensualidades: 999, cuentas_por_cobrar: [], moneda: 'MXN' });
  // La base contesta 42501 a quien no es admin ni finanzas (fakeDb no lo simula: la función no existe y da otro error).
  const no = setup('vendedor');
  assert.equal((await no.call('crm_finance_month')).error, 'No se pudieron leer las finanzas.');
  const all = setup('admin', { rpc: { crm_group_brief: () => ({}) } });
  for (const n of Object.keys(all.tools)) await all.tools[n].run(n === 'crm_get_lead' ? { lead_id: L1 } : n.includes('brief') ? { proyecto_id: G1 } : {}).catch(() => {});
  assert.ok(!all.touched.some((t) => /bank|payout|transfer/.test(t)), all.touched.join(','));
});
