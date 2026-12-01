// ---------------------------------------------------------------------------
// Agente analista (CRM, sólo admin). Reglas PURAS: reciben un `data` ya leído por el servidor y devuelven hallazgos con clave
// estable. La IA no inventa hallazgos: sólo prioriza y explica los que salen de aquí. Esto es lo que garantiza que no se escape
// nada. Nunca modifica datos.
//
// Forma de `data` (todo opcional; lo que falte cuenta como vacío):
//   now            Date
//   settings       { usd_mxn, alert_pct }
//   month          { key: 'AAAA-MM', income, fijos, variables, mrr }
//   payments       [{ id, amount, status, due_date, description }]          pendientes y vencidos
//   unlinkedPaid   [{ id, amount }]                                          cobrados sin proyecto asignado
//   projects       [{ group_id, name, seller, monthly_amount, closed_at, forge_project_id, collected, credits_usd, extras,
//                     has_dev, last_update_at, has_month_charge }]           proyectos ganados (has_month_charge: ya hay cobro de la mensualidad del mes)
//   changeRequests [{ id, group_id, project_name, created_at, answered }]    pedidos de cambio del cliente
//   leads          [{ id, name, status, created_at, claimed_at, owner_name, in_pool }]   (claimed_at: cuándo lo tomó su dueño; sin él cuenta created_at)
//   openDeals      [{ id, title, stage, value, deadline, last_move_at, seller }]
//   sellers        [{ user_id, name, target, closed }]                       mes actual
//   tasks          [{ id, title, due_date, assignee }]                       abiertas
//   creditRequests [{ id, project_name, developer_name, created_at }]        pendientes
//   zeroCredits    [{ project_id, project_name, developer_id, developer_name }]
//   people         [{ id, name, role, last_seen }]                           equipo (sin clientes)
//   pendingRoles   [{ id, name, pending_role }]
//   errors         [{ area, route, message, count }]                         errores nuevos de hoy sin atender (app_error_log)
//   sitesDown      [{ project_id, name, since, failed }]                     sitios publicados con falla en su última revisión (WN9)
// ---------------------------------------------------------------------------

export const MAX_RUNS_PER_DAY = 5;
export const LIMITS = {
  STALE_LEAD_DAYS: 3, STALE_DEAL_DAYS: 14, DEADLINE_WINDOW_DAYS: 7, CLIENT_REQUEST_DAYS: 3, NO_UPDATE_DAYS: 7,
  CREDIT_REQUEST_DAYS: 1, INACTIVE_PERSON_DAYS: 7, NO_DEV_DAYS: 2, TARGET_CHECK_DAY: 15, TARGET_PACE: 0.5, CAP: 8, MONTHLY_AFTER_DAYS: 25,
};
// Misma regla que src/utils/finance.ts (projectFigures): comisión del vendedor = 10% de la mensualidad x 3 meses.
const COMMISSION_RATE = 0.1;
const COMMISSION_MONTHS = 3;
const SECTION_ORDER = ['urgente', 'costos', 'mejorar', 'datos', 'escapando'];
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DAY = 86_400_000;

const mx = (n) => { const v = Math.round(Number(n) || 0); return `${v < 0 ? '-' : ''}$${Math.abs(v).toLocaleString('en-US')}`; };
const daysSince = (iso, now) => (iso ? Math.floor((now.getTime() - new Date(iso).getTime()) / DAY) : null);
const dayStart = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const localDay = (s) => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d).getTime(); };
const arr = (v) => (Array.isArray(v) ? v : []);

/** Margen de un proyecto: lo cobrado menos créditos de Forge (en pesos), gastos extra y la comisión estimada. */
export function projectMargin(p, usdMxn) {
  const spent = (Number(p.credits_usd) || 0) * usdMxn + (Number(p.extras) || 0);
  const commission = (Number(p.monthly_amount) || 0) * COMMISSION_RATE * COMMISSION_MONTHS;   // mismo orden que Finanzas
  return { spent, commission, margin: (Number(p.collected) || 0) - spent - commission, spentPct: p.collected > 0 ? (spent / p.collected) * 100 : null };
}

/** Pasa de muchos hallazgos de una misma regla a los primeros N y uno que resume el resto. */
function cap(list, rule, section, severity, noun, max = LIMITS.CAP) {
  if (list.length <= max) return list;
  const rest = list.length - max;
  return [...list.slice(0, max), { key: `${rule}:resto:${list.length}`, section, severity, title: `Y ${rest} ${noun} más`, detail: `Hay ${list.length} en total; se muestran los ${max} más urgentes.`, ref: { type: rule } }];
}

export function buildFindings(data, limits = {}) {
  const L = { ...LIMITS, ...limits };   // las alertas diarias usan ventanas más cortas (server/dailyAlerts.js)
  const now = data.now instanceof Date ? data.now : new Date();
  const today0 = dayStart(now);
  const usdMxn = data.settings?.usd_mxn ?? 18;
  const alertPct = data.settings?.alert_pct ?? 30;
  const out = [];
  const add = (key, section, severity, title, detail, ref = {}) => out.push({ key, section, severity, title, detail, ref });

  // ── Dinero ──
  for (const p of arr(data.payments)) {
    const late = p.status === 'overdue' || (p.due_date && localDay(p.due_date) < today0);
    if (!late) continue;
    const days = p.due_date ? Math.round((today0 - localDay(p.due_date)) / DAY) : null;
    add(`payment_late:${p.id}`, 'urgente', p.status === 'overdue' ? 3 : 2, `Pago vencido: ${p.description || 'sin descripción'} (${mx(p.amount)})`,
      days !== null && days > 0 ? `Venció hace ${days} día(s)${p.status === 'overdue' ? '' : ' y aún figura como pendiente'}.` : 'Está marcado como vencido.', { type: 'payment', id: p.id });
  }
  const unlinked = arr(data.unlinkedPaid);
  if (unlinked.length > 0) {
    const total = unlinked.reduce((s, p) => s + (Number(p.amount) || 0), 0);
    add(`payments_unlinked:${unlinked.length}`, 'datos', 1, `${unlinked.length} pago(s) cobrado(s) sin proyecto (${mx(total)})`,
      'No cuentan en la rentabilidad de ningún proyecto hasta asignarlos en Finanzas > Proyectos.', { type: 'payments' });
  }
  if (data.month) {
    const m = data.month;
    const gain = (Number(m.income) || 0) - (Number(m.fijos) || 0) - (Number(m.variables) || 0);
    if (gain < 0) add(`month_loss:${m.key}`, 'costos', 2, `El mes ${m.key} va en pérdida (${mx(gain)})`, `Cobrado ${mx(m.income)} contra costos fijos ${mx(m.fijos)} y variables ${mx(m.variables)}.`, { type: 'month', id: m.key });
    if ((Number(m.fijos) || 0) > 0 && (Number(m.mrr) || 0) < m.fijos) {
      add(`mrr_below_fixed:${m.key}`, 'costos', 2, 'Las mensualidades no cubren los costos fijos', `Mensualidades ${mx(m.mrr)} contra costos fijos ${mx(m.fijos)} (${Math.round((m.mrr / m.fijos) * 100)}%).`, { type: 'month', id: m.key });
    }
  }
  for (const p of arr(data.projects)) {
    const f = projectMargin(p, usdMxn);
    if (f.margin < 0) {
      add(`project_loss:${p.group_id}`, 'costos', 3, `${p.name}: margen negativo (${mx(f.margin)})`,
        `Cobrado ${mx(p.collected)}; créditos de Forge ${mx((p.credits_usd || 0) * usdMxn)}, gastos extra ${mx(p.extras)}, comisión estimada ${mx(f.commission)}.`, { type: 'project', id: p.group_id, name: p.name });
    } else if (f.spent > 0 && (f.spentPct === null || f.spentPct > alertPct)) {
      add(`project_cost_ratio:${p.group_id}`, 'costos', 2, `${p.name}: los costos pasan el ${alertPct}% de lo cobrado`,
        f.spentPct === null ? 'Ya hay costos y todavía no se cobra nada.' : `Los costos son el ${Math.round(f.spentPct)}% de lo cobrado.`, { type: 'project', id: p.group_id, name: p.name });
    }
    // Cobro con Stripe en modo mes a mes: si nadie genera la mensualidad, el cliente no tiene nada que pagar. Sólo con la señal explícita (false).
    if ((Number(p.monthly_amount) || 0) > 0 && p.has_month_charge === false && (daysSince(p.closed_at, now) ?? 0) >= L.MONTHLY_AFTER_DAYS && data.month?.key) {
      const label = `${MONTHS[Number(data.month.key.slice(5, 7)) - 1]} ${data.month.key.slice(0, 4)}`;
      add(`monthly_missing:${p.group_id}:${data.month.key}`, 'escapando', 2, `${p.name}: falta generar la mensualidad de ${label}`, `Su mensualidad es ${mx(p.monthly_amount)} y aún no hay cobro de este mes: el cliente no tiene qué pagar. Créalo en Finanzas > Proyectos.`, { type: 'project', id: p.group_id, name: p.name });
    }
    if (!p.forge_project_id) add(`project_no_forge:${p.group_id}`, 'datos', 1, `${p.name}: sin proyecto de Wyrd ligado`, 'Sus créditos de Forge salen en 0 en Finanzas.', { type: 'project', id: p.group_id, name: p.name });
    const age = daysSince(p.closed_at, now);
    if (!p.has_dev && age !== null && age >= L.NO_DEV_DAYS) {
      add(`project_no_dev:${p.group_id}`, 'urgente', 2, `${p.name}: sin desarrollador`, `Se ganó hace ${age} día(s) y nadie del equipo de desarrollo está en su grupo.`, { type: 'project', id: p.group_id, name: p.name });
    }
    if (p.has_dev) {
      const since = daysSince(p.last_update_at ?? p.closed_at, now);
      if (since !== null && since >= L.NO_UPDATE_DAYS) {
        add(`project_no_update:${p.group_id}`, 'escapando', 2, `${p.name}: ${since} días sin update al cliente`, p.last_update_at ? 'El último avance del desarrollador fue hace ese tiempo.' : 'Nunca se ha escrito un avance.', { type: 'project', id: p.group_id, name: p.name });
      }
    }
  }

  // ── Clientes ──
  for (const r of arr(data.changeRequests)) {
    const d = daysSince(r.created_at, now);
    if (!r.answered && d !== null && d >= L.CLIENT_REQUEST_DAYS) {
      add(`client_request:${r.id}`, 'urgente', 2, `${r.project_name}: el cliente pidió un cambio hace ${d} días y nadie ha respondido`, 'No hay ningún update del desarrollador después del pedido.', { type: 'change_request', id: r.id, name: r.project_name });
    }
  }

  // ── Ventas ──
  const staleLeads = arr(data.leads)
    .filter((l) => !l.in_pool && l.owner_name && (l.status ?? 'new') === 'new' && daysSince(l.claimed_at ?? l.created_at, now) > L.STALE_LEAD_DAYS)
    .sort((a, b) => new Date(a.claimed_at ?? a.created_at) - new Date(b.claimed_at ?? b.created_at))
    .map((l) => ({ key: `lead_stale:${l.id}`, section: 'escapando', severity: 1, title: `Lead sin tocar: ${l.name}`, detail: `${l.owner_name} lo tiene hace ${daysSince(l.claimed_at ?? l.created_at, now)} días como «Nuevo».`, ref: { type: 'lead', id: l.id, name: l.name } }));
  out.push(...cap(staleLeads, 'lead_stale', 'escapando', 1, 'leads sin tocar', L.CAP));
  for (const d of arr(data.openDeals)) {
    if (d.deadline) {
      const days = Math.round((localDay(d.deadline) - today0) / DAY);
      if (days <= L.DEADLINE_WINDOW_DAYS) add(`deal_deadline:${d.id}`, 'urgente', days < 0 ? 3 : 2, `${d.title}: ${days < 0 ? `fecha límite vencida hace ${-days} día(s)` : days === 0 ? 'la fecha límite es hoy' : `la fecha límite es en ${days} día(s)`}`, `Deal de ${d.seller ?? '—'} por ${mx(d.value)}.`, { type: 'deal', id: d.id, name: d.title });
    }
    const idle = daysSince(d.last_move_at, now);
    if (idle !== null && idle >= L.STALE_DEAL_DAYS) add(`deal_stale:${d.id}`, 'escapando', 2, `${d.title}: ${idle} días sin moverse`, `Deal de ${d.seller ?? '—'} por ${mx(d.value)} en «${d.stage}».`, { type: 'deal', id: d.id, name: d.title });
  }
  if (now.getDate() >= L.TARGET_CHECK_DAY) {
    for (const s of arr(data.sellers)) {
      if (s.target > 0 && s.closed / s.target < L.TARGET_PACE) {
        add(`seller_pace:${s.user_id}:${data.month?.key ?? ''}`, 'mejorar', 2, `${s.name}: va al ${Math.round((s.closed / s.target) * 100)}% de su meta`, `Lleva ${mx(s.closed)} de ${mx(s.target)} y ya pasó la mitad del mes.`, { type: 'seller', id: s.user_id, name: s.name });
      }
    }
  }

  // ── Créditos ──
  for (const r of arr(data.creditRequests)) {
    const d = daysSince(r.created_at, now);
    if (d !== null && d >= L.CREDIT_REQUEST_DAYS) add(`credit_request:${r.id}`, 'urgente', 2, `${r.developer_name ?? 'Un desarrollador'} espera créditos para ${r.project_name}`, `Los pidió hace ${d} día(s); mientras tanto no puede trabajar ahí.`, { type: 'credit_request', id: r.id });
  }
  for (const z of arr(data.zeroCredits)) add(`credits_zero:${z.project_id}:${z.developer_id}`, 'escapando', 1, `${z.developer_name ?? 'Un desarrollador'} sin créditos en ${z.project_name}`, 'Su saldo en ese proyecto es cero.', { type: 'credits', id: z.project_id });

  // ── Equipo ──
  const overdueTasks = arr(data.tasks)
    .filter((t) => t.due_date && localDay(t.due_date) < today0)
    .sort((a, b) => localDay(a.due_date) - localDay(b.due_date))
    .map((t) => ({ key: `task_overdue:${t.id}`, section: 'escapando', severity: 2, title: `Pendiente vencido: ${t.title}`, detail: `${t.assignee ?? 'Alguien'} debía cerrarlo hace ${Math.round((today0 - localDay(t.due_date)) / DAY)} día(s).`, ref: { type: 'task', id: t.id } }));
  out.push(...cap(overdueTasks, 'task_overdue', 'escapando', 2, 'pendientes vencidos', L.CAP));
  const inactive = arr(data.people)
    .filter((p) => { const d = daysSince(p.last_seen, now); return d === null || d >= L.INACTIVE_PERSON_DAYS; })
    .map((p) => ({ key: `person_inactive:${p.id}`, section: 'escapando', severity: 1, title: `${p.name ?? 'Alguien'} no entra hace tiempo`, detail: p.last_seen ? `Última conexión hace ${daysSince(p.last_seen, now)} días.` : 'Nunca se ha conectado.', ref: { type: 'person', id: p.id } }));
  out.push(...cap(inactive, 'person_inactive', 'escapando', 1, 'personas sin conectarse', L.CAP));
  const errs = arr(data.errors);
  if (errs.length > 0) {
    const times = errs.reduce((s, e) => s + (Number(e.count) || 1), 0);
    add(`errors_new:${errs.length}`, 'urgente', 2, `${errs.length} error(es) nuevo(s) hoy (${times} vez/veces)`,
      `${errs.slice(0, 3).map((e) => `${e.area}${e.route ? ` ${e.route}` : ''}: ${e.message}`).join(' · ')}${errs.length > 3 ? ' …' : ''}. Míralos en Errores.`, { type: 'errors' });
  }
  for (const s of arr(data.sitesDown)) add(`site_down:${s.project_id}`, 'urgente', 2, `Sitio publicado con falla: ${s.name}`, `Desde hace ${daysSince(s.since, now) ?? 0} día(s). Falla: ${arr(s.failed).join(', ') || 'ver Ajustes → Publicar'}.`, { type: 'site', id: s.project_id });
  for (const p of arr(data.pendingRoles)) add(`pending_role:${p.id}`, 'urgente', 1, `${p.name ?? 'Alguien'} espera aprobación de rol (${p.pending_role})`, 'No puede usar el CRM hasta que se apruebe.', { type: 'person', id: p.id });

  return sortFindings(out);
}

/** Por sección (en el orden del reporte) y, dentro, de más a menos grave. */
export function sortFindings(list) {
  return [...list].sort((a, b) => SECTION_ORDER.indexOf(a.section) - SECTION_ORDER.indexOf(b.section) || b.severity - a.severity);
}

/** Si una tabla no se pudo leer, el reporte lo dice (no lo esconde): esa parte del análisis quedó incompleta. */
export const warningFindings = (warnings) => arr(warnings).map((t) => ({
  key: `read_error:${t}`, section: 'datos', severity: 2, title: `No pude leer «${t}»`,
  detail: 'Lo que depende de esa tabla quedó fuera de este reporte. Puede ser un fallo momentáneo: vuelve a analizar.', ref: { type: 'table', id: t },
}));

/** Quita los hallazgos que el admin ya marcó como atendidos. */
export const dismissFilter = (findings, dismissedKeys) => {
  const gone = new Set(dismissedKeys);
  return findings.filter((f) => !gone.has(f.key));
};

/** Números generales del momento (para la lectura de la IA y para mostrar en el reporte). */
export function computeStats(data, findings) {
  return {
    mes: data.month?.key ?? null,
    cobrado_mes: data.month?.income ?? 0, costos_fijos: data.month?.fijos ?? 0, costos_variables: data.month?.variables ?? 0, mensualidades: data.month?.mrr ?? 0,
    proyectos_ganados: arr(data.projects).length, deals_abiertos: arr(data.openDeals).length, leads_con_dueno: arr(data.leads).filter((l) => !l.in_pool).length,
    hallazgos: findings.length, urgentes: findings.filter((f) => f.section === 'urgente').length,
  };
}

const SYSTEM = `Eres el analista del CRM de Nebu Studio (una agencia que construye sitios con IA). Hablas con el dueño, en español, claro y sin rodeos.
Recibes unos NÚMEROS y una lista de HALLAZGOS que ya detectaron reglas fijas. Tu trabajo es priorizar y explicar, no inventar.
Reglas estrictas:
- Usa SOLO las cifras y nombres que aparecen en los datos. Si algo no está, di que no lo sabes. Nunca inventes montos, fechas ni nombres.
- No propongas cambiar datos ni ejecutes nada; solo recomienda qué hacer.
- Sé breve. Texto plano, sin tablas ni markdown pesado.
Responde con estas secciones, en este orden, cada una con su título en mayúsculas:
RESUMEN (3 líneas como máximo)
LO PRIMERO QUE HARÍA (máximo 5 puntos, cada uno con el porqué)
DÓNDE BAJAR COSTOS
QUÉ MEJORAR
Si una sección no aplica, escribe «Nada por ahora».`;

/** Arma lo que se le manda a la IA: los números y, como máximo, los 40 hallazgos más graves. */
export function buildAnalystPrompt(findings, stats) {
  const top = [...findings].sort((a, b) => b.severity - a.severity).slice(0, 40).map((f) => ({ seccion: f.section, gravedad: f.severity, titulo: f.title, detalle: f.detail }));
  return { system: SYSTEM, user: `NÚMEROS:\n${JSON.stringify(stats)}\n\nHALLAZGOS (${findings.length} en total, se muestran ${top.length}):\n${JSON.stringify(top)}` };
}

/** ¿Ya gastó sus corridas? `recent` = fechas (ISO) de los reportes de las últimas 24 h. */
export function runsLeft(recent, now = new Date(), max = MAX_RUNS_PER_DAY) {
  const used = arr(recent).filter((iso) => now.getTime() - new Date(iso).getTime() < DAY).length;
  const oldest = arr(recent).map((iso) => new Date(iso).getTime()).filter((t) => now.getTime() - t < DAY).sort((a, b) => a - b)[0];
  return { used, left: Math.max(0, max - used), nextAt: used >= max && oldest !== undefined ? new Date(oldest + DAY).toISOString() : null };
}
