// ---------------------------------------------------------------------------
// Lee del CRM lo que necesita el Analista (SÓLO LECTURA, con la llave de servidor). Devuelve la forma de `data` que describe
// analyst.js. Si una tabla no se puede leer, esa parte queda vacía y se avisa en `warnings` (el reporte lo dice, no lo esconde).
// No lee mensajes de chat, transcripts ni archivos: sólo números, fechas y nombres.
// ---------------------------------------------------------------------------

const OPEN_STAGES = ['proposal', 'negotiation', 'prospecting', 'qualification'];
const monthStr = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const num = (v) => Number(v) || 0;

export async function gatherAnalystData(db, now = new Date()) {
  const warnings = [];
  const rows = async (label, query) => {
    const { data, error } = await query;
    if (error) { warnings.push(label); return []; }
    return Array.isArray(data) ? data : [];
  };
  const monthKey = monthStr(now);
  const monthStart = `${monthKey}-01`;

  const [settingsRows, pendingPay, paidPay, links, groups, deals, members, profiles, updates, requests, projLinks, previews, tx, projCosts, contacts, history,
    targets, tasks, creditReqs, credits, forgeProjects, costs, charges, errorRows, siteHealth] = await Promise.all([
    rows('crm_finance_settings', db.from('crm_finance_settings').select('usd_mxn, alert_pct')),
    rows('payments', db.from('payments').select('id, amount, status, due_date, description').in('status', ['pending', 'overdue']).limit(500)),
    rows('payments', db.from('payments').select('id, amount, created_at').eq('status', 'paid').limit(5000)),
    rows('crm_payment_links', db.from('crm_payment_links').select('payment_id, group_id').limit(5000)),
    rows('crm_groups', db.from('crm_groups').select('id, name, deal_id').eq('kind', 'project').limit(1000)),
    rows('deals', db.from('deals').select('id, title, value, stage, monthly_amount, deadline, closed_at, created_at, user_id').limit(3000)),
    rows('crm_group_members', db.from('crm_group_members').select('group_id, profile_id').limit(5000)),
    rows('profiles', db.from('profiles').select('id, full_name, email, role, last_seen, pending_role').limit(500)),
    rows('crm_project_updates', db.from('crm_project_updates').select('group_id, created_at').order('created_at', { ascending: false }).limit(5000)),
    rows('crm_change_requests', db.from('crm_change_requests').select('id, group_id, created_at').order('created_at', { ascending: false }).limit(500)),
    rows('crm_project_links', db.from('crm_project_links').select('group_id, forge_project_id')),
    rows('crm_client_previews', db.from('crm_client_previews').select('group_id, forge_project_id')),
    rows('forge_credit_transactions', db.from('forge_credit_transactions').select('project_id, type, amount_credits, cost_usd').in('type', ['deduction', 'spend', 'admin_usage']).limit(50000)),
    rows('crm_project_costs', db.from('crm_project_costs').select('group_id, amount')),
    rows('contacts', db.from('contacts').select('id, name, status, created_at, claimed_at, owner_id, in_pool, type').eq('type', 'lead').limit(3000)),
    rows('deal_stage_history', db.from('deal_stage_history').select('deal_id, created_at').order('created_at', { ascending: false }).limit(10000)),
    rows('revenue_targets', db.from('revenue_targets').select('user_id, target, year, month').eq('year', now.getFullYear()).eq('month', now.getMonth() + 1)),
    rows('crm_tasks', db.from('crm_tasks').select('id, title, due_date, assigned_to, status').in('status', ['pendiente', 'en_curso']).limit(1000)),
    rows('crm_credit_requests', db.from('crm_credit_requests').select('id, project_id, developer_id, created_at').eq('status', 'pending')),
    rows('crm_project_credits', db.from('crm_project_credits').select('project_id, developer_id, granted, balance')),
    rows('forge_projects', db.from('forge_projects').select('id, name').limit(1000)),
    rows('crm_costs', db.from('crm_costs').select('kind, amount, start_month, end_month')),
    rows('crm_charges', db.from('crm_charges').select('group_id, kind, period').limit(3000)),
    // B4: errores que aparecieron por primera vez hoy y siguen sin atender.
    rows('app_error_log', db.from('app_error_log').select('area, route, message, count').gte('first_at', new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString()).is('resolved_at', null).limit(200)),
    // WN9: sitios publicados cuya última revisión salió con falla (la escribe server/siteHealth.js).
    rows('forge_site_health', db.from('forge_site_health').select('project_id, checks, changed_at').eq('status', 'fail').limit(500)),
  ]);

  const name = new Map(profiles.map((p) => [p.id, p.full_name || p.email || null]));
  const roleOf = new Map(profiles.map((p) => [p.id, p.role]));
  const forgeName = new Map(forgeProjects.map((p) => [p.id, p.name]));
  const dealById = new Map(deals.map((d) => [d.id, d]));
  const settings = settingsRows[0] ? { usd_mxn: num(settingsRows[0].usd_mxn) || 18, alert_pct: num(settingsRows[0].alert_pct) || 30 } : { usd_mxn: 18, alert_pct: 30 };

  // Pagos cobrados: a qué proyecto pertenecen y cuáles no tienen.
  const linkOf = new Map(links.map((l) => [l.payment_id, l.group_id]));
  const collectedBy = new Map();
  const unlinkedPaid = [];
  for (const p of paidPay) {
    const g = linkOf.get(p.id);
    if (g) collectedBy.set(g, (collectedBy.get(g) ?? 0) + num(p.amount)); else unlinkedPaid.push({ id: p.id, amount: num(p.amount) });
  }
  const incomeMonth = paidPay.filter((p) => String(p.created_at) >= monthStart).reduce((s, p) => s + num(p.amount), 0);

  // Proyecto de Wyrd por proyecto (la liga del admin gana a la de «Publicar para el cliente»).
  const forgeOf = new Map(previews.map((v) => [v.group_id, v.forge_project_id]));
  projLinks.forEach((l) => forgeOf.set(l.group_id, l.forge_project_id));
  const usdBy = new Map();
  for (const t of tx) usdBy.set(t.project_id, (usdBy.get(t.project_id) ?? 0) + num(t.cost_usd));
  const extrasBy = new Map();
  for (const c of projCosts) extrasBy.set(c.group_id, (extrasBy.get(c.group_id) ?? 0) + num(c.amount));

  const hasDev = new Set(members.filter((m) => roleOf.get(m.profile_id) === 'dev').map((m) => m.group_id));
  const lastUpdate = new Map();
  for (const u of updates) if (!lastUpdate.has(u.group_id) || u.created_at > lastUpdate.get(u.group_id)) lastUpdate.set(u.group_id, u.created_at);

  const projects = groups.map((g) => {
    const d = dealById.get(g.deal_id);
    const fid = forgeOf.get(g.id) ?? null;
    return { group_id: g.id, name: g.name, seller: d ? name.get(d.user_id) ?? null : null, monthly_amount: num(d?.monthly_amount), closed_at: d?.closed_at ?? null, seller_id: d?.user_id ?? null, dev_ids: members.filter((m) => m.group_id === g.id && roleOf.get(m.profile_id) === 'dev').map((m) => m.profile_id),
      forge_project_id: fid, collected: collectedBy.get(g.id) ?? 0, credits_usd: fid ? usdBy.get(fid) ?? 0 : 0, extras: extrasBy.get(g.id) ?? 0,
      has_dev: hasDev.has(g.id), last_update_at: lastUpdate.get(g.id) ?? null,
      has_month_charge: charges.some((c) => c.group_id === g.id && c.kind === 'mensualidad' && String(c.period).slice(0, 7) === monthKey) };
  });

  const groupName = new Map(groups.map((g) => [g.id, g.name]));
  const changeRequests = requests.map((r) => ({ id: r.id, group_id: r.group_id, project_name: groupName.get(r.group_id) ?? 'Proyecto', created_at: r.created_at,
    answered: updates.some((u) => u.group_id === r.group_id && u.created_at > r.created_at) }));

  const lastMove = new Map();
  for (const h of history) if (!lastMove.has(h.deal_id) || h.created_at > lastMove.get(h.deal_id)) lastMove.set(h.deal_id, h.created_at);
  const openDeals = deals.filter((d) => OPEN_STAGES.includes(d.stage)).map((d) => ({ id: d.id, title: d.title, stage: d.stage, value: num(d.value), deadline: d.deadline ?? null,
    last_move_at: lastMove.get(d.id) ?? d.created_at, seller: name.get(d.user_id) ?? null, seller_id: d.user_id ?? null }));

  const wonThisMonth = new Map();
  for (const d of deals) if (d.stage === 'closed_won' && d.closed_at && monthStr(new Date(d.closed_at)) === monthKey) wonThisMonth.set(d.user_id, (wonThisMonth.get(d.user_id) ?? 0) + num(d.value));
  const sellers = targets.map((t) => ({ user_id: t.user_id, name: name.get(t.user_id) ?? null, target: num(t.target), closed: wonThisMonth.get(t.user_id) ?? 0 }));

  const m1 = monthStart;
  let fijos = 0, variables = 0;
  for (const c of costs) {
    const start = String(c.start_month).slice(0, 10);
    const end = c.end_month ? String(c.end_month).slice(0, 10) : null;
    if (c.kind === 'variable') { if (start === m1) variables += num(c.amount); } else if (start <= m1 && (end === null || end >= m1)) fijos += num(c.amount);
  }
  const mrr = deals.filter((d) => d.stage === 'closed_won').reduce((s, d) => s + num(d.monthly_amount), 0);

  const team = profiles.filter((p) => p.role && p.role !== 'cliente');
  const data = {
    now, settings,
    month: { key: monthKey, income: incomeMonth, fijos, variables, mrr },
    payments: pendingPay.map((p) => ({ id: p.id, amount: num(p.amount), status: p.status, due_date: p.due_date, description: p.description })),
    unlinkedPaid, projects, changeRequests,
    leads: contacts.map((l) => ({ id: l.id, name: l.name, status: l.status, created_at: l.created_at, claimed_at: l.claimed_at ?? null, owner_id: l.owner_id ?? null, owner_name: name.get(l.owner_id) ?? null, in_pool: !!l.in_pool })),
    openDeals, sellers,
    tasks: tasks.map((t) => ({ id: t.id, title: t.title, due_date: t.due_date, assignee: name.get(t.assigned_to) ?? null, assignee_id: t.assigned_to ?? null })),
    creditRequests: creditReqs.map((r) => ({ id: r.id, project_name: forgeName.get(r.project_id) ?? 'un proyecto', developer_name: name.get(r.developer_id) ?? null, created_at: r.created_at })),
    zeroCredits: credits.filter((c) => num(c.balance) === 0 && num(c.granted) > 0).map((c) => ({ project_id: c.project_id, project_name: forgeName.get(c.project_id) ?? 'un proyecto', developer_id: c.developer_id, developer_name: name.get(c.developer_id) ?? null })),
    people: team.map((p) => ({ id: p.id, name: p.full_name || p.email, email: p.email ?? null, role: p.role, last_seen: p.last_seen })),
    errors: errorRows,
    sitesDown: siteHealth.map((h) => ({ project_id: h.project_id, name: forgeName.get(h.project_id) ?? 'un sitio', since: h.changed_at, failed: (Array.isArray(h.checks) ? h.checks : []).filter((c) => !c.ok).map((c) => c.label) })),
    pendingRoles: profiles.filter((p) => !p.role && p.pending_role).map((p) => ({ id: p.id, name: p.full_name || p.email, pending_role: p.pending_role })),
  };
  return { data, warnings: [...new Set(warnings)] };
}
