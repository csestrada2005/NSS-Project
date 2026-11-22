import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildFindings, dismissFilter, computeStats, buildAnalystPrompt, runsLeft, projectMargin, sortFindings, LIMITS, MAX_RUNS_PER_DAY } from './analyst.js';

const NOW = new Date(2026, 10, 20, 12, 0, 0);                       // 20 de noviembre de 2026 (pasó la mitad del mes)
const ago = (days) => new Date(NOW.getTime() - days * 86_400_000).toISOString();
const dayStr = (back) => { const d = new Date(2026, 10, 20 - back); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const find = (data, prefix) => buildFindings({ now: NOW, ...data }).filter((f) => f.key.startsWith(prefix));
const project = (o = {}) => ({ group_id: 'g1', name: 'Sitio Luna', seller: 'Vera', monthly_amount: 2500, closed_at: ago(40), forge_project_id: 'f1', collected: 10000, credits_usd: 50, extras: 0, has_dev: true, last_update_at: ago(1), ...o });

test('sin datos o con datos limpios no inventa nada', () => {
  assert.deepEqual(buildFindings({ now: NOW }), []);
  assert.deepEqual(buildFindings({ now: NOW, projects: [project()], payments: [], leads: [], tasks: [], people: [{ id: 'p', name: 'Ana', last_seen: ago(1) }], month: { key: '2026-11', income: 5000, fijos: 1000, variables: 200, mrr: 2000 } }), []);
});

test('pagos: vencido y pendiente ya pasado de fecha salen en «urgente»; uno pendiente a futuro no', () => {
  const f = buildFindings({ now: NOW, payments: [
    { id: 'a', amount: 1000, status: 'overdue', due_date: dayStr(10), description: 'Mensualidad Luna' },
    { id: 'b', amount: 500, status: 'pending', due_date: dayStr(2), description: 'Anticipo' },
    { id: 'c', amount: 700, status: 'pending', due_date: dayStr(-5), description: 'Futuro' }] });
  assert.deepEqual(f.map((x) => [x.key, x.section, x.severity]), [['payment_late:a', 'urgente', 3], ['payment_late:b', 'urgente', 2]]);
  assert.match(f[0].title, /Mensualidad Luna \(\$1,000\)/);
  assert.match(f[1].detail, /aún figura como pendiente/);
});

test('pagos cobrados sin proyecto: un solo hallazgo que cambia de clave cuando cambia la cantidad', () => {
  const one = find({ unlinkedPaid: [{ id: 'x', amount: 300 }] }, 'payments_unlinked');
  const two = find({ unlinkedPaid: [{ id: 'x', amount: 300 }, { id: 'y', amount: 200 }] }, 'payments_unlinked');
  assert.deepEqual([one[0].key, two[0].key], ['payments_unlinked:1', 'payments_unlinked:2']);
  assert.match(two[0].title, /2 pago\(s\).*\$500/);
});

test('mes en pérdida y mensualidades que no cubren los fijos', () => {
  const f = buildFindings({ now: NOW, month: { key: '2026-11', income: 1000, fijos: 3000, variables: 500, mrr: 1500 } });
  assert.deepEqual(f.map((x) => x.key).sort(), ['month_loss:2026-11', 'mrr_below_fixed:2026-11']);
  assert.match(f.find((x) => x.key.startsWith('month_loss')).title, /-\$2,500/);
  assert.deepEqual(buildFindings({ now: NOW, month: { key: '2026-11', income: 9000, fijos: 3000, variables: 500, mrr: 3000 } }), []);
});

test('proyecto: margen negativo gana sobre el aviso de porcentaje; el porcentaje sólo cuando el margen es positivo', () => {
  const neg = buildFindings({ now: NOW, projects: [project({ collected: 1000, credits_usd: 100 })] });
  assert.deepEqual(neg.map((x) => x.key), ['project_loss:g1']);
  const ratio = buildFindings({ now: NOW, settings: { usd_mxn: 18, alert_pct: 30 }, projects: [project({ collected: 10000, credits_usd: 170 })] });   // 3,060 = 30.6%, margen positivo
  assert.deepEqual(ratio.map((x) => x.key), ['project_cost_ratio:g1']);
  const exactly = buildFindings({ now: NOW, settings: { usd_mxn: 18, alert_pct: 30 }, projects: [project({ collected: 10000, credits_usd: 0, extras: 3000, monthly_amount: 0 })] });
  assert.deepEqual(exactly, []);                                                                                         // justo 30%: no avisa
  const noCollected = buildFindings({ now: NOW, projects: [project({ collected: 0, monthly_amount: 0, credits_usd: 1 })] });
  assert.deepEqual(noCollected.map((x) => x.key), ['project_loss:g1']);                                                  // costos sin cobro = margen negativo
});

test('projectMargin usa la misma cuenta que Finanzas (créditos x tipo de cambio + extras + 10% x 3 meses)', () => {
  const m = projectMargin({ collected: 10000, credits_usd: 100, extras: 500, monthly_amount: 2500 }, 18);
  assert.deepEqual([m.spent, m.commission, m.margin], [2300, 750, 6950]);
});

test('proyecto: sin proyecto de Wyrd ligado, sin desarrollador (tras 2 días) y sin update (7 días)', () => {
  assert.deepEqual(find({ projects: [project({ forge_project_id: null })] }, 'project_no_forge').map((x) => x.section), ['datos']);
  assert.equal(find({ projects: [project({ has_dev: false, closed_at: ago(1) })] }, 'project_no_dev').length, 0);          // recién ganado
  assert.equal(find({ projects: [project({ has_dev: false, closed_at: ago(3) })] }, 'project_no_dev')[0].section, 'urgente');
  assert.equal(find({ projects: [project({ last_update_at: ago(8) })] }, 'project_no_update')[0].section, 'escapando');
  assert.equal(find({ projects: [project({ last_update_at: ago(6) })] }, 'project_no_update').length, 0);
  assert.match(find({ projects: [project({ last_update_at: null, closed_at: ago(20) })] }, 'project_no_update')[0].detail, /Nunca se ha escrito/);
  assert.equal(find({ projects: [project({ has_dev: false, last_update_at: ago(30) })] }, 'project_no_update').length, 0);  // sin dev: ya sale «sin desarrollador»
});

test('cliente: un pedido de cambio sin respuesta tras 3 días; con respuesta o reciente no', () => {
  const f = find({ changeRequests: [
    { id: 'r1', project_name: 'Luna', created_at: ago(4), answered: false },
    { id: 'r2', project_name: 'Luna', created_at: ago(4), answered: true },
    { id: 'r3', project_name: 'Luna', created_at: ago(2), answered: false }] }, 'client_request');
  assert.deepEqual(f.map((x) => x.key), ['client_request:r1']);
});

test('ventas: lead «Nuevo» con dueño sin tocar >3 días; del Pool, ya trabajado o reciente no', () => {
  const f = find({ leads: [
    { id: 'l1', name: 'Taller Ruiz', status: 'new', created_at: ago(5), owner_name: 'Vera', in_pool: false },
    { id: 'l2', name: 'Pool', status: 'new', created_at: ago(9), owner_name: null, in_pool: true },
    { id: 'l3', name: 'Ya hablado', status: 'contacted', created_at: ago(9), owner_name: 'Vera', in_pool: false },
    { id: 'l4', name: 'Reciente', status: 'new', created_at: ago(2), owner_name: 'Vera', in_pool: false }] }, 'lead_stale');
  assert.deepEqual(f.map((x) => x.key), ['lead_stale:l1']);
});

test('ventas: deal con fecha límite vencida o próxima, y deal sin moverse 14 días', () => {
  const f = buildFindings({ now: NOW, openDeals: [
    { id: 'd1', title: 'Sitio A', stage: 'proposal', value: 20000, deadline: dayStr(3), last_move_at: ago(1), seller: 'Vera' },
    { id: 'd2', title: 'Sitio B', stage: 'negotiation', value: 8000, deadline: dayStr(-5), last_move_at: ago(20), seller: 'Raúl' },
    { id: 'd3', title: 'Sitio C', stage: 'proposal', value: 1, deadline: dayStr(-30), last_move_at: ago(2), seller: 'Raúl' }] });
  const keys = f.map((x) => `${x.key}:${x.severity}`).sort();
  assert.deepEqual(keys, ['deal_deadline:d1:3', 'deal_deadline:d2:2', 'deal_stale:d2:2']);
  assert.match(f.find((x) => x.key === 'deal_deadline:d1').title, /vencida hace 3 día/);
});

test('metas: sólo después del día 15 y por debajo de la mitad', () => {
  const sellers = [{ user_id: 'u1', name: 'Vera', target: 100000, closed: 20000 }, { user_id: 'u2', name: 'Raúl', target: 100000, closed: 60000 }, { user_id: 'u3', name: 'Sin meta', target: 0, closed: 0 }];
  assert.deepEqual(find({ sellers, month: { key: '2026-11' } }, 'seller_pace').map((x) => x.key), ['seller_pace:u1:2026-11']);
  const early = buildFindings({ now: new Date(2026, 10, 10), sellers });
  assert.deepEqual(early, []);
});

test('créditos: petición con más de un día y desarrollador en cero', () => {
  const f = buildFindings({ now: NOW,
    creditRequests: [{ id: 'q1', project_name: 'Luna', developer_name: 'Dani', created_at: ago(2) }, { id: 'q2', project_name: 'Sol', developer_name: 'Dora', created_at: ago(0) }],
    zeroCredits: [{ project_id: 'p1', project_name: 'Luna', developer_id: 'd1', developer_name: 'Dani' }] });
  assert.deepEqual(f.map((x) => x.key).sort(), ['credit_request:q1', 'credits_zero:p1:d1']);
});

test('equipo: pendientes vencidos, personas sin entrar y roles por aprobar', () => {
  const f = buildFindings({ now: NOW,
    tasks: [{ id: 't1', title: 'Subir logo', due_date: dayStr(2), assignee: 'Dani' }, { id: 't2', title: 'Futuro', due_date: dayStr(-3), assignee: 'Dani' }, { id: 't3', title: 'Sin fecha', due_date: null }],
    people: [{ id: 'p1', name: 'Ana', last_seen: ago(1) }, { id: 'p2', name: 'Beto', last_seen: ago(9) }, { id: 'p3', name: 'Nuevo', last_seen: null }],
    pendingRoles: [{ id: 'p9', name: 'Cris', pending_role: 'dev' }] });
  assert.deepEqual(f.map((x) => x.key).sort(), ['pending_role:p9', 'person_inactive:p2', 'person_inactive:p3', 'task_overdue:t1']);
});

test('con muchos hallazgos de una misma regla se muestran los primeros 8 y uno que resume el resto', () => {
  const tasks = Array.from({ length: 12 }, (_, i) => ({ id: `t${i}`, title: `T${i}`, due_date: dayStr(1 + i), assignee: 'X' }));
  const f = find({ tasks }, 'task_overdue');
  assert.equal(f.length, LIMITS.CAP + 1);
  assert.equal(f.at(-1).key, 'task_overdue:resto:12');
  assert.match(f.at(-1).title, /Y 4 pendientes vencidos más/);
  assert.equal(f[0].key, 'task_overdue:t11');                              // el más viejo primero
});

test('orden: por sección del reporte y, dentro, lo más grave primero; atendidos se quitan', () => {
  const sorted = sortFindings([
    { key: 'a', section: 'escapando', severity: 3 }, { key: 'b', section: 'urgente', severity: 1 }, { key: 'c', section: 'urgente', severity: 3 }, { key: 'd', section: 'costos', severity: 2 }]);
  assert.deepEqual(sorted.map((x) => x.key), ['c', 'b', 'd', 'a']);
  assert.deepEqual(dismissFilter(sorted, ['b', 'zzz']).map((x) => x.key), ['c', 'd', 'a']);
  assert.deepEqual(dismissFilter(sorted, []).length, 4);
});

test('el mensaje a la IA lleva sólo números y hallazgos (máximo 40, los más graves), sin chats ni textos privados', () => {
  const findings = Array.from({ length: 55 }, (_, i) => ({ key: `k${i}`, section: 'urgente', severity: (i % 3) + 1, title: `T${i}`, detail: `D${i}`, ref: { id: `secreto${i}` } }));
  const stats = computeStats({ now: NOW, month: { key: '2026-11', income: 100, fijos: 10, variables: 5, mrr: 50 }, projects: [project()], openDeals: [], leads: [] }, findings);
  const p = buildAnalystPrompt(findings, stats);
  assert.match(p.system, /Nunca inventes/);
  assert.match(p.system, /solo recomienda|solo recomienda qué hacer/);
  assert.match(p.user, /55 en total, se muestran 40/);
  assert.equal(JSON.parse(p.user.split('HALLAZGOS')[1].split('):\n')[1]).length, 40);
  assert.ok(!p.user.includes('secreto'), 'las referencias internas no viajan a la IA');
  assert.deepEqual([stats.mes, stats.cobrado_mes, stats.proyectos_ganados, stats.hallazgos], ['2026-11', 100, 1, 55]);
});

test('límite de corridas: 5 en las últimas 24 horas; la más vieja libera su lugar a las 24 h', () => {
  assert.equal(MAX_RUNS_PER_DAY, 5);
  assert.deepEqual(runsLeft([], NOW), { used: 0, left: 5, nextAt: null });
  const four = [1, 2, 3, 4].map((h) => new Date(NOW.getTime() - h * 3_600_000).toISOString());
  assert.deepEqual(runsLeft(four, NOW), { used: 4, left: 1, nextAt: null });
  const five = [...four, new Date(NOW.getTime() - 10 * 3_600_000).toISOString()];
  const r = runsLeft(five, NOW);
  assert.deepEqual([r.used, r.left], [5, 0]);
  assert.equal(r.nextAt, new Date(NOW.getTime() - 10 * 3_600_000 + 86_400_000).toISOString());
  const old = [new Date(NOW.getTime() - 25 * 3_600_000).toISOString(), ...four];
  assert.equal(runsLeft(old, NOW).used, 4);                                  // la de hace 25 h ya no cuenta
});

test('cobro con Stripe: avisa si a un proyecto con mensualidad le falta el cobro del mes (sólo con la señal explícita y pasados 25 días)', () => {
  const month = { key: '2026-11', income: 9000, fijos: 1000, variables: 0, mrr: 9000 };
  const keys = (p) => buildFindings({ now: NOW, month, projects: [project(p)] }).map((x) => x.key);
  assert.deepEqual(keys({ has_month_charge: false }), ['monthly_missing:g1:2026-11']);
  assert.deepEqual(keys({ has_month_charge: true }), []);
  assert.deepEqual(keys({}), []);                                              // sin la señal (datos viejos) no avisa
  assert.deepEqual(keys({ has_month_charge: false, closed_at: ago(10) }), []);   // recién ganado: aún no le toca
  assert.deepEqual(keys({ has_month_charge: false, monthly_amount: 0 }), []);    // sin mensualidad no hay nada que cobrar
  const f = buildFindings({ now: NOW, month, projects: [project({ has_month_charge: false })] })[0];
  assert.deepEqual([f.section, f.severity], ['escapando', 2]);
  assert.match(f.title, /falta generar la mensualidad de noviembre 2026/);
  assert.match(f.detail, /\$2,500/);
});

test('B4: errores nuevos de hoy salen como un hallazgo urgente; sin errores, ninguno', () => {
  const base = { now: new Date('2026-11-22T12:00:00') };
  assert.equal(buildFindings({ ...base, errors: [] }).some((f) => f.key.startsWith('errors_new')), false);
  const f = buildFindings({ ...base, errors: [{ area: 'sitio', route: '/api/x', message: 'boom', count: 3 }, { area: 'crm', route: '', message: 'otro', count: 1 }] }).find((x) => x.key.startsWith('errors_new'));
  assert.equal(f.section, 'urgente');
  assert.match(f.title, /2 error\(es\) nuevo\(s\) hoy \(4 vez/);
  assert.match(f.detail, /sitio \/api\/x: boom/);
});
