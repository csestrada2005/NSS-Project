// ---------------------------------------------------------------------------
// Cobros del CRM con Stripe (mensualidades y pagos únicos), en pesos. TODO corre en el servidor con la llave de servidor:
//   · createCharge        admin o finanzas crean un cobro para un proyecto (un renglón de `payments` + `crm_charges` + liga al proyecto)
//   · startCheckout       el CLIENTE paga su cobro: el monto sale de la base, nunca del navegador
//   · handleStripeWebhook Stripe avisa que se pagó: se marca pagado, se avisa a todos y un reintento no duplica nada
// `db` (Supabase con llave de servidor) y `stripe` (SDK de Stripe, o null si no hay llaves) se inyectan: así se prueba sin red ni dinero.
// Llaves y webhook PROPIOS del CRM (CRM_STRIPE_*), separados de los de Wyrd (compra de créditos y anticipo viejo).
// ---------------------------------------------------------------------------

import { loggerFor } from './errorLog.js';
const logError = loggerFor('crm');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_AMOUNT = 10_000_000;
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const CURRENCY = 'mxn';

const money = (n) => `$${Number(n).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} MXN`;
export const toCents = (amount) => Math.round(Number(amount) * 100);

/** '2026-11' o '2026-11-01' -> '2026-11-01'; cualquier otra cosa -> null. */
export function normalizePeriod(v) {
  const m = /^(\d{4})-(\d{2})(?:-01)?$/.exec(String(v ?? '').trim());
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return null;
  return `${m[1]}-${m[2]}-01`;
}
export const monthLabel = (period) => `${MONTHS[Number(period.slice(5, 7)) - 1]} ${period.slice(0, 4)}`;

/** Valida lo que manda el navegador. Devuelve { ok:true, value } o { ok:false, error }. */
export function validateChargeInput(input, now = new Date()) {
  const kind = input?.kind;
  if (kind !== 'unico' && kind !== 'mensualidad') return { ok: false, error: 'Tipo de cobro inválido.' };
  if (typeof input.groupId !== 'string' || !UUID.test(input.groupId)) return { ok: false, error: 'Proyecto inválido.' };
  const amount = Number(input.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > MAX_AMOUNT || Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-6) {
    return { ok: false, error: 'El monto debe ser positivo, de hasta 2 decimales y menor a 10,000,000.' };
  }
  let period = null;
  if (kind === 'mensualidad') {
    period = normalizePeriod(input.period);
    if (!period) return { ok: false, error: 'La mensualidad necesita un mes válido.' };
  }
  const concept = String(input.concept ?? '').trim();
  if (kind === 'unico' && (concept.length < 1 || concept.length > 200)) return { ok: false, error: 'El concepto es obligatorio (hasta 200 caracteres).' };
  let dueDate = input.dueDate ? String(input.dueDate).slice(0, 10) : null;
  if (dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) return { ok: false, error: 'La fecha límite no es válida.' };
  if (!dueDate) dueDate = new Date(now.getTime() + 7 * 86_400_000).toISOString().slice(0, 10);   // por defecto, 7 días
  return { ok: true, value: { kind, groupId: input.groupId, amount, period, concept, dueDate } };
}

async function roleOf(db, userId) {
  const { data } = await db.from('profiles').select('role').eq('id', userId).maybeSingle();
  return data?.role ?? null;
}

async function notify(db, userIds, type, title, body, payload = {}) {
  const ids = [...new Set(userIds.filter(Boolean))];
  if (ids.length === 0) return;
  for (const user_id of ids) {
    const { error } = await db.from('notifications').insert({ user_id, type, title, body, payload, read: false });
    if (error) logError('[charges] notification error:', error.message);
  }
}

/** Admin o finanzas crean un cobro. Devuelve { status, body }. */
export async function createCharge({ db, userId, input, now = new Date() }) {
  const role = await roleOf(db, userId);
  if (role !== 'admin' && role !== 'finanzas') return { status: 403, body: { error: 'Solo admin o finanzas pueden crear cobros.' } };
  const v = validateChargeInput(input, now);
  if (!v.ok) return { status: 400, body: { error: v.error } };
  const { kind, groupId, amount, period, dueDate } = v.value;

  const { data: group } = await db.from('crm_groups').select('id, name, kind, deal_id').eq('id', groupId).maybeSingle();
  if (!group || group.kind !== 'project' || !group.deal_id) return { status: 404, body: { error: 'Proyecto no encontrado.' } };
  const { data: deal } = await db.from('deals').select('id, title, user_id, client_profile_id').eq('id', group.deal_id).maybeSingle();
  if (!deal) return { status: 404, body: { error: 'El proyecto no tiene deal.' } };
  if (!deal.client_profile_id) return { status: 409, body: { error: 'NO_CLIENT', message: 'El proyecto todavía no tiene cliente asignado: invítalo primero desde Equipo.' } };

  const concept = kind === 'mensualidad' ? `Mensualidad de ${monthLabel(period)} — ${group.name}` : v.value.concept;
  const invoice = kind === 'mensualidad' ? `MEN-${period.slice(0, 4)}${period.slice(5, 7)}-${groupId.slice(0, 6).toUpperCase()}` : `COB-${now.getTime()}`;

  // Mismas columnas que ya usa el anticipo viejo, para que el cliente, Finanzas y el Analista lo vean igual.
  const { data: payment, error: payError } = await db.from('payments').insert({
    user_id: deal.user_id, project_id: null, recipient_profile_id: deal.client_profile_id, amount, status: 'pending',
    description: concept, invoice_number: invoice, deal_id: deal.id, due_date: dueDate,
  }).select('id').single();
  if (payError || !payment) { logError('[charges] payment insert error:', payError); return { status: 500, body: { error: 'No se pudo crear el cobro.' } }; }

  const { data: charge, error: chargeError } = await db.from('crm_charges').insert({
    payment_id: payment.id, group_id: groupId, deal_id: deal.id, kind, period, concept, amount, status: 'pending', due_date: dueDate, created_by: userId,
  }).select().single();
  if (chargeError || !charge) {
    await db.from('payments').delete().eq('id', payment.id);                         // no deja un pago huérfano
    if (chargeError?.code === '23505') return { status: 409, body: { error: 'DUPLICATE_MONTH', message: `Ya existe la mensualidad de ${monthLabel(period)} para este proyecto.` } };
    logError('[charges] charge insert error:', chargeError);
    return { status: 500, body: { error: 'No se pudo crear el cobro.' } };
  }

  const { error: linkError } = await db.from('crm_payment_links').insert({ payment_id: payment.id, group_id: groupId, created_by: userId });
  if (linkError) {
    await db.from('payments').delete().eq('id', payment.id);                         // el cobro se borra en cascada
    logError('[charges] link insert error:', linkError);
    return { status: 500, body: { error: 'No se pudo crear el cobro.' } };
  }

  await notify(db, [deal.client_profile_id], 'charge_created', 'Tienes un pago pendiente', `${concept}: ${money(amount)}`, { payment_id: payment.id, group_id: groupId });   // group_id: el aviso se copia a los socios
  return { status: 201, body: { charge } };
}

/** El cliente paga su cobro: crea la sesión de Stripe con el monto que lee de la base. */
export async function startCheckout({ db, stripe, userId, paymentId, appUrl }) {
  if (!stripe) return { status: 503, body: { error: 'NOT_CONFIGURED', message: 'Los pagos todavía no están configurados.' } };
  if (typeof paymentId !== 'string' || !UUID.test(paymentId)) return { status: 400, body: { error: 'Pago inválido.' } };
  const { data: charge } = await db.from('crm_charges').select('*').eq('payment_id', paymentId).maybeSingle();
  if (!charge) return { status: 404, body: { error: 'NOT_A_CRM_CHARGE', message: 'Este pago no se cobra desde aquí.' } };
  const { data: payment } = await db.from('payments').select('id, amount, status, recipient_profile_id').eq('id', paymentId).maybeSingle();
  // El socio del cliente (crm_deal_partners) también paga; el cobro sigue a nombre del cliente principal.
  const partner = payment && payment.recipient_profile_id !== userId && charge.deal_id
    ? (await db.from('crm_deal_partners').select('profile_id').eq('deal_id', charge.deal_id).eq('profile_id', userId).maybeSingle()).data : null;
  if (!payment || (payment.recipient_profile_id !== userId && !partner)) return { status: 403, body: { error: 'Este cobro no es tuyo.' } };
  if (charge.status === 'paid' || payment.status === 'paid') return { status: 409, body: { error: 'ALREADY_PAID', message: 'Este cobro ya está pagado.' } };
  if (toCents(payment.amount) !== toCents(charge.amount)) return { status: 409, body: { error: 'AMOUNT_MISMATCH', message: 'El monto de este cobro cambió. Avisa a tu contacto.' } };

  const { data: profile } = await db.from('profiles').select('email').eq('id', userId).maybeSingle();
  const meta = { type: 'crm_charge', chargeId: charge.id, paymentId };
  let session;
  try {
    session = await stripe.checkout.sessions.create({
      mode: 'payment',
      line_items: [{ price_data: { currency: CURRENCY, product_data: { name: charge.concept }, unit_amount: toCents(charge.amount) }, quantity: 1 }],
      success_url: `${appUrl}/finance?paid=1`,
      cancel_url: `${appUrl}/finance?canceled=1`,
      client_reference_id: charge.id,
      ...(profile?.email ? { customer_email: profile.email } : {}),
      metadata: meta,
      payment_intent_data: { metadata: meta },
    });
  } catch (err) {
    logError('[charges] stripe session error:', err?.message || err);
    return { status: 502, body: { error: 'STRIPE_ERROR', message: 'No se pudo abrir el pago. Intenta de nuevo.' } };
  }
  await db.from('crm_charges').update({ stripe_session_id: session.id }).eq('id', charge.id);
  return { status: 200, body: { url: session.url } };
}

/** Aviso de Stripe. `rawBody` es el cuerpo SIN tocar (la firma depende de eso). */
export async function handleStripeWebhook({ db, stripe, secret, rawBody, signature, now = new Date() }) {
  if (!stripe || !secret) return { status: 503, body: { error: 'Payments not configured' } };
  let event;
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, secret);
  } catch (err) {
    logError('[charges] webhook signature failed:', err?.message || err);
    return { status: 400, body: { error: 'Webhook signature invalid' } };
  }
  if (event.type !== 'checkout.session.completed') return { status: 200, body: { ignored: event.type } };
  const session = event.data?.object ?? {};
  if (session.metadata?.type !== 'crm_charge') return { status: 200, body: { ignored: 'not-crm' } };      // compra de créditos de Wyrd, anticipo viejo…

  const { data: seen } = await db.from('crm_stripe_events').select('event_id').eq('event_id', event.id).maybeSingle();
  if (seen) return { status: 200, body: { duplicate: true } };
  if (session.payment_status !== 'paid') return { status: 200, body: { ignored: 'not-paid' } };

  const { data: charge } = await db.from('crm_charges').select('*').eq('id', session.metadata.chargeId).maybeSingle();
  if (!charge) { logError('[charges] webhook for unknown charge', session.metadata.chargeId); return { status: 200, body: { ignored: 'unknown-charge' } }; }

  const { data: group } = await db.from('crm_groups').select('name').eq('id', charge.group_id).maybeSingle();
  const { data: deal } = charge.deal_id ? await db.from('deals').select('client_profile_id').eq('id', charge.deal_id).maybeSingle() : { data: null };
  const { data: staff } = await db.from('profiles').select('id, role').in('role', ['admin', 'finanzas']);
  const { data: members } = await db.from('crm_group_members').select('profile_id').eq('group_id', charge.group_id);
  const team = [...(staff ?? []).map((p) => p.id), ...(members ?? []).map((m) => m.profile_id)];

  // El dinero llegó, pero no coincide con lo cobrado: NO se marca pagado; se avisa para resolverlo a mano.
  if (String(session.currency).toLowerCase() !== CURRENCY || session.amount_total !== toCents(charge.amount)) {
    logError('[charges] amount/currency mismatch', { charge: charge.id, got: session.amount_total, currency: session.currency });
    await notify(db, team, 'charge_mismatch', 'Pago de Stripe con monto distinto', `${charge.concept}: Stripe recibió ${session.amount_total} ${session.currency}, el cobro era ${toCents(charge.amount)} mxn. Revísalo en Stripe.`, { charge_id: charge.id });
    await db.from('crm_stripe_events').insert({ event_id: event.id, type: event.type });
    return { status: 200, body: { ignored: 'mismatch' } };
  }

  // Cada paso se puede repetir sin daño (tienen guardia), y el aviso se anota al FINAL: si algo falla a medias, el reintento de Stripe
  // termina el trabajo. Los avisos a la gente salen una sola vez, cuando el cobro o el pago se marcan por primera vez.
  const { data: marked, error: markError } = await db.from('crm_charges')
    .update({ status: 'paid', paid_at: now.toISOString(), stripe_payment_intent: session.payment_intent ?? null })
    .eq('id', charge.id).eq('status', 'pending').select();
  if (markError) { logError('[charges] mark paid error:', markError); return { status: 500, body: { error: 'Could not record payment' } }; }
  const { data: fixed, error: payError } = await db.from('payments').update({ status: 'paid' }).eq('id', charge.payment_id).neq('status', 'paid').select();
  if (payError) { logError('[charges] payment update error:', payError); return { status: 500, body: { error: 'Could not record payment' } }; }
  if ((marked?.length ?? 0) > 0 || (fixed?.length ?? 0) > 0) {
    const text = `Pago recibido: ${charge.concept} (${money(charge.amount)}).`;
    await db.from('crm_group_messages').insert({ group_id: charge.group_id, author_id: null, kind: 'system', body: text });
    await notify(db, [...team, deal?.client_profile_id], 'charge_paid', 'Pago recibido', `${group?.name ?? 'Proyecto'}: ${charge.concept} — ${money(charge.amount)}`, { group_id: charge.group_id, charge_id: charge.id });
  }
  await db.from('crm_stripe_events').insert({ event_id: event.id, type: event.type });
  return { status: 200, body: { ok: true } };
}

/**
 * Registra el webhook del CRM. DEBE llamarse ANTES de `app.use(express.json())`: la firma de Stripe se verifica sobre los bytes
 * originales, y un parser JSON global los convierte en objeto (la verificación ya no puede funcionar). Está probado con HTTP real.
 */
export function registerCrmStripeWebhook(app, express, { getDb, getStripe, getSecret }) {
  app.post('/api/crm/stripe/webhook', express.raw({ type: 'application/json', limit: '1mb' }), async (req, res) => {
    try {
      const db = getDb();
      if (!db) return res.status(503).json({ error: 'Database not configured' });
      const out = await handleStripeWebhook({ db, stripe: await getStripe(), secret: getSecret(), rawBody: req.body, signature: req.headers['stripe-signature'] });
      res.status(out.status).json(out.body);
    } catch (err) {
      logError('[charges] webhook crashed:', err);
      res.status(500).json({ error: 'Webhook failed' });
    }
  });
}
