// Sonda de la vista previa (B3 + B4). SOLO la inserta server/sitePreview.js en las respuestas HTML del host de vista previa.
// Publicar lee de la base y del almacén (server/staticPublish.js), nunca pasa por aquí: la sonda jamás llega al sitio publicado.
// B3: junta errores del sitio (máx. 10, 300 caracteres cada uno) y corre pruebas simples (sin eval: solo querySelector).
// B4: «modo prueba» (el estudio usa el sitio paso a paso): describe la pantalla (snapshot) y ejecuta acciones (act). SOLO en modo prueba se
// anotan y cancelan las salidas del sitio (ventanas, enlaces externos, avisos); fuera de él la vista previa se comporta exactamente como siempre
// (los envíos se instalan al empezar la prueba y se quitan al terminar). Todo mensaje se acepta solo si viene de parent. No usa cookies ni
// almacenamiento y traga sus propios errores.
// B4.2: en modo prueba la sonda dibuja un cursor (flecha SVG en línea, data-wyrd-cursor) que se desliza al elemento antes de actuar; nace con
// test-start y se elimina del todo con test-end. Es position:fixed y pointer-events:none, y queda fuera del snapshot y de measure.
import { createHash } from 'node:crypto';

export const PROBE_MARK = 'data-wyrd-probe';

export const PROBE_SCRIPT = String.raw`(function () { try {
  var errs = [], timer = 0;
  function post(m) { try { parent.postMessage(m, '*'); } catch (e) {} }
  function send() { clearTimeout(timer); timer = setTimeout(function () { post({ wyrd: 'preview-report', errors: errs.slice() }); }, 50); }
  function add(m) { try { m = String(m).slice(0, 300); if (errs.length >= 10 || errs.indexOf(m) > -1) return; errs.push(m); send(); } catch (e) {} }
  window.addEventListener('error', function (e) { try {
    var t = e.target;
    if (t && t !== window && t.tagName) { if (/^(IMG|SCRIPT|LINK)$/.test(t.tagName)) add('Resource failed to load: ' + t.tagName.toLowerCase() + ' ' + (t.src || t.href || '')); }
    else add('Error: ' + (e.message || '') + (e.filename ? ' (' + String(e.filename).split('/').pop() + ':' + e.lineno + ')' : ''));
  } catch (x) {} }, true);
  window.addEventListener('unhandledrejection', function (e) { try { add('Unhandled promise rejection: ' + ((e.reason && e.reason.message) || e.reason)); } catch (x) {} });
  var ce = console.error;
  console.error = function () { try { add('console.error: ' + Array.prototype.slice.call(arguments).map(String).join(' ')); } catch (x) {} return ce.apply(console, arguments); };
  window.addEventListener('load', function () { send(); post({ wyrd: 'probe-ready', path: location.pathname }); });
  // Con el foco dentro del marco, el Ctrl+Espacio del estudio no llega a su ventana: se le avisa.
  document.addEventListener('keydown', function (e) { if (e.ctrlKey && e.code === 'Space') { e.preventDefault(); post({ wyrd: 'chat-hotkey' }); } }, true);

  function pick(sel) { try { return document.querySelector(sel); } catch (e) { return null; } }
  function visible(el) {
    var r = el.getBoundingClientRect();
    if (!(r.width > 0 && r.height > 0)) return false;
    var s = getComputedStyle(el), o = s.opacity;
    return s.display !== 'none' && s.visibility !== 'hidden' && (o === '' || parseFloat(o) > 0);
  }
  function covered(el) {   // ¿algo distinto lo tapa en su centro? Fuera de la pantalla no se puede saber: no cuenta como tapado.
    var r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return false;
    var top = document.elementFromPoint(x, y);
    return !(top && (top === el || el.contains(top)));
  }
  function clickable(el) {
    if (!visible(el)) return false;
    try { el.scrollIntoView({ block: 'center', inline: 'center' }); } catch (e) {}
    return !covered(el);
  }
  var TESTS = {
    click: function (el) { if (!el) return false; el.click(); return true; },
    expectExists: function (el) { return !!el; },
    expectVisible: function (el) { return !!el && visible(el); },
    expectHidden: function (el) { return !el || !visible(el); },
    expectClickable: function (el) { return !!el && clickable(el); }
  };
  function wait(c, deadline) {
    return new Promise(function (resolve) {
      (function tick() {
        var ok = false;
        try { ok = !!TESTS[c.type](pick(c.selector)); } catch (e) {}
        if (ok || Date.now() >= deadline) resolve(ok); else setTimeout(tick, 50);
      })();
    });
  }
  function run(checks) {
    var total = Date.now() + 8000, out = [], i = 0;
    return new Promise(function (resolve) {
      (function next() {
        if (i >= checks.length) return resolve(out);
        var c = checks[i++];
        if (!c || typeof c.selector !== 'string' || !TESTS.hasOwnProperty(c.type)) { out.push({ type: String(c && c.type), selector: String(c && c.selector), ok: false }); return next(); }
        var now = Date.now();
        if (now >= total) { out.push({ type: c.type, selector: c.selector, ok: false }); return next(); }
        wait(c, Math.min(now + 1500, total)).then(function (ok) { out.push({ type: c.type, selector: c.selector.slice(0, 200), ok: ok }); next(); });
      })();
    });
  }

  // ---- B4: modo prueba -------------------------------------------------------------------------------------------------------------
  var testing = false, rec = [], undo = null, extSubmits = 0, refSeq = 0;
  function note(m) { try { if (rec.length < 30) rec.push(String(m).slice(0, 300)); } catch (e) {} }
  function external(u) {
    try {
      var a = new URL(u, location.href);
      if (/^(mailto|tel|sms|whatsapp):$/.test(a.protocol)) return true;
      return /^https?:$/.test(a.protocol) && a.host !== location.host;
    } catch (e) { return false; }
  }
  function onLink(e) { try {
    var a = e.target && e.target.closest && e.target.closest('a[href]');
    if (!a || !(a.target === '_blank' || external(a.href))) return;
    e.preventDefault();
    setTimeout(function () { note('link ' + a.href + (a.target === '_blank' ? ' (new tab)' : '')); }, 0);   // después de los manejadores del sitio, que pueden poner el href
  } catch (x) {} }
  function onSubmit(e) { try {
    var f = e.target;
    if (!f || !f.getAttribute || !f.getAttribute('action') || !external(f.action)) return;
    if (++extSubmits > 1) { e.preventDefault(); note('form blocked (second external send): ' + f.action); } else note('form sent to ' + f.action);
  } catch (x) {} }
  function startTest() {
    if (testing) return;
    testing = true; rec = []; extSubmits = 0;
    var wo = window.open, al = window.alert, co = window.confirm, pr = window.prompt;
    window.open = function (u) { note('window.open ' + u); return null; };
    window.alert = function (m) { note('alert: ' + m); };
    window.confirm = function (m) { note('confirm: ' + m + ' (accepted)'); return true; };
    window.prompt = function (m) { note('prompt: ' + m + ' (answered empty)'); return ''; };
    document.addEventListener('click', onLink, true);
    document.addEventListener('submit', onSubmit, true);
    try { cursor = mkCursor(); } catch (e) { cursor = null; }
    undo = function () {
      window.open = wo; window.alert = al; window.confirm = co; window.prompt = pr;
      document.removeEventListener('click', onLink, true); document.removeEventListener('submit', onSubmit, true);
    };
  }
  // ---- B4.2: cursor visible --------------------------------------------------------------------------------------------------------
  var cursor = null, rings = [], cx = 0, cy = 0;
  function reduced() { try { return !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; } }
  function mkCursor() {
    cx = innerWidth / 2; cy = innerHeight / 2;
    var c = document.createElement('div');
    c.setAttribute('data-wyrd-cursor', '');
    c.setAttribute('aria-hidden', 'true');
    c.style.cssText = 'position:fixed;left:0;top:0;width:24px;height:24px;margin:0;padding:0;pointer-events:none;z-index:2147483647;will-change:transform;transform:translate(' + (cx - 3) + 'px,' + (cy - 2) + 'px)';
    c.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24" style="display:block;overflow:visible"><path d="M3 2 L3 19 L7.5 14.8 L10.8 22 L14 20.6 L10.7 13.6 L17 13.6 Z" fill="#000" stroke="#D62828" stroke-width="1.8" stroke-linejoin="round"/></svg>';
    (document.documentElement || document.body).appendChild(c);
    return c;
  }
  function place(x, y) {
    if (!cursor) return;
    cx = x; cy = y;
    cursor.style.transition = reduced() ? 'none' : 'transform 650ms cubic-bezier(.45,.05,.2,1)';
    cursor.style.transform = 'translate(' + (x - 3) + 'px,' + (y - 2) + 'px)';
  }
  function pulse() {   // un círculo que crece y se desvanece (~250 ms)
    if (!cursor || reduced()) return;
    var r = document.createElement('div');
    r.setAttribute('data-wyrd-cursor', '');
    r.style.cssText = 'position:fixed;left:' + (cx - 14) + 'px;top:' + (cy - 14) + 'px;width:28px;height:28px;box-sizing:border-box;border:2px solid #D62828;border-radius:50%;margin:0;padding:0;pointer-events:none;z-index:2147483647;opacity:.9;transform:scale(.3);transition:transform 250ms ease-out,opacity 250ms ease-out';
    (document.documentElement || document.body).appendChild(r);
    rings.push(r);
    setTimeout(function () { r.style.transform = 'scale(1.6)'; r.style.opacity = '0'; }, 20);
    setTimeout(function () { if (r.parentNode) r.parentNode.removeChild(r); }, 300);
  }
  // Lleva el cursor al centro del elemento (primero se desplaza hasta él si no está a la vista) y llama a cb cuando llegó.
  function glide(el, force, cb) {
    var r = el.getBoundingClientRect();
    var inView = r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth;
    if (force || !inView) { try { el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' }); } catch (e) { try { el.scrollIntoView(); } catch (x) {} } }
    if (!cursor) return cb();
    r = el.getBoundingClientRect();
    place(r.left + r.width / 2, r.top + r.height / 2);
    setTimeout(cb, reduced() ? 0 : 680);
  }
  function dropCursor() {
    var all = [cursor].concat(rings);
    for (var i = 0; i < all.length; i++) if (all[i] && all[i].parentNode) all[i].parentNode.removeChild(all[i]);
    cursor = null; rings = [];
  }
  function endTest() { if (!testing) return; testing = false; try { undo(); } catch (e) {} undo = null; dropCursor(); }

  var SEL = 'a,button,input,select,textarea,summary,[role=button],[onclick],[tabindex]';
  function squash(s, n) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n); }
  function refOf(el) { var r = el.getAttribute('data-wyrd-ref'); if (!r) { r = String(++refSeq); el.setAttribute('data-wyrd-ref', r); } return Number(r); }
  function labelOf(el) {
    var l = el.getAttribute('aria-label') || el.getAttribute('placeholder') || '';
    if (!l && el.id) { var lb = pick('label[for="' + String(el.id).replace(/"/g, '') + '"]'); if (lb) l = lb.innerText; }
    return squash(l || el.getAttribute('name'), 80);
  }
  function labelText(el, type) {   // lo que el elemento dice; un campo o una lista NO dicen su valor ni sus opciones (contraseñas incluidas)
    if (el.tagName === 'SELECT' || el.tagName === 'TEXTAREA') return '';
    if (el.tagName === 'INPUT') return /^(button|submit|reset)$/.test(type) ? squash(el.value, 80) : '';
    return squash(el.innerText, 80);
  }
  function snap() {
    var els = [], all = document.querySelectorAll(SEL);
    for (var i = 0; i < all.length && els.length < 80; i++) {
      var el = all[i], type = (el.getAttribute('type') || '').toLowerCase();
      if (type === 'hidden' || !visible(el) || (el.closest && el.closest('[data-wyrd-cursor]'))) continue;
      var pwd = type === 'password';
      els.push({
        ref: refOf(el), tag: el.tagName.toLowerCase(), text: labelText(el, type), label: labelOf(el), type: type,
        value: pwd ? (el.value ? '(hidden)' : '') : squash(el.value, 80), clickable: !covered(el),
        disabled: el.disabled === true || el.getAttribute('aria-disabled') === 'true', href: el.tagName === 'A' ? String(el.href || '').slice(0, 200) : ''
      });
    }
    var s = {
      path: location.pathname, title: squash(document.title, 120), viewport: innerWidth + 'x' + innerHeight, elements: els,
      text: String(document.body ? document.body.innerText : '').replace(/\n{3,}/g, '\n\n').slice(0, 3000), recorded: rec.slice(), errors: errs.slice()
    };
    while (els.length > 10 && JSON.stringify(s).length > 19000) els.pop();   // el servidor acepta hasta 20 KB
    return s;
  }
  // measure: ¿hay texto desbordado, cortado, encimado o diminuto? Máx. 400 elementos y 300 ms; si se corta, truncated:true.
  // CM3: la capa de un texto = su ancestro fijo/pegado más cercano (ventana emergente, barra). Textos de capas distintas no se comparan.
  function layer(el) { for (var p = el; p && p.nodeType === 1 && p !== document.body; p = p.parentElement) { var ps = getComputedStyle(p).position; if (ps === 'fixed' || ps === 'sticky') return p; } return null; }
  function ownText(el) { var t = '';for (var c = el.firstChild; c; c = c.nextSibling) if (c.nodeType === 3) t += c.nodeValue; return squash(t, 200); }
  function measure() {
    var t0 = Date.now(), truncated = false, clipped = [], tiny = [], overlaps = [], boxes = [];
    var all = document.body ? document.body.querySelectorAll('*') : [], n = all.length;
    if (n > 400) { n = 400; truncated = true; }
    for (var i = 0; i < n; i++) {
      if (Date.now() - t0 > 300) { truncated = true; break; }
      var el = all[i];
      if (/^(SCRIPT|STYLE|NOSCRIPT|SVG|PATH|BR|HR|HEAD|META|LINK)$/i.test(el.tagName) || !visible(el) || (el.closest && el.closest('[data-wyrd-cursor]'))) continue;
      var own = ownText(el), cs = getComputedStyle(el);
      if (own) {
        if (parseFloat(cs.fontSize) < 11 && tiny.length < 15) tiny.push(squash(own, 60) + ' (' + cs.fontSize + ')');
        boxes.push({ el: el, r: el.getBoundingClientRect(), t: squash(own, 60), L: layer(el) });
      }
      if (clipped.length < 15 && squash(el.innerText, 1)) {
        var side = el.scrollWidth > el.clientWidth + 1, tall = el.scrollHeight > el.clientHeight + 1 && cs.overflow !== 'visible' && cs.overflowY !== 'visible';
        if (side || tall) clipped.push(squash(el.innerText, 60));
      }
    }
    for (var a = 0; a < boxes.length && overlaps.length < 15; a++) {
      if (Date.now() - t0 > 300) { truncated = true; break; }
      for (var b = a + 1; b < boxes.length && overlaps.length < 15; b++) {
        var A = boxes[a], B = boxes[b];
        if (A.el.contains(B.el) || B.el.contains(A.el) || A.L !== B.L) continue;   // CM3: una ventana o barra fija encima de la página no «se encima»
        var w = Math.min(A.r.left + A.r.width, B.r.left + B.r.width) - Math.max(A.r.left, B.r.left);
        var h = Math.min(A.r.top + A.r.height, B.r.top + B.r.height) - Math.max(A.r.top, B.r.top);
        if (w <= 0 || h <= 0) continue;
        var small = Math.min(A.r.width * A.r.height, B.r.width * B.r.height);
        if (small > 0 && (w * h) / small > 0.2) overlaps.push([A.t, B.t]);
      }
    }
    return {
      viewport: innerWidth + 'x' + innerHeight, pageOverflowX: document.documentElement.scrollWidth > innerWidth + 1,
      clipped: clipped, overlaps: overlaps, tiny: tiny, truncated: truncated
    };
  }
  function act(a, done) {
    var k = a && (a.kind || a.type);
    if (k === 'measure') { var lay = measure(); return setTimeout(function () { done(true, 'measured', lay); }, 0); }
    function ok(n) { setTimeout(function () { done(true, n); }, 150); }   // respiro para que el sitio reaccione antes de describirlo
    if (k === 'wait') { var ms = Math.max(0, Math.min(2000, Number(a.ms) || 0)); return setTimeout(function () { done(true, 'waited ' + ms + ' ms'); }, ms); }
    var el = pick('[data-wyrd-ref="' + Number(a && a.ref) + '"]');
    if (!el) return done(false, 'element ' + (a && a.ref) + ' not found on this page');
    if (k === 'scroll') return glide(el, true, function () { ok('scrolled'); });
    if (!visible(el)) return done(false, 'element is not visible');
    if (el.disabled === true) return done(false, 'element is disabled');
    if (k === 'click') {
      var inV = (function () { var r = el.getBoundingClientRect(); return r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth; })();
      if (!inV) { try { el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' }); } catch (e) { try { el.scrollIntoView(); } catch (x) {} } }
      if (covered(el)) return done(false, 'something covers the element');
      return glide(el, false, function () { pulse(); setTimeout(function () { el.click(); ok('clicked'); }, cursor && !reduced() ? 250 : 0); });
    }
    if (k === 'type') {
      if (!/^(INPUT|TEXTAREA)$/.test(el.tagName) || /^(checkbox|radio|button|submit|file)$/i.test(el.type)) return done(false, 'element is not a text field');
      return glide(el, false, function () {   // el cursor se queda sobre el campo mientras se pone el texto
        el.focus(); el.value = String(a.text == null ? '' : a.text).slice(0, 200);
        el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
        ok('typed');
      });
    }
    if (k === 'select') {
      if (el.tagName !== 'SELECT') return done(false, 'element is not a select');
      var v = String(a.value == null ? '' : a.value), found = null;
      for (var j = 0; j < el.options.length; j++) if (el.options[j].value === v || squash(el.options[j].text, 80) === v) { found = el.options[j]; break; }
      if (!found) return done(false, 'option not found');
      return glide(el, false, function () {
        el.value = found.value;
        el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
        ok('selected');
      });
    }
    if (k === 'press') {
      var key = a.key;
      if (key !== 'Enter' && key !== 'Escape' && key !== 'Tab') return done(false, 'unsupported key');
      return glide(el, false, function () {
        try { el.focus(); } catch (e) {}
        el.dispatchEvent(new KeyboardEvent('keydown', { key: key, bubbles: true })); el.dispatchEvent(new KeyboardEvent('keyup', { key: key, bubbles: true }));
        if (key === 'Enter') {
          if (el.tagName === 'INPUT' && el.form) { if (el.form.requestSubmit) el.form.requestSubmit(); else el.form.submit(); }
          else if (/^(BUTTON|A|SUMMARY)$/.test(el.tagName)) el.click();
        }
        ok('pressed ' + key);
      });
    }
    return done(false, 'unknown action');
  }

  // E2a: revisión de acomodo. Hasta 10 hallazgos; máx. 400 elementos y 300 ms. Solo mide: no cambia nada de la página.
  function rgba(s) { var m = /^rgba?\(([^)]+)\)$/.exec(String(s).trim()); if (!m) return null; var p = m[1].split(/[ ,\/]+/).filter(Boolean).map(parseFloat); if (p.length < 3 || p.some(isNaN)) return null; return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; }
  function lum(c) { function f(v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); } return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); }
  function solidBg(el) {   // color liso detrás del texto; null si hay imagen, degradado o transparencia parcial
    for (var n = el, i = 0; n && n.nodeType === 1 && i < 12; n = n.parentNode, i++) {
      var cs = getComputedStyle(n);
      if (cs.backgroundImage && cs.backgroundImage !== 'none') return null;
      var c = rgba(cs.backgroundColor);
      if (!c) return null;
      if (c.a >= 1) return c;
      if (c.a > 0) return null;
    }
    return { r: 255, g: 255, b: 255, a: 1 };
  }
  function clippedByParent(el) { for (var n = el.parentNode, i = 0; n && n.nodeType === 1 && i < 8; n = n.parentNode, i++) { var o = getComputedStyle(n).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden' || o === 'clip') return true; } return false; }
  function lintNow() {
    var t0 = Date.now(), out = [], boxes = [], seen = {};
    function add(type, el, text, measure) {
      if (out.length >= 10) return;
      var k = type + '|' + el.tagName + '|' + text; if (seen[k]) return; seen[k] = 1;
      out.push({ type: type, tag: el.tagName.toLowerCase(), text: squash(text, 60), selector: shortSel(el), measure: squash(measure, 60) });
    }
    if (document.documentElement.scrollWidth > innerWidth + 1) add('pageOverflow', document.documentElement, '', document.documentElement.scrollWidth + ' > ' + innerWidth);
    var all = document.body ? document.body.querySelectorAll('*') : [], n = Math.min(all.length, 400);
    for (var i = 0; i < n && out.length < 10; i++) {
      if (Date.now() - t0 > 300) break;
      var el = all[i];
      if (/^(SCRIPT|STYLE|NOSCRIPT|PATH|BR|HR|HEAD|META|LINK)$/i.test(el.tagName) || (el.closest && el.closest('[data-wyrd-cursor]')) || !visible(el)) continue;
      var r = el.getBoundingClientRect(), cs = getComputedStyle(el), own = ownText(el);
      if (el.tagName === 'IMG') {
        var nm = squash(el.getAttribute('alt') || String(el.currentSrc || el.src || '').split('/').pop(), 60);
        if (el.complete && el.naturalWidth === 0 && (el.currentSrc || el.src)) add('brokenImage', el, nm, 'no carga');
        else if (el.naturalWidth > 0 && r.width >= 40 && !/\.svg(\?|$)/i.test(el.currentSrc || el.src) && r.width > el.naturalWidth * 1.15) add('blurry', el, nm, Math.round(r.width) + ' vs ' + el.naturalWidth);
      }
      if (!own && el.tagName !== 'IMG') continue;
      var label = own || el.getAttribute('alt') || '';
      if ((r.right > innerWidth + 1 || r.left < -1) && cs.position !== 'fixed' && !clippedByParent(el)) add('offscreen', el, label, Math.round(r.left) + '..' + Math.round(r.right) + ' / ' + innerWidth);
      if (!own) continue;
      boxes.push({ el: el, r: r, t: label, L: layer(el) });
      var hid = cs.overflowX === 'hidden' || cs.overflowX === 'clip' || cs.overflowY === 'hidden' || cs.overflowY === 'clip';
      if (hid && cs.textOverflow !== 'ellipsis' && el.clientHeight > 0 && (el.scrollWidth > el.clientWidth + 2 || el.scrollHeight > el.clientHeight + 2)) add('clipped', el, label, el.scrollWidth + 'x' + el.scrollHeight + ' in ' + el.clientWidth + 'x' + el.clientHeight);
      var fg = rgba(cs.color), bg = fg && fg.a >= 1 ? solidBg(el) : null;
      if (fg && bg && parseFloat(cs.opacity) >= 1) { var L1 = lum(fg), L2 = lum(bg), ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05); if (ratio < 3) add('contrast', el, label, ratio.toFixed(1) + ':1'); }
    }
    for (var a = 0; a < boxes.length && out.length < 10; a++) {
      if (Date.now() - t0 > 300) break;
      for (var b = a + 1; b < boxes.length && out.length < 10; b++) {
        var A = boxes[a], B = boxes[b];
        if (A.el.contains(B.el) || B.el.contains(A.el) || A.L !== B.L) continue;   // CM3: una ventana o barra fija encima de la página no «se encima»
        var w = Math.min(A.r.right, B.r.right) - Math.max(A.r.left, B.r.left), h = Math.min(A.r.bottom, B.r.bottom) - Math.max(A.r.top, B.r.top);
        if (w <= 0 || h <= 0) continue;
        var small = Math.min(A.r.width * A.r.height, B.r.width * B.r.height);
        if (small > 0 && (w * h) / small > 0.2) add('overlap', A.el, A.t + ' / ' + B.t, Math.round((w * h) / small * 100) + '%');
      }
    }
    return out;
  }
  function lint(id) {   // espera a que cargue (máx. 3 s) para no confundir una imagen sin terminar con una rota
    var done = false;
    function go() { if (done) return; done = true; var f = []; try { f = lintNow(); } catch (e) {} post({ wyrd: 'lint-result', id: id, width: innerWidth, findings: f }); }
    if (document.readyState === 'complete') return setTimeout(go, 100);
    window.addEventListener('load', function () { setTimeout(go, 100); }); setTimeout(go, 3000);
  }

  // E1: modo señalar. Los clics se atrapan en captura (el sitio no los recibe) y el elegido se manda al estudio. Nunca el valor de un campo.
  var picking = false, hl = null, hot = null;
  function shortSel(el) {
    var parts = [];
    for (var n = el; n && n.nodeType === 1 && parts.length < 3 && n !== document.body; n = n.parentNode) {
      var s = n.tagName.toLowerCase();
      if (n.id && /^[A-Za-z][\w-]*$/.test(n.id)) { parts.unshift(s + '#' + n.id); break; }
      var i = 1;
      for (var q = n.previousElementSibling; q; q = q.previousElementSibling) if (q.tagName === n.tagName) i++;
      parts.unshift(s + ':nth-of-type(' + i + ')');
    }
    return parts.join('>').slice(0, 160);
  }
  function pickInfo(el) {
    var tag = el.tagName.toLowerCase(), field = /^(input|textarea|select)$/.test(tag), c = el.cloneNode(true);
    var inner = c.querySelectorAll ? c.querySelectorAll('input,textarea,select') : [];
    var all = [c].concat(Array.prototype.slice.call(inner));
    for (var i = 0; i < all.length; i++) { if (all[i].removeAttribute) all[i].removeAttribute('value'); if (all[i].tagName === 'TEXTAREA') all[i].textContent = ''; }
    var r = el.getBoundingClientRect(), cls = [];
    String(el.getAttribute('class') || '').split(/\s+/).forEach(function (k) { if (k && cls.length < 6) cls.push(k.slice(0, 40)); });
    return {
      tag: tag, id: squash(el.id, 60), classes: cls, text: field ? labelOf(el) : (squash(ownText(el), 120) || squash(el.innerText, 120)),
      path: location.pathname, selector: shortSel(el), html: String(c.outerHTML || '').slice(0, 300),
      box: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }
    };
  }
  function pickMove(e) {
    var el = e.target;
    if (!el || el.nodeType !== 1 || (el.closest && el.closest('[data-wyrd-cursor]')) || el === document.documentElement || el === document.body) return;
    hot = el;
    if (!hl) {
      hl = document.createElement('div'); hl.setAttribute('data-wyrd-cursor', '');
      hl.style.cssText = 'position:fixed;box-sizing:border-box;border:2px solid #D62828;background:rgba(214,40,40,.12);margin:0;padding:0;pointer-events:none;z-index:2147483647';
      (document.documentElement || document.body).appendChild(hl);
    }
    var r = el.getBoundingClientRect();
    hl.style.left = r.left + 'px'; hl.style.top = r.top + 'px'; hl.style.width = r.width + 'px'; hl.style.height = r.height + 'px';
  }
  function pickBlock(e) { e.preventDefault(); e.stopImmediatePropagation(); }
  function pickClick(e) {
    pickBlock(e);
    var el = e.target;
    if (!el || el.nodeType !== 1 || (el.closest && el.closest('[data-wyrd-cursor]'))) return;
    post({ wyrd: 'select-result', target: pickInfo(el) });
  }
  function pickKey(e) { if (e.key === 'Escape') { pickEnd(); post({ wyrd: 'select-end' }); } }
  var PICK_BLOCK = ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'submit', 'dblclick', 'contextmenu'];
  function pickStart() {
    if (picking) return; picking = true;
    document.addEventListener('mouseover', pickMove, true); document.addEventListener('touchstart', pickMove, true);
    document.addEventListener('click', pickClick, true); document.addEventListener('keydown', pickKey, true);
    PICK_BLOCK.forEach(function (n) { document.addEventListener(n, pickBlock, true); });
  }
  function pickEnd() {
    if (!picking) return; picking = false;
    document.removeEventListener('mouseover', pickMove, true); document.removeEventListener('touchstart', pickMove, true);
    document.removeEventListener('click', pickClick, true); document.removeEventListener('keydown', pickKey, true);
    PICK_BLOCK.forEach(function (n) { document.removeEventListener(n, pickBlock, true); });
    if (hl && hl.parentNode) hl.parentNode.removeChild(hl);
    hl = null; hot = null;
  }

  window.addEventListener('message', function (e) { try {
    var d = e.data;
    if (e.source !== parent || !d || typeof d !== 'object') return;
    if (d.wyrd === 'lint') return lint(String(d.id).slice(0, 64));
    if (d.wyrd === 'select-start') return pickStart();
    if (d.wyrd === 'select-end') return pickEnd();
    if (d.wyrd === 'run-checks' && Array.isArray(d.checks)) {
      run(d.checks.slice(0, 5)).then(function (results) { post({ wyrd: 'check-results', id: d.id, results: results }); });
    } else if (d.wyrd === 'test-start') startTest();
    else if (d.wyrd === 'test-end') endTest();
    else if (d.wyrd === 'snapshot') post({ wyrd: 'snapshot-result', id: d.id, snapshot: snap() });
    else if (d.wyrd === 'act') {
      try { act(d.action, function (ok, n, layout) { post({ wyrd: 'act-result', id: d.id, ok: ok, note: squash(n, 200), layout: layout }); }); }
      catch (x) { post({ wyrd: 'act-result', id: d.id, ok: false, note: squash(x && x.message, 200) }); }
    }
  } catch (x) {} });
} catch (e) {} })();`;

/** Huella corta de la sonda: va en la etiqueta de caché de la página para que un navegador con la sonda vieja no reciba un 304 tras un despliegue. */
export const PROBE_VERSION = createHash('sha1').update(PROBE_SCRIPT).digest('hex').slice(0, 8);

/** Inserta la sonda UNA vez al inicio de <head> (o tras <html>, o tras el doctype, o al principio). No toca nada que no sea HTML. */
export function injectProbe(html) {
  if (typeof html !== 'string' || html.includes(PROBE_MARK)) return html;
  const tag = `<script ${PROBE_MARK}>${PROBE_SCRIPT}</script>`;
  for (const re of [/<head\b[^>]*>/i, /<html\b[^>]*>/i, /<!doctype[^>]*>/i]) {
    const m = re.exec(html);
    if (m) return html.slice(0, m.index + m[0].length) + tag + html.slice(m.index + m[0].length);
  }
  return tag + html;
}
