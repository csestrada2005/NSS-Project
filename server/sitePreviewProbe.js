// Sonda de la vista previa (B3). SOLO la inserta server/sitePreview.js en las respuestas HTML del host de vista previa, y solo con
// STATIC_EDIT_CHECKS=1. Publicar lee de la base y del almacén (server/staticPublish.js), nunca pasa por aquí: la sonda jamás llega al sitio publicado.
// Qué hace: junta errores del sitio (máx. 10, 300 caracteres cada uno) y se los manda al estudio con postMessage; y corre pruebas simples
// que el estudio le pide (sin eval: solo querySelector). No usa cookies ni almacenamiento y traga sus propios errores.
export const PROBE_MARK = 'data-wyrd-probe';

export const PROBE_SCRIPT = String.raw`(function () { try {
  var errs = [], timer = 0;
  function send() { clearTimeout(timer); timer = setTimeout(function () { try { parent.postMessage({ wyrd: 'preview-report', errors: errs.slice() }, '*'); } catch (e) {} }, 50); }
  function add(m) { try { m = String(m).slice(0, 300); if (errs.length >= 10 || errs.indexOf(m) > -1) return; errs.push(m); send(); } catch (e) {} }
  window.addEventListener('error', function (e) { try {
    var t = e.target;
    if (t && t !== window && t.tagName) { if (/^(IMG|SCRIPT|LINK)$/.test(t.tagName)) add('Resource failed to load: ' + t.tagName.toLowerCase() + ' ' + (t.src || t.href || '')); }
    else add('Error: ' + (e.message || '') + (e.filename ? ' (' + String(e.filename).split('/').pop() + ':' + e.lineno + ')' : ''));
  } catch (x) {} }, true);
  window.addEventListener('unhandledrejection', function (e) { try { add('Unhandled promise rejection: ' + ((e.reason && e.reason.message) || e.reason)); } catch (x) {} });
  var ce = console.error;
  console.error = function () { try { add('console.error: ' + Array.prototype.slice.call(arguments).map(String).join(' ')); } catch (x) {} return ce.apply(console, arguments); };
  window.addEventListener('load', send);

  function pick(sel) { try { return document.querySelector(sel); } catch (e) { return null; } }
  function visible(el) {
    var r = el.getBoundingClientRect();
    if (!(r.width > 0 && r.height > 0)) return false;
    var s = getComputedStyle(el);
    return s.display !== 'none' && s.visibility !== 'hidden' && parseFloat(s.opacity) > 0;
  }
  function clickable(el) {
    if (!visible(el)) return false;
    try { el.scrollIntoView({ block: 'center', inline: 'center' }); } catch (e) {}
    var r = el.getBoundingClientRect();
    var top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!top && (top === el || el.contains(top));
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
  window.addEventListener('message', function (e) { try {
    var d = e.data;
    if (e.source !== parent || !d || d.wyrd !== 'run-checks' || !Array.isArray(d.checks)) return;
    run(d.checks.slice(0, 5)).then(function (results) { try { parent.postMessage({ wyrd: 'check-results', id: d.id, results: results }, '*'); } catch (x) {} });
  } catch (x) {} });
} catch (e) {} })();`;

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
