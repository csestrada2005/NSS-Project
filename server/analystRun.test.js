import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakeDb.js';
import { gatherAnalystData } from './analystData.js';
import { runAnalyst, anthropicAnalystAI } from './analystRun.js';
import { warningFindings } from './analyst.js';

const NOW = new Date(2026, 10, 20, 12, 0, 0);
const ago = (days) => new Date(NOW.getTime() - days * 86_400_000).toISOString();
const ADMIN = 'admin-1';

// Un CRM chico y realista: un proyecto ganado con desarrollador, créditos gastados, un pago cobrado sin asignar y varios problemas.
const crm = (extra = {}) => ({
  crm_finance_settings: [{ usd_mxn: 18, alert_pct: 30 }],
  profiles: [
    { id: 'v1', full_name: 'Vera', email: 'v@x', role: 'vendedor', last_seen: ago(1), pending_role: null },
    { id: 'd1', full_name: 'Dani', email: 'd@x', role: 'dev', last_seen: ago(12), pending_role: null },
    { id: 'c1', full_name: 'Cli', email: 'c@x', role: 'cliente', last_seen: null, pending_role: null },
    { id: 'n1', full_name: 'Nuevo', email: 'n@x', role: null, last_seen: null, pending_role: 'dev' },
  ],
  deals: [
    { id: 'dw', title: 'Sitio Luna', value: 25000, stage: 'closed_won', monthly_amount: 2500, deadline: null, closed_at: ago(40), created_at: ago(60), user_id: 'v1' },
    { id: 'do', title: 'Sitio Sol', value: 8000, stage: 'proposal', monthly_amount: null, deadline: null, closed_at: null, created_at: ago(30), user_id: 'v1' },
  ],
  crm_groups: [{ id: 'g1', name: 'Sitio Luna', deal_id: 'dw', kind: 'project' }, { id: 'gt', name: 'General', deal_id: null, kind: 'team' }],
  crm_group_members: [{ group_id: 'g1', profile_id: 'v1' }, { group_id: 'g1', profile_id: 'd1' }],
  payments: [
    { id: 'p1', amount: 10000, status: 'paid', created_at: ago(2), due_date: null, description: 'Anticipo' },
    { id: 'p2', amount: 700, status: 'paid', created_at: ago(1), due_date: null, description: 'Suelto' },
    { id: 'p3', amount: 2500, status: 'overdue', created_at: ago(20), due_date: '2026-11-01', description: 'Mensualidad Luna' },
  ],
  crm_payment_links: [{ payment_id: 'p1', group_id: 'g1' }],
  crm_project_links: [{ group_id: 'g1', forge_project_id: 'f1' }],
  forge_projects: [{ id: 'f1', name: 'luna-web' }],
  forge_credit_transactions: [{ project_id: 'f1', type: 'deduction', amount_credits: -900, cost_usd: 200 }, { project_id: 'f1', type: 'purchase', amount_credits: 5000, cost_usd: null }],
  crm_project_updates: [{ group_id: 'g1', created_at: ago(10) }],
  crm_change_requests: [{ id: 'r1', group_id: 'g1', created_at: ago(5) }],
  crm_costs: [{ kind: 'fijo', amount: 4000, start_month: '2026-10-01', end_month: null }, { kind: 'variable', amount: 500, start_month: '2026-11-01', end_month: null }, { kind: 'variable', amount: 999, start_month: '2026-10-01', end_month: null }],
  crm_credit_requests: [{ id: 'q1', project_id: 'f1', developer_id: 'd1', created_at: ago(3), status: 'pending' }],
  crm_project_credits: [{ project_id: 'f1', developer_id: 'd1', granted: 3000, balance: 0 }],
  contacts: [{ id: 'l1', name: 'Taller Ruiz', status: 'new', created_at: ago(6), owner_id: 'v1', in_pool: false, type: 'lead' }],
  crm_tasks: [{ id: 't1', title: 'Subir logo', due_date: '2026-11-10', assigned_to: 'd1', status: 'pendiente' }, { id: 't2', title: 'Hecha', due_date: '2026-11-01', assigned_to: 'd1', status: 'hecha' }],
  revenue_targets: [{ user_id: 'v1', target: 100000, year: 2026, month: 11 }],
  deal_stage_history: [{ deal_id: 'do', created_at: ago(20) }],
  crm_project_costs: [{ group_id: 'g1', amount: 400 }],
  crm_analyst_dismissed: [],
  crm_analyst_reports: [],
  ...extra,
});
const ai = (text = 'RESUMEN\nTodo bien.', usage = { tokensInput: 4000, tokensOutput: 800 }) => async () => ({ text, ...usage });

test('gather: junta cobrado, créditos en pesos, desarrollador y último update por proyecto, y detecta lo que falta', async () => {
  const { data, warnings } = await gatherAnalystData(fakeDb(crm()), NOW);
  assert.deepEqual(warnings, []);
  const p = data.projects[0];
  assert.deepEqual([p.name, p.seller, p.collected, p.credits_usd, p.extras, p.has_dev, p.forge_project_id, p.monthly_amount], ['Sitio Luna', 'Vera', 10000, 200, 400, true, 'f1', 2500]);
  assert.deepEqual(data.unlinkedPaid, [{ id: 'p2', amount: 700 }]);
  assert.equal(data.projects.length, 1);                                          // «General» no es un proyecto
  assert.deepEqual([data.month.key, data.month.income, data.month.fijos, data.month.variables, data.month.mrr], ['2026-11', 10700, 4000, 500, 2500]);
  assert.equal(data.changeRequests[0].answered, false);                           // el último update es ANTERIOR al pedido
  assert.deepEqual(data.zeroCredits.map((z) => [z.project_name, z.developer_name]), [['luna-web', 'Dani']]);
  assert.deepEqual(data.creditRequests.map((r) => [r.project_name, r.developer_name]), [['luna-web', 'Dani']]);
  assert.deepEqual(data.pendingRoles.map((r) => r.name), ['Nuevo']);
  assert.ok(!data.people.some((x) => x.role === 'cliente'), 'los clientes no son del equipo');
  assert.deepEqual(data.sellers, [{ user_id: 'v1', name: 'Vera', target: 100000, closed: 0 }]);
  assert.equal(data.openDeals[0].last_move_at, ago(20));                         // sale del historial, no de la creación
});

test('gather: un update posterior al pedido lo marca respondido; la liga del admin gana a la del preview; el uso del admin cuenta como costo', async () => {
  const world = crm({ crm_project_updates: [{ group_id: 'g1', created_at: ago(1) }], crm_client_previews: [{ group_id: 'g1', forge_project_id: 'f2' }],
    forge_credit_transactions: [{ project_id: 'f1', type: 'admin_usage', amount_credits: 0, cost_usd: 7 }, { project_id: 'f2', type: 'deduction', amount_credits: -1, cost_usd: 99 }] });
  const { data } = await gatherAnalystData(fakeDb(world), NOW);
  assert.equal(data.changeRequests[0].answered, true);
  assert.deepEqual([data.projects[0].forge_project_id, data.projects[0].credits_usd], ['f1', 7]);
});

test('gather: una tabla que falla no tumba el reporte: queda vacía y se avisa', async () => {
  const { data, warnings } = await gatherAnalystData(fakeDb(crm(), { failTables: ['payments', 'crm_tasks'] }), NOW);
  assert.deepEqual(warnings.sort(), ['crm_tasks', 'payments']);
  assert.deepEqual([data.payments, data.tasks, data.unlinkedPaid], [[], [], []]);
  assert.equal(data.projects.length, 1);
  assert.deepEqual(warningFindings(warnings).map((f) => [f.key, f.section]), [['read_error:crm_tasks', 'datos'], ['read_error:payments', 'datos']]);
});

test('corrida: lee, aplica reglas, pide la lectura a la IA, guarda el reporte y cuenta el costo', async () => {
  const db = fakeDb(crm());
  let prompt;
  const r = await runAnalyst({ db, userId: ADMIN, now: NOW, ai: async (p) => { prompt = p; return { text: '  RESUMEN\nAtiende el pago vencido.  ', tokensInput: 4000, tokensOutput: 800 }; } });
  assert.equal(r.status, 200);
  const rep = r.body.report;
  assert.deepEqual([rep.created_by, rep.ai_status, rep.summary, rep.tokens_input, rep.tokens_output], [ADMIN, 'ok', 'RESUMEN\nAtiende el pago vencido.', 4000, 800]);
  assert.ok(Math.abs(rep.cost_usd - (4000 / 1e6 * 3 + 800 / 1e6 * 15)) < 1e-9);
  const keys = rep.findings.map((f) => f.key);
  for (const k of ['payment_late:p3', 'client_request:r1', 'credit_request:q1', 'payments_unlinked:1', 'task_overdue:t1', 'lead_stale:l1', 'person_inactive:d1', 'pending_role:n1']) assert.ok(keys.includes(k), k);
  assert.ok(prompt.user.includes('Mensualidad Luna') && !prompt.user.includes('p3'), 'la IA ve el título, no los ids internos');
  assert.equal(r.body.runsLeft, 4);
  assert.equal(db._store.crm_analyst_reports.length, 1);
  assert.deepEqual(r.body.stats.urgentes > 0, true);
});

test('corrida: lo marcado como «atendido» no se repite', async () => {
  const db = fakeDb(crm({ crm_analyst_dismissed: [{ key: 'payment_late:p3' }, { key: 'lead_stale:l1' }] }));
  const r = await runAnalyst({ db, userId: ADMIN, now: NOW, ai: ai() });
  const keys = r.body.report.findings.map((f) => f.key);
  assert.ok(!keys.includes('payment_late:p3') && !keys.includes('lead_stale:l1'));
  assert.ok(keys.includes('client_request:r1'));
});

test('corrida: si la IA falla (error o texto vacío) el reporte sale igual con las reglas y lo dice', async () => {
  for (const failing of [async () => { throw new Error('timeout'); }, async () => ({ text: '   ', tokensInput: 10, tokensOutput: 0 })]) {
    const db = fakeDb(crm());
    const r = await runAnalyst({ db, userId: ADMIN, now: NOW, ai: failing });
    assert.equal(r.status, 200);
    assert.deepEqual([r.body.report.ai_status, r.body.report.summary], ['failed', null]);
    assert.ok(r.body.report.findings.length > 5);
  }
});

test('corrida: con todo en orden NO llama a la IA (no inventa problemas ni gasta) y lo dice', async () => {
  const clean = fakeDb({ profiles: [{ id: 'a', full_name: 'Ana', role: 'admin', last_seen: ago(0) }] });
  let called = 0;
  const r = await runAnalyst({ db: clean, userId: ADMIN, now: NOW, ai: async () => { called++; return { text: 'x' }; } });
  assert.equal(called, 0);
  assert.deepEqual([r.status, r.body.report.ai_status, r.body.report.findings, r.body.report.cost_usd], [200, 'ok', [], 0]);
  assert.match(r.body.report.summary, /Todo en orden/);
});

test('corrida: máximo 5 en 24 horas (la sexta se rechaza sin leer ni gastar nada); a las 24 h se libera', async () => {
  const hoursAgo = (h) => new Date(NOW.getTime() - h * 3_600_000).toISOString();
  const db = fakeDb(crm({ crm_analyst_reports: [1, 2, 3, 4, 10].map((h) => ({ created_at: hoursAgo(h) })) }));
  let called = 0;
  const r = await runAnalyst({ db, userId: ADMIN, now: NOW, ai: async () => { called++; return { text: 'x' }; } });
  assert.deepEqual([r.status, r.body.error, r.body.limit], [429, 'LIMIT', 5]);
  assert.equal(r.body.nextAt, new Date(NOW.getTime() - 10 * 3_600_000 + 86_400_000).toISOString());
  assert.equal(called, 0);
  assert.equal(db._store.crm_analyst_reports.length, 5);
  const freed = fakeDb(crm({ crm_analyst_reports: [1, 2, 3, 4, 25].map((h) => ({ created_at: hoursAgo(h) })) }));
  assert.equal((await runAnalyst({ db: freed, userId: ADMIN, now: NOW, ai: ai() })).status, 200);
});

test('corrida: si no se puede revisar el límite o guardar, responde error claro y no deja nada a medias', async () => {
  assert.equal((await runAnalyst({ db: fakeDb(crm(), { failTables: ['crm_analyst_reports'] }), userId: ADMIN, now: NOW, ai: ai() })).status, 500);
});

test('nunca modifica datos del CRM: lo único que escribe es el reporte', async () => {
  const world = crm();
  const before = JSON.stringify(Object.fromEntries(Object.entries(world).filter(([k]) => k !== 'crm_analyst_reports')));
  const db = fakeDb(world);
  await runAnalyst({ db, userId: ADMIN, now: NOW, ai: ai() });
  const after = JSON.stringify(Object.fromEntries(Object.entries(db._store).filter(([k]) => k !== 'crm_analyst_reports')));
  assert.equal(after, before);
});

test('la llamada real a la IA: manda modelo, sistema y mensaje; devuelve texto y tokens; lanza si Anthropic falla', async () => {
  let sent;
  const okFetch = async (url, init) => { sent = { url, init }; return { ok: true, json: async () => ({ content: [{ type: 'text', text: 'Hola' }], usage: { input_tokens: 10, output_tokens: 5 } }) }; };
  const out = await anthropicAnalystAI('KEY', { fetchImpl: okFetch })({ system: 'S', user: 'U' });
  assert.deepEqual(out, { text: 'Hola', tokensInput: 10, tokensOutput: 5 });
  const body = JSON.parse(sent.init.body);
  assert.deepEqual([sent.url, sent.init.headers['x-api-key'], body.model, body.system, body.messages], ['https://api.anthropic.com/v1/messages', 'KEY', 'claude-sonnet-4-6', 'S', [{ role: 'user', content: 'U' }]]);
  await assert.rejects(anthropicAnalystAI('KEY', { fetchImpl: async () => ({ ok: false, status: 529 }) })({ system: 'S', user: 'U' }), /529/);
});

test('gather: marca si el proyecto ya tiene el cobro de la mensualidad de ESTE mes (no la de otro mes ni un pago único)', async () => {
  const has = async (charges) => (await gatherAnalystData(fakeDb(crm({ crm_charges: charges })), NOW)).data.projects[0].has_month_charge;
  assert.equal(await has([]), false);
  assert.equal(await has([{ group_id: 'g1', kind: 'mensualidad', period: '2026-10-01' }]), false);
  assert.equal(await has([{ group_id: 'g1', kind: 'unico', period: null }]), false);
  assert.equal(await has([{ group_id: 'otro', kind: 'mensualidad', period: '2026-11-01' }]), false);
  assert.equal(await has([{ group_id: 'g1', kind: 'mensualidad', period: '2026-11-01' }]), true);
});

test('corrida: a un proyecto con mensualidad y sin cobro del mes el reporte le avisa; con el cobro creado deja de avisar', async () => {
  const missing = await runAnalyst({ db: fakeDb(crm()), userId: ADMIN, now: NOW, ai: ai() });
  assert.ok(missing.body.report.findings.some((f) => f.key === 'monthly_missing:g1:2026-11'));
  const done = await runAnalyst({ db: fakeDb(crm({ crm_charges: [{ group_id: 'g1', kind: 'mensualidad', period: '2026-11-01' }] })), userId: ADMIN, now: NOW, ai: ai() });
  assert.ok(!done.body.report.findings.some((f) => f.key.startsWith('monthly_missing')));
});
