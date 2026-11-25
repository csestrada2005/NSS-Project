import test from 'node:test';
import assert from 'node:assert/strict';
import * as esbuild from 'esbuild';
import { planPaySetup, payFunctionCode, payConfigFromCode, paySystemText, dropAcceptLine, PAY_ORDERS_SQL, PAY_FN_PATH } from './sitePay.js';
import { requiredSecretsFromFiles } from './projectSecrets.js';
import { DB_HELPER_JS } from './staticDb.js';
import { buildTools } from './staticEdit.js';

const schema = [
  { name: 'productos', access: 'catalog', columns: [{ name: 'id', type: 'uuid' }, { name: 'nombre', type: 'text' }, { name: 'precio', type: 'numeric' }, { name: 'stock', type: 'integer' }] },
  { name: 'contacto', access: 'inbox', columns: [{ name: 'id', type: 'uuid' }, { name: 'nombre', type: 'text' }, { name: 'precio', type: 'numeric' }] },
];
const input = { provider: 'mercadopago', table: 'productos', name_column: 'nombre', price_column: 'precio' };

test('pay_setup: válido arma la configuración con la llave del proveedor', () => {
  assert.deepEqual(planPaySetup(input, schema, { accountsOn: true }), {
    errors: [],
    config: { provider: 'mercadopago', secret: 'MERCADOPAGO_ACCESS_TOKEN', table: 'productos', idColumn: 'id', nameColumn: 'nombre', priceColumn: 'precio', guest: false },
  });
  assert.equal(planPaySetup({ ...input, provider: 'Stripe' }, schema, { accountsOn: true }).config.secret, 'STRIPE_SECRET_KEY');
});

test('pay_setup: rechaza proveedor, tabla, columnas, tablas de visitantes y sin cuentas', () => {
  const errs = (i, o = { accountsOn: true }) => planPaySetup(i, schema, o).errors.join('\n');
  assert.match(errs({ ...input, provider: 'paypal' }), /provider/);
  assert.match(errs({ ...input, table: 'nada' }), /does not exist/);
  assert.match(errs({ ...input, table: 'contacto' }), /visitors' data/);
  assert.match(errs({ ...input, price_column: 'nombre' }), /must be numeric or integer/);
  assert.match(errs({ ...input, price_column: 'falta' }), /does not exist in productos/);
  assert.match(errs({ ...input, name_column: 'precio' }), /must be text/);
  assert.match(errs(input, { accountsOn: false }), /need accounts/);
});

for (const provider of ['mercadopago', 'stripe']) {
  test(`función ${provider}: compila, llave literal del entorno, precios de la tabla y pedido del que llama`, async () => {
    const config = planPaySetup({ ...input, provider }, schema, { accountsOn: true }).config;
    const code = payFunctionCode(config);
    await esbuild.transform(code, { loader: 'ts', format: 'esm' });   // lanza si no compila
    assert.deepEqual([...requiredSecretsFromFiles([{ path: PAY_FN_PATH, content: code }])], [[config.secret, ['wyrd-pago']]]);
    assert.deepEqual(payConfigFromCode(code), { provider, secret: config.secret, table: 'productos', id: 'id', name: 'nombre', price: 'precio', guest: false });
    assert.match(code, /auth\.getUser\(token\)/);
    assert.match(code, /if \(!user && !CONFIG\.guest\) return json\(401/);
    assert.match(code, /order\.user_id !== null && order\.user_id !== user\?\.id/);
    assert.match(code, /user_id: user\?\.id \?\? null/);
    assert.doesNotMatch(code, /body\.(total|price|precio|amount|monto|paid|status)/);   // nada de montos ni estados del navegador
    assert.doesNotMatch(code, /from\s+['"]https?:/);
    assert.match(code, /\.eq\('estado', 'pendiente'\)/);                                  // se marca pagado una sola vez
    assert.match(code, provider === 'stripe' ? /s\.amount_total === cents/ : /Math\.round\(Number\(p\.transaction_amount\) \* 100\) === cents/);
    if (provider === 'mercadopago') assert.doesNotMatch(code, /npm:stripe/);
  });
}

test('función: los ayudantes del código rechazan carritos y rutas malas', async () => {
  const code = payFunctionCode(planPaySetup(input, schema, { accountsOn: true }).config);
  // Saca safePath y parseItems del código generado y los corre aquí.
  const pick = (name) => new RegExp(`^(const ${name} = [^\\n]+|function ${name}\\([\\s\\S]*?\\n\\})`, 'm').exec(code)[0];
  const js = (await esbuild.transform(`const LIMITS = { lines: 30, qty: 50 };\n${pick('safePath')}\n${pick('parseItems')}\nreturn { safePath, parseItems };`, { loader: 'ts' })).code;
  const { safePath, parseItems } = new Function(js)();
  assert.equal(safePath('/gracias.html'), '/gracias.html');
  for (const bad of ['//evil.com', 'https://evil.com', 'gracias', '/a b', '/\\evil', 7]) assert.equal(safePath(bad), null, String(bad));
  assert.deepEqual(parseItems([{ id: 'a', qty: 2 }, { id: 3, qty: 1 }]), [{ id: 'a', qty: 2 }, { id: 3, qty: 1 }]);
  for (const bad of [[], [{ id: 'a', qty: 0 }], [{ id: 'a', qty: 51 }], [{ id: 'a', qty: 1.5 }], [{ id: 'a', qty: 1 }, { id: 'a', qty: 1 }], [{ qty: 1 }], Array.from({ length: 31 }, (_, k) => ({ id: String(k), qty: 1 })), 'x']) {
    assert.equal(parseItems(bad), null, JSON.stringify(bad).slice(0, 60));
  }
});

test('invitado (WN3): solo con la bandera; no pide cuentas; la función pide correo y aplica topes', async () => {
  const g = { ...input, guest: true };
  assert.match(planPaySetup(g, schema, { accountsOn: true }).errors.join('\n'), /not available/);
  assert.deepEqual(planPaySetup(g, schema, { accountsOn: false, guestOn: true }).errors, []);
  assert.equal(planPaySetup(g, schema, { accountsOn: false, guestOn: true }).config.guest, true);
  assert.match(planPaySetup(input, schema, { accountsOn: false, guestOn: true }).errors.join('\n'), /need accounts/);   // sin guest siguen las cuentas
  assert.equal(planPaySetup({ ...input, guest: 'true' }, schema, { accountsOn: true, guestOn: true }).config.guest, false);  // solo true literal

  const code = payFunctionCode(planPaySetup(g, schema, { guestOn: true }).config);
  await esbuild.transform(code, { loader: 'ts', format: 'esm' });
  assert.equal(payConfigFromCode(code).guest, true);
  assert.match(code, /"guestPerIpHour":10,"guestPerSiteDay":300/);
  assert.match(code, /json\(429/);
  assert.match(code, /\.is\('user_id', null\)/);
  assert.doesNotMatch(code, /ip: ip|ip_hash: ip\b/);   // la IP nunca se guarda tal cual
  const pick = /^const validEmail = [\s\S]*?: null;$/m.exec(code)[0];
  const validEmail = new Function(`${(await esbuild.transform(pick, { loader: 'ts' })).code}\nreturn validEmail;`)();
  assert.equal(validEmail(' Ana@Correo.MX '), 'ana@correo.mx');
  for (const bad of ['', 'ana', 'ana@', '@x.mx', 'a b@x.mx', 'ana@x', 7, null, `${'a'.repeat(250)}@x.mx`]) assert.equal(validEmail(bad), null, String(bad));

  const tool = (o) => buildTools({ payOn: true, ...o }).find((x) => x.name === 'pay_setup').input_schema.properties;
  assert.equal(tool({}).guest, undefined);
  assert.equal(tool({ payGuestOn: true }).guest.type, 'boolean');
  assert.match(paySystemText(null, { guestOn: true }), /OWNER's choice[\s\S]*ask them/);
  assert.match(paySystemText(null, { guestOn: true }), /show an email field/);
  assert.match(paySystemText(null), /buying without an account is not available/);
  assert.match(paySystemText({ config: { ...payConfigFromCode(code) }, secretSet: true }), /ANYONE can buy/);
});

test('tabla de pedidos: el comprador solo lee lo suyo y nadie escribe desde el sitio', () => {
  assert.match(PAY_ORDERS_SQL, /alter column user_id drop not null/);
  assert.match(PAY_ORDERS_SQL, /check \(user_id is not null or correo is not null\)/);
  assert.match(PAY_ORDERS_SQL, /for select to authenticated using \(user_id = auth\.uid\(\)\)/);
  assert.match(PAY_ORDERS_SQL, /revoke insert, update, delete on public\.wyrd_pedidos from anon, authenticated/);
  assert.doesNotMatch(PAY_ORDERS_SQL, /for (insert|update|delete|all)\b/);
  assert.match(PAY_ORDERS_SQL, /create table if not exists/);
});

test('editor: pay_setup solo aparece con cobros disponibles; el texto dice el estado real sin la llave', () => {
  assert.ok(!buildTools({}).some((t) => t.name === 'pay_setup'));
  const t = buildTools({ payOn: true }).find((x) => x.name === 'pay_setup');
  assert.deepEqual(t.input_schema.properties.provider.enum, ['mercadopago', 'stripe']);
  assert.ok(t.input_schema.required.includes('doing'));
  assert.match(paySystemText(null), /NOT set up/);
  const cfg = { provider: 'mercadopago', secret: 'MERCADOPAGO_ACCESS_TOKEN', table: 'productos', id: 'id', name: 'nombre', price: 'precio' };
  assert.match(paySystemText({ config: cfg, secretSet: false }), /MISSING \(tell the owner to add it in Ajustes → Secretos/);
  assert.match(paySystemText({ config: cfg, secretSet: true }), /MERCADOPAGO_ACCESS_TOKEN is SET/);
});

// ---- Ayudante del sitio (wyrd/db.js) ----
function fakeWindow({ search = '', session = true, invoke }) {
  const calls = [];
  const win = {
    WYRD_DB: { url: 'https://abc.supabase.co', key: 'k' },
    location: { search, hash: '', pathname: '/carrito.html', assign: (u) => calls.push(['assign', u]) },
    history: { replaceState: (_s, _t, u) => calls.push(['replace', u]) },
    supabase: {
      createClient: () => ({
        auth: { getSession: async () => ({ data: { session: session ? { access_token: 't', user: { id: 'u' } } : null } }) },
        functions: { invoke: async (name, opts) => { calls.push(['invoke', name, opts.body]); return invoke(opts.body); } },
      }),
    },
  };
  new Function('window', DB_HELPER_JS)(win);
  return { win, calls };
}

test('wyrdPay.checkout: manda solo ids, cantidades (y correo si hay) y redirige; el «inicia sesión» lo decide la función', async () => {
  const none = fakeWindow({ session: false, invoke: async () => ({ error: { context: { json: async () => ({ error: 'Inicia sesión para pagar' }) } } }) });
  await assert.rejects(none.win.wyrdPay.checkout([{ id: 'a', qty: 1 }]), /Inicia sesión para pagar/);
  const guest = fakeWindow({ session: false, invoke: async () => ({ data: { url: 'https://pago.test/g' } }) });
  guest.win.wyrdPay.checkout([{ id: 'a', qty: 1 }], { email: 'ana@correo.mx' });
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(guest.calls[0][2], { action: 'checkout', items: [{ id: 'a', qty: 1 }], ok: '/carrito.html', cancel: '/carrito.html', email: 'ana@correo.mx' });
  const ok = fakeWindow({ invoke: async () => ({ data: { url: 'https://pago.test/x' } }) });
  ok.win.wyrdPay.checkout([{ id: 'a', qty: 2 }], { ok: '/gracias.html' });
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(ok.calls, [
    ['invoke', 'wyrd-pago', { action: 'checkout', items: [{ id: 'a', qty: 2 }], ok: '/gracias.html', cancel: '/gracias.html' }],
    ['assign', 'https://pago.test/x'],
  ]);
  const err = fakeWindow({ invoke: async () => ({ error: { context: { json: async () => ({ error: 'Carrito inválido' }) } } }) });
  await assert.rejects(err.win.wyrdPay.checkout([]), /Carrito inválido/);
});

test('wyrdPay: «atrás» desde la página de pago recarga la página congelada; sin haber ido a pagar, no', async () => {
  const listen = (win) => { const h = {}; win.addEventListener = (n, f) => { h[n] = f; }; return h; };
  const mk = () => {
    const calls = [];
    const win = {
      WYRD_DB: { url: 'https://abc.supabase.co', key: 'k' },
      location: { search: '', hash: '', pathname: '/', assign: (u) => calls.push(['assign', u]), reload: () => calls.push(['reload']) },
      supabase: { createClient: () => ({ auth: { getSession: async () => ({ data: { session: { access_token: 't' } } }) }, functions: { invoke: async () => ({ data: { url: 'https://pago.test' } }) } }) },
    };
    const h = listen(win);
    new Function('window', DB_HELPER_JS)(win);
    return { win, calls, h };
  };
  const stay = mk();
  stay.h.pageshow({ persisted: true });
  assert.deepEqual(stay.calls, []);
  const went = mk();
  went.win.wyrdPay.checkout([{ id: 'a', qty: 1 }]);
  await new Promise((r) => setTimeout(r, 0));
  went.h.pageshow({ persisted: false });
  went.h.pageshow({ persisted: true });
  assert.deepEqual(went.calls, [['assign', 'https://pago.test'], ['reload']]);
});

test('wyrdPay.returned: pregunta al servidor por el pedido de la dirección y limpia la dirección', async () => {
  assert.equal(await fakeWindow({ invoke: async () => ({}) }).win.wyrdPay.returned, null);
  const back = fakeWindow({ search: '?wyrd_pago=o1&collection_id=9', invoke: async (b) => ({ data: { paid: b.order_id === 'o1' } }) });
  assert.deepEqual(await back.win.wyrdPay.returned, { order_id: 'o1', paid: true });
  assert.deepEqual(back.calls, [['replace', '/carrito.html?collection_id=9'], ['invoke', 'wyrd-pago', { action: 'confirm', order_id: 'o1' }]]);
  const fail = fakeWindow({ search: '?wyrd_pago=o2', invoke: async () => ({ error: new Error('x') }) });
  assert.deepEqual(await fail.win.wyrdPay.returned, { order_id: 'o2', paid: false });
});

test('WN2b: el resumen no dice que los cobros esperan a «aceptar» (texto literal del check G6)', () => {
  const g6 = 'Ahora solo pueden comprar personas con cuenta. Quité el campo de correo del carrito. Los precios siguen saliendo de la tabla «productos». Los pagos quedan listos al aceptar este cambio.';
  assert.equal(dropAcceptLine(g6), 'Ahora solo pueden comprar personas con cuenta. Quité el campo de correo del carrito. Los precios siguen saliendo de la tabla «productos».');
  assert.equal(dropAcceptLine('Payments are ready. They work once you accept the change.'), 'Payments are ready.');
  assert.equal(dropAcceptLine('Los cobros ya están listos.'), 'Los cobros ya están listos.');
  assert.equal(dropAcceptLine('Se activan al aceptar.'), 'Se activan al aceptar.');   // nunca deja el resumen vacío
});
