// B4: la sonda en un DOM simulado (jsdom). Sin diseño real: getBoundingClientRect y elementFromPoint se simulan.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM, VirtualConsole } from 'jsdom';
import { PROBE_SCRIPT } from './sitePreviewProbe.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function boot(body) {
  const dom = new JSDOM(`<!doctype html><html><head><title>Tienda Juul</title></head><body>${body}</body></html>`, {
    url: 'https://abc.preview.test/index.html', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: new VirtualConsole(),
  });
  const w = dom.window;
  w.Element.prototype.getBoundingClientRect = function () {
    if (this.hasAttribute('data-hidden')) return { width: 0, height: 0, left: 0, top: 0 };
    const box = this.getAttribute('data-box');   // «izquierda,arriba,ancho,alto»
    if (box) { const [left, top, width, height] = box.split(',').map(Number); return { left, top, width, height }; }
    return { width: 100, height: 20, left: 10, top: 10 };
  };
  Object.defineProperty(w.HTMLElement.prototype, 'innerText', { get() { return this.textContent; }, configurable: true });
  w.document.elementFromPoint = () => w.__top ?? null;
  const out = [];
  w.postMessage = (m) => out.push(m);
  const orig = { open: w.open, alert: w.alert, confirm: w.confirm, prompt: w.prompt };
  w.eval(PROBE_SCRIPT);
  const send = (data) => w.dispatchEvent(new w.MessageEvent('message', { data, source: w }));
  // Detiene la «navegación» de jsdom y cuenta lo que el sitio habría hecho.
  const seen = [];
  w.addEventListener('click', (e) => { seen.push(['click', e.defaultPrevented]); e.preventDefault(); });
  w.addEventListener('submit', (e) => { seen.push(['submit', e.defaultPrevented]); e.preventDefault(); });
  const fire = (el, type) => el.dispatchEvent(new w.Event(type, { bubbles: true, cancelable: true }));
  const click = (el) => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  const snapshot = (id = 's') => { send({ wyrd: 'snapshot', id }); return out.filter((m) => m.wyrd === 'snapshot-result' && m.id === id).at(-1).snapshot; };
  const act = async (action, id = 'a') => { send({ wyrd: 'act', id, action }); await sleep(260); return out.filter((m) => m.wyrd === 'act-result' && m.id === id).at(-1); };
  return { w, out, orig, send, seen, fire, click, snapshot, act };
}

const LINKS = '<a id="ext" href="https://wa.me/5500000000?text=Pedido">WhatsApp</a><a id="blank" target="_blank" href="/otra.html">otra</a><a id="mail" href="mailto:a@b.c">mail</a><a id="int" href="/carrito.html">Carrito</a>';

test('fuera del modo prueba: window.open, alert y los enlaces se comportan como siempre', () => {
  const t = boot(LINKS);
  assert.equal(t.w.open, t.orig.open);
  t.click(t.w.document.getElementById('ext'));
  t.click(t.w.document.getElementById('mail'));
  assert.deepEqual(t.seen.map((s) => s[1]), [false, false]);   // nadie los canceló antes que el sitio
  assert.equal(t.snapshot().recorded.length, 0);
});

test('modo prueba: window.open no abre, enlaces que salen se cancelan y se anotan, avisos no bloquean', async () => {
  const t = boot(LINKS);
  t.send({ wyrd: 'test-start' });
  assert.equal(t.w.open('https://x.example/'), null);
  assert.equal(t.w.confirm('¿seguro?'), true);
  assert.equal(t.w.prompt('nombre'), '');
  t.w.alert('hola');
  for (const id of ['ext', 'blank', 'mail', 'int']) t.click(t.w.document.getElementById(id));
  assert.deepEqual(t.seen.map((s) => s[1]), [true, true, true, false]);   // el enlace interno navega normal
  await sleep(20);
  const rec = t.snapshot().recorded.join('\n');
  assert.match(rec, /window\.open https:\/\/x\.example/);
  assert.match(rec, /link https:\/\/wa\.me\/5500000000\?text=Pedido/);
  assert.match(rec, /link https:\/\/abc\.preview\.test\/otra\.html \(new tab\)/);
  assert.match(rec, /link mailto:a@b\.c/);
  assert.match(rec, /alert: hola/); assert.match(rec, /confirm: ¿seguro\?/); assert.match(rec, /prompt: nombre/);
  assert.doesNotMatch(rec, /carrito/);
  t.send({ wyrd: 'test-end' });   // vuelve a ser como antes
  assert.deepEqual([t.w.open, t.w.alert, t.w.confirm, t.w.prompt], [t.orig.open, t.orig.alert, t.orig.confirm, t.orig.prompt]);
  t.seen.length = 0; t.click(t.w.document.getElementById('ext'));
  assert.equal(t.seen[0][1], false);
});

test('modo prueba: un envío externo se permite UNA vez; el segundo se cancela', () => {
  const t = boot('<form id="f" action="https://formspree.example/f"><input name="a"></form><form id="g" action="/guardar"></form>');
  t.send({ wyrd: 'test-start' });
  const f = t.w.document.getElementById('f');
  t.fire(f, 'submit'); t.fire(f, 'submit'); t.fire(t.w.document.getElementById('g'), 'submit');
  assert.deepEqual(t.seen.map((s) => s[1]), [false, true, false]);
  const rec = t.snapshot().recorded.join('\n');
  assert.match(rec, /form sent to https:\/\/formspree\.example/); assert.match(rec, /form blocked/);
});

test('snapshot: 80 elementos como máximo, sin invisibles ni ocultos, contraseñas tapadas, dentro de 20 KB', () => {
  const many = Array.from({ length: 120 }, (_, i) => `<button>Botón ${i}</button>`).join('');
  const t = boot(`<button data-hidden>Invisible</button><input type="hidden" name="h" value="x"><input type="password" id="p" value="secreto"><input type="text" placeholder="Nombre">${many}<p>${'x'.repeat(5000)}</p>`);
  const s = t.snapshot();
  assert.equal(s.elements.length, 80);
  assert.ok(!s.elements.some((e) => /Invisible/.test(e.text)));
  const pwd = s.elements.find((e) => e.type === 'password');
  assert.equal(pwd.value, '(hidden)'); assert.ok(!JSON.stringify(s).includes('secreto'));
  assert.ok(s.elements.some((e) => e.label === 'Nombre'));
  assert.ok(s.text.length <= 3000);
  assert.ok(JSON.stringify(s).length <= 20 * 1024);
  assert.deepEqual([s.path, s.title, s.viewport], ['/index.html', 'Tienda Juul', '1024x768']);
  assert.ok(t.w.document.querySelector('[data-wyrd-ref]'));
});

test('act: ref inexistente → ok:false; clic, escribir y elegir funcionan; algo que tapa se avisa', async () => {
  const t = boot('<button id="b">Comprar</button><input id="i" type="text"><select id="s"><option value="a">Plata</option><option value="b">Oro</option></select><button id="c">Tapado</button>');
  let clicks = 0; t.w.document.getElementById('b').addEventListener('click', () => { clicks++; });
  let inputs = 0; t.w.document.getElementById('i').addEventListener('input', () => { inputs++; });
  const refs = Object.fromEntries(t.snapshot().elements.map((e) => [e.tag === 'button' ? e.text : e.tag, e.ref]));
  const miss = await t.act({ kind: 'click', ref: 999 });
  assert.equal(miss.ok, false); assert.match(miss.note, /not found/);
  t.w.__top = t.w.document.getElementById('b');
  assert.equal((await t.act({ kind: 'click', ref: refs.Comprar })).ok, true); assert.equal(clicks, 1);
  const typed = await t.act({ kind: 'type', ref: refs.input, text: 'Prueba Wyrd' });
  assert.equal(typed.ok, true); assert.equal(t.w.document.getElementById('i').value, 'Prueba Wyrd'); assert.equal(inputs, 1);
  assert.equal((await t.act({ kind: 'select', ref: refs.select, value: 'Oro' })).ok, true);
  assert.equal(t.w.document.getElementById('s').value, 'b');
  assert.equal((await t.act({ kind: 'select', ref: refs.select, value: 'Platino' })).ok, false);
  t.w.__top = t.w.document.body;   // algo distinto lo tapa
  const covered = await t.act({ kind: 'click', ref: refs.Tapado });
  assert.deepEqual([covered.ok, covered.note], [false, 'something covers the element']);
  assert.equal((await t.act({ kind: 'wait', ms: 10 })).ok, true);
});

test('los mensajes que no vienen de parent se ignoran', () => {
  const t = boot('<button>x</button>');
  t.w.dispatchEvent(new t.w.MessageEvent('message', { data: { wyrd: 'snapshot', id: 'z' }, source: null }));
  assert.equal(t.out.filter((m) => m.wyrd === 'snapshot-result').length, 0);
});

test('measure: desborde de la página, texto cortado, dos textos encimados y letra diminuta', async () => {
  const t = boot('<h1 data-box="10,10,300,40">Título enorme</h1><p data-box="20,30,300,40">Texto encimado</p><div id="c" data-box="10,200,100,20">Texto largo que se sale de su caja</div><small data-box="10,300,100,20" style="font-size:9px">Letra chica</small><p data-box="10,400,100,20">Normal</p>');
  const D = t.w.document;
  Object.defineProperty(D.documentElement, 'scrollWidth', { value: 2000, configurable: true });
  Object.defineProperty(D.getElementById('c'), 'scrollWidth', { value: 400, configurable: true });
  Object.defineProperty(D.getElementById('c'), 'clientWidth', { value: 100, configurable: true });
  const r = await t.act({ type: 'measure' });
  assert.equal(r.ok, true);
  const L = JSON.parse(JSON.stringify(r.layout));   // viene de otro «mundo» (jsdom): se copia para comparar
  assert.equal(L.viewport, '1024x768');
  assert.equal(L.pageOverflowX, true);
  assert.deepEqual(L.clipped, ['Texto largo que se sale de su caja']);
  assert.deepEqual(L.overlaps, [['Título enorme', 'Texto encimado']]);
  assert.deepEqual(L.tiny, ['Letra chica (9px)']);
  assert.equal(L.truncated, false);
});

test('measure: una página limpia no reporta nada, y con más de 400 elementos dice truncated', async () => {
  const clean = boot('<p data-box="10,10,100,20">Uno</p><p data-box="10,100,100,20">Dos</p>');
  const L = JSON.parse(JSON.stringify((await clean.act({ kind: 'measure' })).layout));
  assert.deepEqual([L.pageOverflowX, L.clipped, L.overlaps, L.tiny, L.truncated], [false, [], [], [], false]);
  const many = boot(Array.from({ length: 450 }, (_, i) => `<p data-box="10,${i * 30},100,20">T${i}</p>`).join(''));
  assert.equal((await many.act({ kind: 'measure' })).layout.truncated, true);
});
