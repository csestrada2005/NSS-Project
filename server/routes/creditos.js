// Créditos de Wyrd: comprobar, cerrar intención, descontar y comprar. Rutas de Wyrd (requieren sesión).
// Mudado de server.js (B5) sin cambiar lógica: el texto de cada ruta es el original. Lo que comparte con el resto de server.js llega por `deps`.
import { cleanProjectId, isProjectBilled, projectPreflight } from '../projectCredits.js';

export function registerCreditos(app, deps) {
  const { PROJECT_CREDITS_ENFORCE, chargeAccumulatedIntent, getCreditContext, intentAccumulator, supabaseAdmin } = deps;

  // ---------------------------------------------------------------------------
  // Credits (CIRUGÍA: server-side deduction) — the server charges, the client
  // only reads. The client can still READ its own wallet directly (owner_read
  // RLS), so balance display stays client-side; but every WRITE (spend / free
  // prompt burn) now happens here with the service role, which bypasses RLS by
  // design. The client is never trusted for admin/unlimited/free-prompt state —
  // all of it is re-derived from the DB on each call.
  //
  //   POST /api/credits/check   — preflight at intent START. 402 if broke.
  //   POST /api/credits/close   — accelerator: close+charge the accumulated intent
  //                               now (the sweep does it anyway). 402 on race.
  //   POST /api/credits/deduct  — DEPRECATED no-op (charge is server-side now).
  //
  // The actual deduction is driven by the intent accumulator + sweep (see above):
  // every /api/chat-forge request tagged x-forge-intent-id folds its tokens, and
  // chargeAccumulatedIntent charges them when the intent closes. No client trigger
  // is required — that is the whole point of this cirugía.
  // ---------------------------------------------------------------------------
  
  // CAMBIO 2c — preflight floor: a non-admin, non-free-prompt user must hold at
  // least this many INTERNAL credit units to start an intent. Below it the
  // preflight 402s, so a run can never begin on a balance too small to cover even
  // its first served step. The value is in internal units (see DISPLAY_DIVISOR on
  // the client for how it is shown to the user).
  const CREDIT_PREFLIGHT_FLOOR = 10;

  // Has this user ever purchased credits? Used only on the 402 path to pick the
  // honest copy: a user who never bought (free prompt spent, balance below floor)
  // sees the "free build used" message; anyone who has purchased sees the neutral
  // "saldo insuficiente" message. Best-effort — any error resolves to false.
  async function hasEverPurchased(userId) {
    if (!userId || !supabaseAdmin) return false;
    try {
      const { data } = await supabaseAdmin
        .from('forge_credit_transactions')
        .select('id')
        .eq('user_id', userId)
        .eq('type', 'purchase')
        .limit(1);
      return Array.isArray(data) && data.length > 0;
    } catch (err) {
      console.error('[credits] hasEverPurchased error:', err);
      return false;
    }
  }

  // Preflight — checked at the START of an intent, BEFORE the pipeline runs.
  app.post('/api/credits/check', async (req, res) => {
    const userId = req.userId;
    if (!userId) {
      // Local-dev-only path (auth skipped) — never block.
      return res.json({ allowed: true, isFreePrompt: false, balance: null });
    }
    // Medición (2026-09-30): el paso "credits" del navegador tardaba 4–12 s
    // intermitente; esta línea dice cuánto de eso es la consulta de saldo.
    const ctxStart = Date.now();
    const ctx = await getCreditContext(userId);
    console.log(`[credits/check] saldo leído en ${((Date.now() - ctxStart) / 1000).toFixed(1)}s`);
    if (!ctx) {
      // Fail open on DB unavailability — do not block the user.
      return res.json({ allowed: true, isFreePrompt: false, balance: null });
    }
    if (ctx.isAdmin || ctx.unlimited) {
      return res.json({ allowed: true, isAdmin: true, unlimited: true, balance: null });
    }
    // Créditos por proyecto: el desarrollador se revisa contra el saldo de ESTE proyecto, nunca contra su cartera.
    if (isProjectBilled(ctx, PROJECT_CREDITS_ENFORCE)) {
      const projectId = cleanProjectId(req.body?.projectId);
      let grant = null;
      if (projectId) {
        const { data, error } = await supabaseAdmin.from('crm_project_credits').select('balance').eq('project_id', projectId).eq('developer_id', userId).maybeSingle();
        if (error) {
          console.error('[credits] project credit read error:', error);
          return res.json({ allowed: true, isFreePrompt: false, balance: null }); // falla abierta, igual que el resto
        }
        grant = data;
      }
      const decision = projectPreflight(ctx, projectId, grant, { enforce: PROJECT_CREDITS_ENFORCE, floor: CREDIT_PREFLIGHT_FLOOR });
      if (!decision.allowed) {
        return res.status(402).json({ allowed: false, error: 'INSUFFICIENT_CREDITS', reason: decision.reason, balance: decision.balance, message: decision.message, projectScoped: true });
      }
      return res.json({ allowed: true, isFreePrompt: false, balance: decision.balance, projectScoped: true });
    }
    if (ctx.freePromptAvailable) {
      return res.json({ allowed: true, isFreePrompt: true, balance: ctx.balance });
    }
    // CAMBIO 2c — preflight floor: require at least CREDIT_PREFLIGHT_FLOOR internal
    // units (free prompt / admin paths above are intact and bypass this).
    if (ctx.balance >= CREDIT_PREFLIGHT_FLOOR) {
      return res.json({ allowed: true, isFreePrompt: false, balance: ctx.balance });
    }
    // Below the floor, free prompt spent, not an admin → refuse before the pipeline.
    // REMATE — errorReason honesto por ESTADO PRESENTE, no por historial de compra:
    // the old `purchased ? INSUFFICIENT_BALANCE : FREE_PROMPT_SPENT` told any
    // non-purchaser they had spent their free build even when they held a positive
    // balance (e.g. balance=5, free_prompt_used=true → wrongly FREE_PROMPT_SPENT).
    //   balance > 0                          → INSUFFICIENT_BALANCE (has money, below floor)
    //   balance == 0 && purchased            → INSUFFICIENT_BALANCE (bought before, drained)
    //   balance == 0 && !purchased && spent  → FREE_PROMPT_SPENT   (pure free tier, now spent)
    // We only reach here with the free prompt already spent (freePromptAvailable was
    // false above), so the last branch's freePromptUsed condition already holds.
    // Only the balance==0 case needs the purchase-history lookup.
    let reason;
    if (ctx.balance > 0) {
      reason = 'INSUFFICIENT_BALANCE';
    } else {
      const purchased = await hasEverPurchased(userId);
      reason = purchased ? 'INSUFFICIENT_BALANCE' : 'FREE_PROMPT_SPENT';
    }
    return res.status(402).json({
      allowed: false,
      error: 'INSUFFICIENT_CREDITS',
      reason,
      balance: ctx.balance,
      message: 'Saldo insuficiente — recarga créditos para continuar.',
    });
  });

  // Explicit close — ACCELERATOR ONLY. The client may call this at intent end so
  // the balance refreshes promptly; correctness does not depend on it (the sweep
  // charges regardless). Carries NO token amounts — the server charges what it
  // accumulated. Deducted server-side, so a client that never calls this (or lies
  // about it) still pays via the sweep.
  app.post('/api/credits/close', async (req, res) => {
    const { intentId } = req.body || {};
    if (!intentId) {
      return res.status(400).json({ error: 'intentId is required' });
    }
    // Ownership: only the user who opened the intent may close it. Peek first so a
    // mismatched caller can't consume (and thereby discard) another user's record.
    const pending = intentAccumulator.get(intentId);
    if (pending && req.userId && pending.userId && pending.userId !== req.userId) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const rec = intentAccumulator.close(intentId);
    if (!rec) {
      // Unknown or already closed (by a prior call or the sweep) — nothing to do.
      return res.json({ balance: null, deducted: 0, closed: false });
    }
    const result = await chargeAccumulatedIntent(rec);
    if (result.insufficient) {
      return res.status(402).json({
        error: 'INSUFFICIENT_CREDITS',
        balance: result.balance,
        deducted: 0,
        closed: true,
      });
    }
    return res.json({ ...result, closed: true });
  });

  // DEPRECATED (CIRUGÍA: cobro dentro del pipeline servido). The charge no longer
  // depends on a client call. This endpoint is a no-op kept only so an older
  // client build cannot 404; it never writes to the wallet. All deduction now
  // happens server-side via the intent accumulator + sweep.
  app.post('/api/credits/deduct', async (req, res) => {
    return res.json({ balance: null, deducted: 0, deprecated: true });
  });

  // ---------------------------------------------------------------------------
  // Phase 6: Stripe credit checkout
  // ---------------------------------------------------------------------------
  
  // POST /api/credits/checkout — create a Stripe checkout session
  app.post('/api/credits/checkout', async (req, res) => {
    const stripeKey = process.env.STRIPE_SECRET_KEY;
    if (!stripeKey) {
      return res.status(503).json({ error: 'Payments not configured' });
    }
    if (!supabaseAdmin) {
      return res.status(503).json({ error: 'Database not configured' });
    }
  
    const { packageId, userId } = req.body;
    if (!packageId || !userId) {
      return res.status(400).json({ error: 'packageId and userId are required' });
    }
  
    try {
      const { data: pkg, error: pkgError } = await supabaseAdmin
        .from('forge_credit_packages')
        .select('*')
        .eq('id', packageId)
        .single();
  
      if (pkgError || !pkg) {
        return res.status(404).json({ error: 'Package not found' });
      }
  
      if (!pkg.stripe_price_id) {
        return res.status(400).json({ error: 'Package has no Stripe price configured' });
      }
  
      const { default: Stripe } = await import('stripe');
      const stripe = new Stripe(stripeKey);
      const session = await stripe.checkout.sessions.create({
        mode: 'payment',
        line_items: [{ price: pkg.stripe_price_id, quantity: 1 }],
        success_url: (process.env.APP_URL || 'http://localhost:3000') + '/forge?checkout=success',
        cancel_url: (process.env.APP_URL || 'http://localhost:3000') + '/forge',
        metadata: {
          userId,
          packageId,
          credits: String(pkg.credits ?? 0),
        },
      });
  
      res.json({ checkoutUrl: session.url });
    } catch (err) {
      console.error('[Stripe] Checkout error:', err);
      res.status(500).json({ error: 'Failed to create checkout session' });
    }
  });
}
