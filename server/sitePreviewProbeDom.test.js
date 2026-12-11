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
    if (box) { const [left, top, width, height] = box.split(',').map(Number); return { left, top, width, height, right: left + width, bottom: top + height }; }
    return { width: 100, height: 20, left: 10, top: 10, right: 110, bottom: 30 };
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

// ---- B4.2: cursor visible durante la prueba -------------------------------------------------------------------------------------------
const cursors = (t) => [...t.w.document.querySelectorAll('[data-wyrd-cursor]')];
const actTimed = async (t, action, id = 'c') => {
  const t0 = Date.now();
  t.send({ wyrd: 'act', id, action });
  while (!t.out.some((m) => m.wyrd === 'act-result' && m.id === id)) await sleep(20);
  return { r: t.out.find((m) => m.wyrd === 'act-result' && m.id === id), ms: Date.now() - t0 };
};

test('el cursor nace con test-start (centro de la ventana, fijo, sin puntero) y desaparece del todo con test-end', () => {
  const t = boot('<button id="b" data-box="100,200,60,40">Comprar</button>');
  assert.equal(cursors(t).length, 0);   // fuera de una prueba no hay rastro
  t.send({ wyrd: 'test-start' });
  const c = cursors(t);
  assert.equal(c.length, 1);
  assert.deepEqual([c[0].style.position, c[0].style.pointerEvents, c[0].style.zIndex], ['fixed', 'none', '2147483647']);
  assert.match(c[0].style.transform, /translate\(509px,\s?382px\)/);   // el centro de 1024x768, con la punta de la flecha en el centro
  const arrow = c[0].querySelector('svg path');
  assert.ok(arrow);
  assert.deepEqual([arrow.getAttribute('fill'), arrow.getAttribute('stroke')], ['#000', '#D62828']);   // flecha negra sólida con contorno rojo (pedido de Samuel)
  t.send({ wyrd: 'test-start' });   // un segundo test-start no duplica
  assert.equal(cursors(t).length, 1);
  t.send({ wyrd: 'test-end' });
  assert.equal(cursors(t).length, 0);
});

test('clic con cursor: se desliza al centro del elemento, hay pulso, el resultado llega después y todo se limpia', async () => {
  const t = boot('<button id="b" data-box="100,200,60,40">Comprar</button>');
  let clicks = 0; t.w.document.getElementById('b').addEventListener('click', () => { clicks++; });
  const ref = t.snapshot().elements[0].ref;
  t.send({ wyrd: 'test-start' });
  t.w.__top = t.w.document.getElementById('b');
  t.send({ wyrd: 'act', id: 'k', action: { kind: 'click', ref } });
  await sleep(60);
  assert.match(cursors(t)[0].style.transform, /translate\(127px,\s?218px\)/);   // centro (130,220)
  assert.equal(clicks, 0);   // todavía se está deslizando
  await sleep(760);          // ~820 ms: terminó de llegar (680 ms) y empieza el pulso
  assert.ok(cursors(t).length >= 2, 'hay un pulso');
  assert.equal(clicks, 0);
  while (!t.out.some((m) => m.id === 'k' && m.wyrd === 'act-result')) await sleep(20);
  assert.equal(clicks, 1); assert.equal(t.out.find((m) => m.id === 'k').ok, true);
  await sleep(350);
  assert.equal(cursors(t).length, 1);   // el pulso se retiró solo
  t.send({ wyrd: 'test-end' });
  assert.equal(cursors(t).length, 0);
});

test('el cursor no entra al snapshot ni a measure, y un elemento bajo él sigue saliendo clickable', async () => {
  const t = boot('<button id="b" data-box="100,200,60,40">Comprar</button><p data-box="10,10,100,20">Texto</p>');
  const D = t.w.document;
  // elementFromPoint de verdad ignora lo que tiene pointer-events:none; aquí se simula igual
  D.elementFromPoint = () => [...D.querySelectorAll('[data-wyrd-cursor], #b')].find((e) => e.style.pointerEvents !== 'none') ?? null;
  t.send({ wyrd: 'test-start' });
  const ref = t.snapshot().elements.find((e) => e.tag === 'button').ref;
  await actTimed(t, { kind: 'scroll', ref }, 's');   // el cursor queda justo encima del botón
  assert.match(cursors(t)[0].style.transform, /translate\(127px,\s?218px\)/);
  const s = t.snapshot('s2');
  assert.deepEqual([...s.elements.map((e) => e.tag)], ['button']);
  assert.equal(s.elements[0].clickable, true);
  assert.ok(!JSON.stringify(s).includes('svg') && !JSON.stringify(s).includes('wyrd-cursor'));
  const m = JSON.parse(JSON.stringify((await actTimed(t, { type: 'measure' }, 'm')).r.layout));
  assert.deepEqual([m.overlaps, m.clipped, m.tiny, m.pageOverflowX], [[], [], [], false]);
  const ok = await actTimed(t, { kind: 'click', ref }, 'k');   // con el cursor encima, el clic no se considera tapado
  assert.equal(ok.r.ok, true);
});

test('reduced-motion: el cursor salta sin animación y no se espera (ni transición ni pulso)', async () => {
  const mk = () => boot('<button id="b" data-box="100,200,60,40">Comprar</button>');
  const slow = mk(); const fast = mk();
  fast.w.matchMedia = () => ({ matches: true });
  for (const t of [slow, fast]) { t.send({ wyrd: 'test-start' }); t.w.__top = t.w.document.getElementById('b'); }
  const refS = slow.snapshot().elements[0].ref, refF = fast.snapshot().elements[0].ref;
  const a = await actTimed(slow, { kind: 'click', ref: refS });
  const b = await actTimed(fast, { kind: 'click', ref: refF });
  assert.ok(a.ms >= 1000, 'con animación: 680 + 250 + 150 → ' + a.ms);
  assert.ok(b.ms < 400, 'sin animación solo el respiro de 150 ms → ' + b.ms);
  assert.equal(cursors(fast)[0].style.transition, 'none');
  assert.match(cursors(fast)[0].style.transform, /translate\(127px,\s?218px\)/);
});

test('si el elemento no está a la vista, primero se desplaza hasta él (centrado); si ya está a la vista, no', async () => {
  const t = boot('<button id="far" data-box="100,2000,60,40">Lejos</button><button id="near" data-box="100,200,60,40">Cerca</button>');
  const D = t.w.document; const calls = [];
  for (const id of ['far', 'near']) D.getElementById(id).scrollIntoView = (o) => { calls.push([id, o && o.block]); };
  const refs = Object.fromEntries(t.snapshot().elements.map((e) => [e.text, e.ref]));
  t.send({ wyrd: 'test-start' });
  t.w.__top = null;
  D.elementFromPoint = (x, y) => D.getElementById(y > 1000 ? 'far' : 'near');
  await actTimed(t, { kind: 'click', ref: refs.Cerca }, 'n');
  assert.deepEqual(calls, []);
  await actTimed(t, { kind: 'click', ref: refs.Lejos }, 'f');
  assert.deepEqual(calls[0], ['far', 'center']);
});

test('Ctrl+Espacio dentro del marco avisa al estudio (chat-hotkey); otras teclas no', () => {
  const { w, out } = boot('<p>hola</p>');
  const key = (init) => { const e = new w.KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }); w.document.body.dispatchEvent(e); return e; };
  key({ code: 'Space' });
  key({ code: 'KeyK', ctrlKey: true });
  assert.equal(out.filter((m) => m.wyrd === 'chat-hotkey').length, 0);
  const e = key({ code: 'Space', ctrlKey: true });
  assert.equal(out.filter((m) => m.wyrd === 'chat-hotkey').length, 1);
  assert.equal(e.defaultPrevented, true);
});

test('CM3 measure: una ventana fija encima del texto de la página no cuenta como «se encima»; dentro de la ventana sí', async () => {
  const t = boot('<h1 data-box="10,10,300,40">Tu tienda en línea</h1><div style="position:fixed"><label data-box="20,20,300,40">Tienda completa</label><span data-box="25,25,300,40">Encimado adentro</span></div>');
  const L = JSON.parse(JSON.stringify((await t.act({ type: 'measure' })).layout));
  assert.deepEqual(L.overlaps, [['Tienda completa', 'Encimado adentro']]);
});
