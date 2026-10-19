/**
 * Revisión visual (bloque O-A, 2026-10-15). El revisor de código lee la receta;
 * esto mira el pastel: Wyrd abre copias INVISIBLES de la vista previa (laptop
 * 1366×768 y celular 390×844) en el navegador de quien genera, y un script que
 * corre DENTRO de cada copia mide la página ya pintada y avisa con postMessage.
 * La vista previa es un iframe sandbox sin allow-same-origin: desde fuera no se
 * puede leer su DOM, por eso se mide desde dentro.
 *
 * Modo medición (window.__WYRD_MEASURE__, puesto ANTES del bundle): sin
 * transiciones ni animaciones CSS, framer-motion salta sus animaciones (shim de
 * motion-utils en el compilador), sin la intro del kit, imágenes sin carga
 * diferida, y en el celular las consultas de puntero responden como en un
 * teléfono (pointer: coarse). Los mensajes de la copia (errores, rutas) no
 * llegan al Studio: sólo el resultado de la medición.
 *
 * Cada hallazgo trae el data-oid (archivo + elemento, lo estampa el compilador)
 * del elemento del SITIO más cercano: si el elemento vive en un kit o en una
 * primitiva de la plantilla, se sube hasta el código del sitio que lo usa.
 */

export const MEASURE_VIEWPORTS = {
  laptop: { width: 1366, height: 768, label: 'laptop 1366×768', mobile: false },
  mobile: { width: 390, height: 844, label: 'celular 390×844', mobile: true },
};

/** Tipos que se reparan solos (V-A). El contraste sólo se reporta. */
export const REPAIRABLE = ['first-screen', 'header-overlap', 'overflow-x', 'text-clipped', 'text-overlap', 'text-on-media', 'broken-image', 'grid-gap', 'page-crash'];

/**
 * Lo que corre DENTRO de la copia. Autocontenida: se inyecta con toString(),
 * así que no puede usar nada de fuera de la función.
 */
function wyrdMeasure() {
  var M = window.__WYRD_MEASURE__;
  if (!M || M.started) return;
  M.started = true;
  var vw = window.innerWidth;
  var vh = window.innerHeight;
  var findings = [];
  var seen = {};
  var stats = { steps: 0, textBlocks: 0, hidden: 0, hiddenSample: [], photoTexts: 0, contrastChecked: 0, mediaRewritten: 0 };
  var IGNORE_SLUG = /^src\/kits\/firma\/(Cursor|Grain|Intro)(:|$)/;
  var OWNED_ELSEWHERE = /^src\/(kits|components\/ui)\//;
  var MEDIA_SLUG = /^src\/kits\/escena\/(ProductIllustration|DeviceFrame)(:|$)/;

  function send(type, payload) { M.parent.postMessage({ type: type, id: M.id, payload: payload }, '*'); }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function frames() {
    return Promise.race([
      new Promise(function (r) { requestAnimationFrame(function () { requestAnimationFrame(r); }); }),
      sleep(120),
    ]);
  }
  function settle() { return frames().then(function () { return sleep(60); }); }

  function slugOf(oid) { return oid ? oid.slice(0, oid.lastIndexOf(':')) : ''; }
  function oidOf(el) { var o = el && el.closest ? el.closest('[data-oid]') : null; return o ? o.getAttribute('data-oid') : null; }
  /** Elemento del SITIO más cercano: sube por fuera de kits y primitivas de la plantilla. */
  function ownerOf(el) {
    var cur = el;
    while (cur && cur !== document.body) {
      var oid = cur.getAttribute && cur.getAttribute('data-oid');
      if (oid && !OWNED_ELSEWHERE.test(slugOf(oid))) return oid;
      cur = cur.parentElement;
    }
    return null;
  }
  function ignored(el) {
    for (var cur = el; cur && cur !== document.body; cur = cur.parentElement) {
      if (cur.getAttribute) {
        if (cur.getAttribute('aria-hidden') === 'true') return true;
        // Paneles inactivos a propósito: pestañas, acordeones, carruseles, modales.
        if (cur.hasAttribute('hidden') || cur.hasAttribute('inert')) return true;
        var st = cur.getAttribute('data-state');
        if (st === 'inactive' || st === 'closed') return true;
        var oid = cur.getAttribute('data-oid');
        if (oid && IGNORE_SLUG.test(oid)) return true;
      }
    }
    return false;
  }
  function opacityOf(el) {
    var o = 1;
    for (var cur = el; cur && cur.nodeType === 1; cur = cur.parentElement) {
      var cs = getComputedStyle(cur);
      if (cs.display === 'none' || cs.visibility === 'hidden') return 0;
      o *= parseFloat(cs.opacity || '1');
      if (o < 0.05) return 0;
    }
    return o;
  }
  function inter(a, b) {
    var w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
    var h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    return w > 0 && h > 0 ? w * h : 0;
  }
  function area(r) { return Math.max(0, r.width) * Math.max(0, r.height); }
  function short(t) { t = String(t || '').replace(/\s+/g, ' ').trim(); return t.length > 60 ? t.slice(0, 57) + '…' : t; }
  /** Pieza de kit donde nace el hallazgo ('escena/ScrollScenes'), o null. */
  function kitOf(el) {
    var oid = oidOf(el);
    var slug = slugOf(oid || '');
    return /^src\/kits\//.test(slug) ? slug.slice('src/kits/'.length) : null;
  }
  function add(f) {
    // Un menú sin fondo es UN hallazgo, pase por debajo el texto que pase.
    var key = f.kind === 'header-overlap' ? f.kind + '|' + (f.owner || '')
      : f.kind + '|' + (f.owner || '') + '|' + (f.other || '') + '|' + (f.text || '');
    if (seen[key]) { seen[key].count++; return; }
    f.vp = M.vp;
    f.count = 1;
    seen[key] = f;
    findings.push(f);
  }

  /** Bloques de texto: elementos con texto propio, con la caja real del texto (Range). */
  function textBlocks() {
    var map = new Map();
    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    var n;
    while ((n = walker.nextNode())) {
      if (!/\S/.test(n.nodeValue)) continue;
      var el = n.parentElement;
      if (!el || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|OPTION)$/.test(el.tagName)) continue;
      var range = document.createRange();
      range.selectNodeContents(n);
      var r = range.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      var b = map.get(el);
      if (!b) { b = { el: el, rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom }, text: '' }; map.set(el, b); }
      else {
        b.rect.left = Math.min(b.rect.left, r.left); b.rect.top = Math.min(b.rect.top, r.top);
        b.rect.right = Math.max(b.rect.right, r.right); b.rect.bottom = Math.max(b.rect.bottom, r.bottom);
      }
      b.text += ' ' + n.nodeValue;
    }
    var out = [];
    map.forEach(function (b) {
      b.rect.width = b.rect.right - b.rect.left;
      b.rect.height = b.rect.bottom - b.rect.top;
      if (ignored(b.el)) return;
      if (opacityOf(b.el) === 0) { stats.hidden++; if (stats.hiddenSample.length < 12 && stats.hiddenSample.indexOf(short(b.text)) === -1) stats.hiddenSample.push(short(b.text)); return; }
      var cs = getComputedStyle(b.el);
      b.fs = parseFloat(cs.fontSize) || 16;
      var lh = cs.lineHeight === 'normal' ? b.fs * 1.2 : parseFloat(cs.lineHeight) || b.fs * 1.2;
      // La caja del texto incluye el aire de la fuente: con interlineado apretado
      // (titulares a .9) dos líneas vecinas se "tocan" sin encimarse de verdad.
      var inset = Math.max(0, (b.fs * 1.15 - lh) / 2);
      b.core = { left: b.rect.left, right: b.rect.right, top: b.rect.top + inset, bottom: Math.max(b.rect.top + inset + 1, b.rect.bottom - inset) };
      b.core.width = b.core.right - b.core.left;
      b.core.height = b.core.bottom - b.core.top;
      out.push(b);
    });
    return out;
  }
  function inViewport(r) { return r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw; }

  function findHeader() {
    var best = null;
    var all = document.body.querySelectorAll('header, nav, div, section');
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      var cs = getComputedStyle(el);
      if (cs.position !== 'fixed' && cs.position !== 'sticky') continue;
      var r = el.getBoundingClientRect();
      if (r.top > 1 || r.width < vw * 0.8 || r.height < 24 || r.height > vh * 0.3) continue;
      if (ignored(el)) continue;
      if (!best || area(r) > area(best.getBoundingClientRect())) best = el;
    }
    return best;
  }
  function solidBehind(el) {
    var r = el.getBoundingClientRect();
    var nodes = [el].concat(Array.prototype.slice.call(el.querySelectorAll('*')));
    for (var i = 0; i < nodes.length; i++) {
      var cs = getComputedStyle(nodes[i]);
      var nr = nodes[i].getBoundingClientRect();
      if (area(nr) < area(r) * 0.85) continue;
      if ((cs.backdropFilter && cs.backdropFilter !== 'none') || (cs.webkitBackdropFilter && cs.webkitBackdropFilter !== 'none')) return true;
      var m = /rgba?\(([^)]+)\)/.exec(cs.backgroundColor);
      if (m) { var p = m[1].split(','); var a = p.length > 3 ? parseFloat(p[3]) : 1; if (a >= 0.6) return true; }
      if (cs.backgroundImage && cs.backgroundImage !== 'none') return true;
    }
    return false;
  }
  function isMedia(el) {
    if (/^(IMG|VIDEO|CANVAS)$/.test(el.tagName)) return true;
    if (el.tagName === 'svg' || el.tagName === 'SVG') { var r = el.getBoundingClientRect(); return r.width >= 64 && r.height >= 64; }
    var oid = el.getAttribute('data-oid');
    if (oid && MEDIA_SLUG.test(oid)) {
      var p = el.parentElement && el.parentElement.closest('[data-oid]');
      return !(p && MEDIA_SLUG.test(p.getAttribute('data-oid')) && slugOf(p.getAttribute('data-oid')) === slugOf(oid));
    }
    return false;
  }
  /** ¿La foto es el fondo de su caja? (absoluta y del tamaño de su contenedor posicionado). */
  function isBackdrop(el, r) {
    if (area(r) >= vw * vh * 0.45) return true;
    for (var cur = el; cur && cur !== document.body; cur = cur.parentElement) {
      var cr = cur.getBoundingClientRect();
      if (Math.abs(cr.width - r.width) > 2 || Math.abs(cr.height - r.height) > 2) break;
      if (getComputedStyle(cur).position === 'absolute') return true;
    }
    return false;
  }
  function mediaBoxes(includeBackdrops) {
    var out = [];
    var all = document.body.querySelectorAll('img, video, canvas, svg, [data-oid^="src/kits/escena/ProductIllustration"], [data-oid^="src/kits/escena/DeviceFrame"]');
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (!isMedia(el) || ignored(el) || opacityOf(el) === 0) continue;
      var r = el.getBoundingClientRect();
      if (!inViewport(r)) continue;
      // Fondo (foto a pantalla completa o que llena su caja): el texto encima es a propósito.
      if (!includeBackdrops && isBackdrop(el, r)) continue;
      out.push({ el: el, rect: r });
    }
    return out;
  }

  // ---- Contraste (sólo reporte) ----
  function parseColor(s) {
    var m = /rgba?\(([^)]+)\)/.exec(s || '');
    if (!m) return null;
    var p = m[1].split(/[ ,/]+/).filter(Boolean).map(parseFloat);
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  }
  function lum(c) {
    var ch = [c.r, c.g, c.b].map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  }
  function backgroundOf(el, rect, media) {
    for (var i = 0; i < media.length; i++) {
      if (!media[i].el.contains(el) && inter(media[i].rect, rect) > area(rect) * 0.3) return 'image';
    }
    var stack = [];
    for (var cur = el; cur && cur.nodeType === 1; cur = cur.parentElement) {
      var cs = getComputedStyle(cur);
      if (cs.backgroundImage && cs.backgroundImage !== 'none') return 'image';
      var c = parseColor(cs.backgroundColor);
      if (c && c.a > 0) { stack.push(c); if (c.a >= 0.95) break; }
    }
    var base = { r: 255, g: 255, b: 255, a: 1 };
    for (var j = stack.length - 1; j >= 0; j--) {
      var t = stack[j];
      base = { r: t.r * t.a + base.r * (1 - t.a), g: t.g * t.a + base.g * (1 - t.a), b: t.b * t.a + base.b * (1 - t.a), a: 1 };
    }
    return base;
  }
  function checkContrast(b, media) {
    var bg = backgroundOf(b.el, b.rect, media);
    if (bg === 'image') { stats.photoTexts++; return; }
    var cs = getComputedStyle(b.el);
    var fg = parseColor(cs.color);
    if (!fg) return;
    var op = opacityOf(b.el);
    var a = fg.a * op;
    var c = { r: fg.r * a + bg.r * (1 - a), g: fg.g * a + bg.g * (1 - a), b: fg.b * a + bg.b * (1 - a) };
    var l1 = lum(c), l2 = lum(bg);
    var ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    var size = parseFloat(cs.fontSize);
    var large = size >= 24 || (size >= 18.66 && parseInt(cs.fontWeight, 10) >= 700);
    stats.contrastChecked++;
    if (ratio < (large ? 3 : 4.5)) {
      add({ kind: 'contrast', owner: ownerOf(b.el), oid: oidOf(b.el), kit: kitOf(b.el), text: short(b.text), detail: { ratio: Math.round(ratio * 100) / 100, need: large ? 3 : 4.5 } });
    }
  }

  // ---- Una posición de scroll ----
  function measureHere(y, header) {
    stats.steps++;
    var blocks = textBlocks().filter(function (b) { return inViewport(b.rect); });
    stats.textBlocks += blocks.length;
    var media = mediaBoxes(false);
    var behind = mediaBoxes(true);

    // Menú encimado: textos que pasan por debajo de un menú sin fondo.
    if (header && y > 0) {
      var hr = header.getBoundingClientRect();
      if (!solidBehind(header)) {
        for (var i = 0; i < blocks.length; i++) {
          var b = blocks[i];
          if (header.contains(b.el)) continue;
          if (inter(b.core, hr) > area(b.core) * 0.3) {
            add({ kind: 'header-overlap', owner: ownerOf(header), oid: oidOf(header), kit: kitOf(header), other: ownerOf(b.el), text: short(b.text), detail: { headerHeight: Math.round(hr.height) } });
            break;
          }
        }
      }
    }

    // Texto sobre texto y texto sobre un medio (teléfono, ilustración, foto que no es fondo).
    var free = blocks.filter(function (b) { return !(header && header.contains(b.el)); });
    for (var a = 0; a < free.length; a++) {
      for (var c = a + 1; c < free.length; c++) {
        var A = free[a], B = free[c];
        if (A.el.contains(B.el) || B.el.contains(A.el)) continue;
        var small = Math.min(area(A.core), area(B.core));
        if (small < 100) continue;
        if (inter(A.core, B.core) > small * 0.25) {
          add({ kind: 'text-overlap', owner: ownerOf(A.el), oid: oidOf(A.el), kit: kitOf(A.el) && kitOf(B.el) ? kitOf(A.el) : null, other: ownerOf(B.el), text: short(A.text), detail: { otherText: short(B.text) } });
        }
      }
      for (var m = 0; m < media.length; m++) {
        var md = media[m];
        if (md.el.contains(free[a].el)) continue;
        if (inter(free[a].core, md.rect) > area(free[a].core) * 0.25) {
          add({ kind: 'text-on-media', owner: ownerOf(free[a].el), oid: oidOf(free[a].el), kit: kitOf(free[a].el) && kitOf(md.el) ? kitOf(free[a].el) : null, other: ownerOf(md.el), text: short(free[a].text), detail: { media: md.el.tagName.toLowerCase() } });
        }
      }
    }

    // Texto cortado por un contenedor que recorta (overflow hidden/clip), incluido el escenario de una película.
    for (var t = 0; t < blocks.length; t++) {
      var bl = blocks[t];
      var cs = getComputedStyle(bl.el);
      if (cs.textOverflow === 'ellipsis' || (cs.webkitLineClamp && cs.webkitLineClamp !== 'none')) continue;
      var own = cs.display === 'inline' ? bl.core : bl.el.getBoundingClientRect();
      var tol = Math.max(4, bl.fs * 0.2);
      for (var anc = bl.el.parentElement; anc && anc !== document.body && anc !== document.documentElement; anc = anc.parentElement) {
        var as = getComputedStyle(anc);
        var clipX = as.overflowX === 'hidden' || as.overflowX === 'clip';
        var clipY = as.overflowY === 'hidden' || as.overflowY === 'clip';
        if (!clipX && !clipY) continue;
        if (anc.scrollWidth > anc.clientWidth * 1.8) break; // cinta (marquee): recorta a propósito
        var ar = anc.getBoundingClientRect();
        if (ar.height < 2 || ar.width < 2) break; // contenedor colapsado (acordeón cerrado)
        // Entero fuera HACIA UN LADO: diapositiva de carrusel (a propósito). Entero
        // fuera hacia ABAJO en una caja abierta sí es texto perdido (el título
        // de una escena que no cabe en el escenario).
        if (inter(own, ar) < 1 && (own.right <= ar.left || own.left >= ar.right)) break;
        var outY = clipY ? Math.max(0, own.bottom - ar.bottom, ar.top - own.top) : 0;
        var outX = clipX ? Math.max(0, own.right - ar.right, ar.left - own.left) : 0;
        if (outY > tol || outX > tol) {
          var axisY = outY >= outX;
          add({ kind: 'text-clipped', owner: ownerOf(bl.el), oid: oidOf(bl.el), other: ownerOf(anc), kit: kitOf(bl.el) || kitOf(anc), text: short(bl.text),
            detail: { px: Math.round(Math.max(outY, outX)), axis: axisY ? 'y' : 'x', container: Math.round(axisY ? ar.height : ar.width), size: Math.round(axisY ? own.bottom - own.top : own.right - own.left) } });
        }
        break;
      }
      checkContrast(bl, behind);
    }
  }

  function firstScreen() {
    var hs = document.body.querySelectorAll('h1, h2');
    for (var i = 0; i < hs.length; i++) {
      var h = hs[i];
      if (ignored(h) || opacityOf(h) === 0) continue;
      var r = h.getBoundingClientRect();
      if (r.width < 2 || r.top > vh * 2) continue;
      if (r.bottom > vh + 2) {
        add({ kind: 'first-screen', owner: ownerOf(h), oid: oidOf(h), kit: kitOf(h), text: short(h.textContent), detail: { px: Math.round(r.bottom - vh), what: 'headline', viewport: vh } });
      }
      break;
    }
    var header = findHeader();
    var btns = document.body.querySelectorAll('a, button');
    for (var j = 0; j < btns.length; j++) {
      var bt = btns[j];
      if (header && header.contains(bt)) continue;
      if (ignored(bt) || opacityOf(bt) === 0) continue;
      var br = bt.getBoundingClientRect();
      if (br.width < 2) continue;
      if (br.top > vh * 1.5) break;
      var bg = parseColor(getComputedStyle(bt).backgroundColor);
      if (!bg || bg.a < 0.5) continue;
      if (br.bottom > vh + 2) {
        add({ kind: 'first-screen', owner: ownerOf(bt), oid: oidOf(bt), kit: kitOf(bt), text: short(bt.textContent), detail: { px: Math.round(br.bottom - vh), what: 'action', viewport: vh } });
      }
      break;
    }
  }

  function overflowX() {
    if (document.documentElement.scrollWidth <= vw + 1) return;
    var best = null, bestOut = 0;
    var all = document.body.querySelectorAll('*');
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      var r = el.getBoundingClientRect();
      var out = Math.max(r.right - vw, -r.left);
      if (out <= 1) continue;
      var cs = getComputedStyle(el);
      if (cs.position === 'fixed') continue;
      var clipped = false;
      for (var anc = el.parentElement; anc && anc !== document.body; anc = anc.parentElement) {
        var ox = getComputedStyle(anc).overflowX;
        if (ox !== 'visible') { clipped = true; break; }
      }
      if (clipped) continue;
      // El culpable: el que más se sale; entre iguales, el más profundo.
      if (out > bestOut + 0.5 || (best && Math.abs(out - bestOut) <= 0.5 && best.contains(el))) { best = el; bestOut = out; }
    }
    if (best) {
      add({ kind: 'overflow-x', owner: ownerOf(best), oid: oidOf(best), kit: kitOf(best), text: short(best.textContent), detail: { px: Math.round(bestOut), width: Math.round(best.getBoundingClientRect().width), viewport: vw } });
    }
  }

  function eagerImages() {
    var imgs = document.images;
    for (var i = 0; i < imgs.length; i++) if (imgs[i].loading === 'lazy') imgs[i].loading = 'eager';
  }
  function imagesLoaded(ms) {
    var pending = Array.prototype.filter.call(document.images, function (im) { return im.getAttribute('src') && !im.complete; });
    if (!pending.length) return Promise.resolve();
    return Promise.race([
      Promise.all(pending.map(function (im) { return new Promise(function (r) { im.addEventListener('load', r, { once: true }); im.addEventListener('error', r, { once: true }); }); })),
      sleep(ms),
    ]);
  }
  function brokenImages() {
    var imgs = document.images;
    for (var i = 0; i < imgs.length; i++) {
      var im = imgs[i];
      if (!im.getAttribute('src') || ignored(im)) continue;
      if (im.complete && im.naturalWidth === 0) add({ kind: 'broken-image', owner: ownerOf(im), oid: oidOf(im), kit: kitOf(im), text: short(im.getAttribute('alt') || ''), detail: { src: String(im.currentSrc || im.src).slice(0, 160) } });
    }
  }

  /**
   * Rejillas de TARJETAS con huecos (2026-10-18, bloque GALERÍA): una celda
   * vacía dentro de la rejilla, o una tarjeta con fondo/borde, alta y sin foto,
   * cuyo contenido ocupa menos de la mitad. Sólo cuenta un contenedor en rejilla
   * con 3+ hijos que sean cajas con fondo, borde o foto propios: el aire
   * intencional (columnas asimétricas, una cita grande) no es una tarjeta.
   */
  function cardInfo(el) {
    var cs = getComputedStyle(el);
    var bg = cs.backgroundColor || '';
    var hasBg = bg !== 'transparent' && !/^rgba\([^)]*,\s*0(\.0+)?\)$/.test(bg);
    var hasBorder = parseFloat(cs.borderTopWidth) > 0 || parseFloat(cs.borderLeftWidth) > 0;
    var hasMedia = !!el.querySelector('img, picture, video');
    return { card: hasBg || hasBorder || hasMedia, boxed: hasBg || hasBorder, media: hasMedia };
  }
  function uniq(list) {
    var out = [];
    list.forEach(function (v) { if (!out.some(function (o) { return Math.abs(o - v) <= 2; })) out.push(v); });
    return out.sort(function (a, b) { return a - b; });
  }
  function gridGaps() {
    var all = document.querySelectorAll('body *');
    for (var i = 0; i < all.length; i++) {
      var g = all[i];
      if (ignored(g)) continue;
      var display = getComputedStyle(g).display;
      if (display !== 'grid' && display !== 'inline-grid') continue;
      var kids = Array.prototype.filter.call(g.children, function (c) {
        var r = c.getBoundingClientRect();
        return r.width > 40 && r.height > 40 && getComputedStyle(c).display !== 'none';
      });
      if (kids.length < 3) continue;
      var info = kids.map(cardInfo);
      if (info.some(function (x) { return !x.card; })) continue;
      var rects = kids.map(function (c) { return c.getBoundingClientRect(); });
      var xs = uniq(rects.map(function (r) { return Math.round(r.left); }));
      var ys = uniq(rects.map(function (r) { return Math.round(r.top); }));
      if (xs.length < 2) continue; // una sola columna (celular apilado): no hay huecos posibles
      var holes = 0;
      ys.forEach(function (y) {
        xs.forEach(function (x) {
          var px = x + 8, py = y + 8;
          var covered = rects.some(function (r) { return px >= r.left - 1 && px <= r.right + 1 && py >= r.top - 1 && py <= r.bottom + 1; });
          if (!covered) holes++;
        });
      });
      if (holes > 0) {
        add({ kind: 'grid-gap', owner: ownerOf(g), oid: oidOf(g), kit: kitOf(g), text: short(kids[0].textContent), detail: { what: 'hole', holes: holes, cols: xs.length, cards: kids.length } });
      }
      kids.forEach(function (kid, k) {
        if (!info[k].boxed || info[k].media) return;
        var r = rects[k];
        if (r.height < 280) return;
        var top = Infinity, bottom = -Infinity;
        Array.prototype.forEach.call(kid.querySelectorAll('*'), function (d) {
          if (d.children.length > 0 && !d.textContent.trim()) return;
          var dr = d.getBoundingClientRect();
          if (dr.width === 0 || dr.height === 0 || dr.height >= r.height - 2) return;
          top = Math.min(top, dr.top);
          bottom = Math.max(bottom, dr.bottom);
        });
        if (bottom <= top) return;
        var used = (bottom - top) / r.height;
        if (used < 0.5) add({ kind: 'grid-gap', owner: ownerOf(kid), oid: oidOf(kid), kit: kitOf(kid), text: short(kid.textContent), detail: { what: 'empty', used: Math.round(used * 100), height: Math.round(r.height) } });
      });
    }
  }

  /**
   * Bloque D (2026-10-18, Samuel): una página caída nunca es "0 hallazgos". Caída =
   * el error boundary pintó su pantalla de error, o #root quedó sin nada visible.
   * El error y la cadena de componentes van a la reparación (Wyrd ubica el archivo).
   */
  function pageCrash() {
    var crashes = window.__WYRD_CRASH__ || [];
    var boundary = crashes.filter(function (c) { return c.source === 'boundary'; });
    var root = document.getElementById('root');
    var empty = !root || (!String(root.innerText || '').trim() && !root.querySelector('img, svg, video, canvas, iframe'));
    if (boundary.length === 0 && !empty) return;
    // El aviso del boundary trae la cadena de componentes; si no, la pila del error (también nombra componentes).
    var first = boundary.filter(function (c) { return c.componentStack; })[0] || boundary[0] || crashes[0] || { message: '', componentStack: '' };
    var withStack = crashes.filter(function (c) { return c.stack; })[0];
    add({
      kind: 'page-crash', owner: null, oid: null, kit: null, text: short(first.message || 'pantalla vacía'),
      detail: {
        message: String(first.message || '').slice(0, 300),
        componentStack: String(first.componentStack || (withStack ? withStack.stack : '') || '').slice(0, 1500),
        empty: empty && boundary.length === 0,
        errors: crashes.slice(0, 3).map(function (c) { return String(c.message || '').slice(0, 160); }),
      },
    });
  }

  /** D2: errores que NO tumbaron la página (efectos, promesas): sólo para medir, no se reparan. */
  function uncaught() {
    if (findings.some(function (f) { return f.kind === 'page-crash'; })) return [];
    return (window.__WYRD_CRASH__ || []).filter(function (c) { return c.source !== 'boundary'; })
      .slice(0, 3).map(function (c) { return String(c.message || '').slice(0, 160); });
  }

  /** En la copia de celular: @media (pointer|any-pointer|hover|any-hover) como en un teléfono. */
  function phoneMedia() {
    if (!M.mobile) return;
    var TRUE = '(min-width: 0px)';
    var FALSE = '(max-width: -1px)';
    var swap = function (text) {
      return text.replace(/\(\s*(any-)?(pointer|hover)\s*:\s*([a-z]+)\s*\)/gi, function (m, any, feat, val) {
        var v = val.toLowerCase();
        var on = feat.toLowerCase() === 'pointer' ? v === 'coarse' : v === 'none';
        return on ? TRUE : FALSE;
      });
    };
    var walk = function (rules) {
      for (var i = 0; i < rules.length; i++) {
        var r = rules[i];
        if (r.media && /pointer|hover/i.test(r.media.mediaText)) {
          try { r.media.mediaText = swap(r.media.mediaText); stats.mediaRewritten++; } catch (e) { /* regla de solo lectura */ }
        }
        if (r.cssRules) walk(r.cssRules);
      }
    };
    for (var s = 0; s < document.styleSheets.length; s++) {
      var rules = null;
      try { rules = document.styleSheets[s].cssRules; } catch (e) { continue; } // hoja de otro origen (fuentes)
      if (rules) walk(rules);
    }
  }

  async function run() {
    var t0 = Date.now();
    // La app montada (hasta 10 s), fuentes listas e imágenes cargadas.
    for (var w = 0; w < 100; w++) { var root = document.getElementById('root'); if (root && root.childElementCount) break; await sleep(100); }
    try { await Promise.race([document.fonts.ready, sleep(5000)]); } catch (e) { /* sin API de fuentes */ }
    eagerImages();
    await imagesLoaded(5000);
    phoneMedia();
    window.scrollTo(0, 0);
    await settle();
    await settle();
    // D2: en las otras páginas sólo se mira si se cayó (y qué errores hubo sin caerse).
    if (M.crashOnly) {
      pageCrash();
      send('wyrd-measure-result', { findings: findings, stats: stats, uncaught: uncaught(), ms: Date.now() - t0 });
      return;
    }

    firstScreen();
    overflowX();
    var header = findHeader();
    var max = Math.max(0, document.documentElement.scrollHeight - vh);
    var step = Math.round(vh * 0.8);
    for (var y = 0, k = 0; k < 80; k++) {
      window.scrollTo(0, y);
      await settle();
      phoneMedia(); // Tailwind agrega reglas al aparecer clases nuevas
      measureHere(window.scrollY, header);
      if (y >= max) break;
      y = Math.min(max, y + step);
      max = Math.max(0, document.documentElement.scrollHeight - vh);
    }
    eagerImages();
    await imagesLoaded(3000);
    brokenImages();
    gridGaps();
    pageCrash();
    window.scrollTo(0, 0);
    send('wyrd-measure-result', { findings: findings, stats: stats, uncaught: uncaught(), ms: Date.now() - t0, viewport: { width: vw, height: vh } });
  }
  run().catch(function (e) { send('wyrd-measure-result', { error: String(e && e.message || e), findings: findings, stats: stats }); });
}

/** Lo que va PRIMERO en el <head> de la copia (antes del bundle). */
export function measureHead(vp, id, route = null) {
  const v = MEASURE_VIEWPORTS[vp];
  const flag = JSON.stringify({ vp, id, mobile: v.mobile, route, crashOnly: !!route });
  return '<script>(function(){' +
    `var M=${flag};` +
    // D2 (2026-10-19): otra página del sitio = la copia arranca en esa ruta (el router del preview la lee).
    (route ? `window.__WYRD_INITIAL_PATH__=${JSON.stringify(route)};` : '') +
    // Sólo sale el resultado de la medición: errores y rutas de la copia no llegan al Studio.
    'M.parent=window.parent;window.__WYRD_MEASURE__=M;' +
    // Bloque D (2026-10-18): el aviso de la página caída (error boundary), los errores
    // y los rechazos sin manejar se GUARDAN para la medición (antes se perdían: "0 hallazgos").
    'window.__WYRD_CRASH__=[];' +
    'try{window.parent={postMessage:function(d){if(d&&d.type==="preview-runtime-error"){window.__WYRD_CRASH__.push({message:String(d.message||""),componentStack:String(d.componentStack||"").slice(0,1500),stack:String(d.stack||"").slice(0,1500),source:d.source==="error-boundary"?"boundary":"onerror"});}}};}catch(e){}' +
    'window.addEventListener("error",function(e){window.__WYRD_CRASH__.push({message:String(e&&e.message||""),stack:String(e&&e.error&&e.error.stack||"").slice(0,1500),source:"onerror"});});' +
    'window.addEventListener("unhandledrejection",function(e){var r=e&&e.reason;window.__WYRD_CRASH__.push({message:String(r&&r.message||r||""),source:"rejection"});});' +
    // Todo "a la vista" de inmediato: las entradas al hacer scroll (whileInView,
    // carga diferida) quedan en su estado final aunque la copia sea invisible.
    'function IO(cb){this.cb=cb;}IO.prototype.observe=function(el){var s=this;setTimeout(function(){var r=el.getBoundingClientRect();' +
    's.cb([{target:el,isIntersecting:true,intersectionRatio:1,boundingClientRect:r,intersectionRect:r,rootBounds:null,time:performance.now()}],s);},0);};' +
    'IO.prototype.unobserve=function(){};IO.prototype.disconnect=function(){};IO.prototype.takeRecords=function(){return[];};' +
    'window.IntersectionObserver=IO;' +
    (v.mobile
      ? 'var mm=window.matchMedia.bind(window);window.matchMedia=function(q){var f=/pointer:\\s*coarse/.test(q)||/hover:\\s*none/.test(q)?true:(/pointer:\\s*fine/.test(q)||/hover:\\s*hover/.test(q)?false:null);' +
        'if(f===null)return mm(q);return{matches:f,media:q,onchange:null,addListener:function(){},removeListener:function(){},addEventListener:function(){},removeEventListener:function(){},dispatchEvent:function(){return false;}};};'
      : '') +
    '})();</script>' +
    '<style>*,*::before,*::after{transition:none!important;animation:none!important}html{scroll-behavior:auto!important}' +
    '[data-oid^="src/kits/firma/Intro:"]{display:none!important}</style>';
}

/** Copia de la vista previa lista para medir. */
export function injectMeasure(html, vp, id, route = null) {
  const head = measureHead(vp, id, route);
  const script = `<script>(${wyrdMeasure.toString()})();</script>`;
  let out = String(html);
  out = /<head[^>]*>/i.test(out) ? out.replace(/<head[^>]*>/i, (m) => m + head) : head + out;
  out = /<\/body>/i.test(out) ? out.replace(/<\/body>(?![\s\S]*<\/body>)/i, () => `${script}</body>`) : out + script;
  return out;
}

/** data-oid → { path, line } con el mapa del compilador. */
export function locate(oid, oidMap, oidLines) {
  if (!oid) return null;
  const i = oid.lastIndexOf(':');
  const slug = oid.slice(0, i);
  const ordinal = Number(oid.slice(i + 1));
  const path = oidMap?.[slug];
  if (!path) return null;
  const line = oidLines?.[slug]?.[ordinal] ?? null;
  return { path, line };
}

const VP_EN = { laptop: 'On a 1366×768 laptop', mobile: 'On a 390×844 phone' };
const VP_ES = { laptop: 'En laptop', mobile: 'En celular' };

/** La medición en palabras: inglés para la reparación, español para la consola. */
export function describeFinding(f) {
  const d = f.detail ?? {};
  const t = f.text ? `"${f.text}"` : 'this element';
  const en = VP_EN[f.vp] ?? '';
  const es = VP_ES[f.vp] ?? '';
  switch (f.kind) {
    case 'first-screen':
      return {
        en: `${en}, the ${d.what === 'action' ? 'main call to action' : 'headline'} ${t} ends ${d.px}px below the first screen (${d.viewport}px tall): it is not visible without scrolling. Make the first screen fit: size the visual against the viewport (max-h-[55svh]) or reduce the spacing above it; do not change the text.`,
        es: `${es}: ${d.what === 'action' ? 'el botón principal' : 'el titular'} ${t} queda ${d.px} px debajo de la primera pantalla`,
      };
    case 'header-overlap':
      return {
        en: `${en}, when the page scrolls, content (e.g. ${t}) passes under the fixed header and shows through it: the header has no background. Give the header a background once the page scrolls (e.g. bg-[hsl(var(--brand-bg)/0.85)] with backdrop-blur), keeping the nav and the logo as they are.`,
        es: `${es}: al bajar, ${t} pasa por debajo del menú y se ve a través (el menú no tiene fondo)`,
      };
    case 'overflow-x':
      return {
        en: `${en}, this element is ${d.width}px wide and goes ${d.px}px past the ${d.viewport}px screen, so the whole page scrolls sideways. Make it fit the width (max-w-full, w-full, wrap or a smaller fixed size); never hide the problem with overflow-x-hidden on the body.`,
        es: `${es}: la página se mueve de lado; el culpable mide ${d.width} px y se sale ${d.px} px`,
      };
    case 'text-clipped':
      return {
        en: `${en}, the text ${t} is cut off: it goes ${d.px}px outside the container that clips it (overflow hidden${d.axis === 'y' ? `, ${d.container}px tall` : ''}). Make the text fit inside it (smaller visual, less padding or responsive size); do not remove the text.`,
        es: `${es}: el texto ${t} queda cortado ${d.px} px fuera de su caja`,
      };
    case 'text-overlap':
      return {
        en: `${en}, the text ${t} is drawn on top of another text ("${d.otherText}"). Separate them (stack them, add spacing or change the layout at this size) so neither covers the other.`,
        es: `${es}: el texto ${t} queda encima de "${d.otherText}"`,
      };
    case 'text-on-media':
      return {
        en: `${en}, the text ${t} sits on top of a ${d.media === 'img' ? 'photo' : 'visual (device / illustration)'} that is not a background, covering it. Move the text beside or below the visual at this size.`,
        es: `${es}: el texto ${t} queda encima de ${d.media === 'img' ? 'una foto' : 'un visual'}`,
      };
    case 'broken-image':
      return {
        en: `This image does not load (${d.src}). Replace it with another image listed in DESIGN.md (stock pool or client photos), keeping its alt and size.`,
        es: `imagen rota: ${d.src}`,
      };
    case 'page-crash':
      return d.empty
        ? {
          en: 'The page renders NOTHING (the root stays empty): something throws before the first paint or nothing is mounted. Find the cause in this file and fix it; keep the content.' + (d.errors?.length ? ' Errors: ' + d.errors.join(' | ') : ''),
          es: 'la página no pinta nada (pantalla en blanco)',
        }
        : {
          en: `The page CRASHES while rendering: "${d.message}". Components (innermost first): ${componentChain(d.componentStack).join(' > ') || 'unknown'}. ` +
            'Fix the cause in this file — usually a prop of the wrong type (e.g. an object passed where a string is expected), data that can be undefined, or a missing import. Keep the content and the layout.',
          es: `la página se cae: "${d.message}"${componentChain(d.componentStack).length ? ` (en ${componentChain(d.componentStack).slice(0, 3).join(' › ')})` : ''}`,
        };
    case 'grid-gap':
      return d.what === 'empty'
        ? {
          en: `${en}, the card ${t} is ${d.height}px tall but its content fills only ${d.used}% of it: a large empty box. Make the card fit its content (no fixed or stretched height, no 2-row span for a text-only card) or use <CardGrid> from @/kits/escena/CardGrid; do not add filler text.`,
          es: `${es}: la tarjeta ${t} queda casi vacía (su contenido ocupa ${d.used}%)`,
        }
        : {
          en: `${en}, this grid of ${d.cards} cards in ${d.cols} columns leaves ${d.holes} empty cell(s): a row does not close. Use <CardGrid> from @/kits/escena/CardGrid (cards with text) or <Gallery> from @/kits/escena/Gallery (photos only), or make every row close; never mix card sizes by hand.`,
          es: `${es}: la rejilla de ${d.cards} tarjetas deja ${d.holes} hueco(s)`,
        };
    case 'contrast':
      return { en: '', es: `${es}: contraste ${d.ratio}:1 en ${t} (mínimo ${d.need}:1)` };
    default:
      return { en: f.kind, es: f.kind };
  }
}

/**
 * Hallazgo grave: el contenido queda inaccesible. Texto cortado que ya no se
 * puede leer (le falta al menos un tercio) o el botón principal fuera de la
 * primera pantalla. Con origen en un kit, sólo estos se reparan en el sitio.
 */
export function isSevere(f) {
  const d = f.detail ?? {};
  if (f.kind === 'page-crash') return true;
  if (f.kind === 'text-clipped') return Number(d.size) > 0 && Number(d.px) >= Number(d.size) / 3;
  if (f.kind === 'first-screen') return d.what === 'action';
  return false;
}

/**
 * Hallazgos con origen en un kit → clave de métrica con la versión instalada
 * (`kit-escena-scrollscenes-1.1.0`), desde el manifiesto del proyecto. Si un
 * mismo hallazgo de kit se repite entre generaciones, el arreglo va en el kit.
 */
export function kitMetricKey(f, manifest) {
  if (!f.kit) return null;
  const v = manifest?.pieces?.[f.kit];
  const version = v?.status === 'installed' ? v.version : v?.status === 'customized' ? 'custom' : 'unknown';
  return `kit-${f.kit.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${version}`;
}

/**
 * Hallazgos reparables → detalles de reparación por archivo (del sitio, y de
 * los archivos que tocó este pedido). Sin archivo conocido, no se repara. Con
 * origen en un kit sólo se repara en el sitio si es grave (se registra igual).
 */
export function findingsToRepairs(findings, oidMap, oidLines, { onlyPaths = null, files = null } = {}) {
  const only = onlyPaths ? new Set(onlyPaths) : null;
  const out = [];
  const seen = new Set();
  for (const f of findings ?? []) {
    if (!REPAIRABLE.includes(f.kind)) continue;
    if (f.kit && !isSevere(f)) continue;
    const at = f.kind === 'page-crash' ? crashLocation(f, files) : locate(f.owner, oidMap, oidLines);
    if (!at || /^src\/(kits|components\/ui)\//.test(at.path)) continue;
    if (only && !only.has(at.path)) continue;
    // El mismo elemento en laptop y en celular: una sola petición (la primera medida).
    const key = `${f.kind}|${at.path}|${at.line}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const msg = describeFinding(f).en;
    out.push({
      message: `Visual review (${f.kind}): ${msg}`,
      file: at.path,
      line: at.line,
      lineText: at.line && files ? (files.get(at.path)?.split('\n')[at.line - 1] ?? null) : null,
    });
  }
  return out;
}

/** Nombres de componente de un componentStack de React ("at BrandPhoto", "in ProductRow"), del más interno al más externo. */
export function componentChain(stack) {
  const out = [];
  for (const m of String(stack ?? '').matchAll(/(?:^|\n)\s*(?:at|in)\s+([A-Z][A-Za-z0-9_$]*)/g)) if (!out.includes(m[1])) out.push(m[1]);
  return out;
}

/**
 * Bloque D: el archivo DEL SITIO donde vive el componente que se cayó — el más
 * interno de la cadena que esté definido en src/ (no en kits ni en la plantilla).
 * BrandPhoto (kit) › ProductRow → CatalogSection.tsx, donde se usó mal.
 */
export function crashLocation(f, files) {
  if (!files) return null;
  const names = componentChain(f.detail?.componentStack);
  for (const name of names) {
    const def = new RegExp(`(?:function|class)\\s+${name}\\b|(?:const|let)\\s+${name}\\s*[=:]`);
    for (const [path, src] of files) {
      if (typeof src !== 'string' || !/^src\/.*\.(tsx|jsx)$/.test(path) || /^src\/(kits|components\/ui)\//.test(path)) continue;
      const m = def.exec(src);
      if (m) return { path, line: src.slice(0, m.index).split('\n').length };
    }
  }
  // Pantalla en blanco sin componente: la entrada de la app.
  return files.has('src/App.tsx') ? { path: 'src/App.tsx', line: null } : null;
}

/** ¿El código del proyecto sigue igual que al terminar la generación? (sólo src/) */
// site.json son datos que Wyrd escribe después de verificar (contenido confirmado,
// catálogo) o desde el formulario: no cambian el diseño medido.
const isCode = (p) => p.startsWith('src/') && p !== 'src/data/site.json';

export function sameCode(snapshot, current) {
  const src = (m) => [...m.keys()].filter(isCode);
  const a = src(snapshot);
  const b = src(current);
  if (a.length !== b.length) return false;
  return a.every((p) => current.get(p) === snapshot.get(p));
}

/**
 * Huella del código (src/) para guardarla con el proyecto en vez del código
 * entero (2026-10-18): misma regla que sameCode — otra huella, otro código.
 */
export function codeHash(files) {
  const paths = [...files.keys()].filter(isCode).sort();
  let h = 5381;
  const feed = (s) => { for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; };
  for (const p of paths) { feed(p); feed('\u0000'); feed(files.get(p) ?? ''); feed('\u0001'); }
  return `${paths.length}:${(h >>> 0).toString(36)}`;
}

/**
 * Juicio archivo por archivo (2026-10-18, Samuel): las reparaciones van de a
 * un archivo; si uno empeora algo, se descarta ESE y los demás se quedan. Un
 * grupo que empeora en un archivo que nadie reparó no se puede atribuir: no se
 * queda nada. `measureAgain`: se conservan unos y se descartan otros, así que
 * esa combinación exacta hay que medirla una vez más antes de aplicarla.
 * @returns {{ keep: string[], revert: string[], reason: string, measureAgain: boolean }}
 */
export function judgeRepairsByFile(before, after, locateBefore, locateAfter, repairedPaths) {
  const cmp = compareMeasurements(before, after, locateBefore, locateAfter);
  if (cmp.improved) return { keep: [...repairedPaths], revert: [], reason: `reparado ${cmp.before - cmp.after}/${cmp.before}`, measureAgain: false };
  if (cmp.worse.length === 0) return { keep: [], revert: [...repairedPaths], reason: `no mejoró (${cmp.before} → ${cmp.after})`, measureAgain: false };
  const pathOf = (w) => w.split(' ')[0].split('|').slice(2).join('|');
  const worsePaths = new Set(cmp.worse.map(pathOf));
  const outside = [...worsePaths].filter((p) => !repairedPaths.includes(p));
  if (outside.length > 0) return { keep: [], revert: [...repairedPaths], reason: `empeoró ${cmp.worse.join(', ')} (fuera de lo reparado)`, measureAgain: false };
  const revert = repairedPaths.filter((p) => worsePaths.has(p));
  const keep = repairedPaths.filter((p) => !worsePaths.has(p));
  return { keep, revert, reason: `empeoró ${cmp.worse.join(', ')}`, measureAgain: keep.length > 0 };
}

/** Conteo por tipo. */
export const findingCounts = (findings) =>
  (findings ?? []).reduce((acc, f) => ({ ...acc, [f.kind]: (acc[f.kind] ?? 0) + 1 }), {});

/**
 * ¿La reparación mejoró? Se cuenta por (tipo, pantalla, archivo), sin buscar
 * elemento por elemento: si CUALQUIER grupo sube, se descarta; y tiene que
 * haber al menos un hallazgo reparable menos. El contraste entra en la
 * comparación (no puede empeorar) aunque no se repare.
 */
export function compareMeasurements(before, after, locateBefore, locateAfter) {
  const group = (fs, loc) => {
    const g = new Map();
    for (const f of fs ?? []) {
      const key = `${f.kind}|${f.vp}|${loc(f)?.path ?? '?'}`;
      g.set(key, (g.get(key) ?? 0) + 1);
    }
    return g;
  };
  const b = group(before, locateBefore);
  const a = group(after, locateAfter);
  const worse = [...a].filter(([k, n]) => n > (b.get(k) ?? 0)).map(([k, n]) => `${k} ${b.get(k) ?? 0}→${n}`);
  const count = (fs) => (fs ?? []).filter((f) => REPAIRABLE.includes(f.kind)).length;
  const fewer = count(after) < count(before);
  return { improved: worse.length === 0 && fewer, worse, before: count(before), after: count(after) };
}

/** Marca para el log del pedido: ` [VISUAL:n->m]` (sin contraste) o ` [VISUAL:saltada]`. */
export function visualTelemetry(report) {
  if (!report) return '';
  if (report.deferred) return ' [VISUAL:pendiente]';
  if (report.skipped) return ' [VISUAL:saltada]';
  const sum = (o) => Object.entries(o ?? {}).filter(([k]) => REPAIRABLE.includes(k)).reduce((a, [, n]) => a + n, 0);
  const before = sum(report.found);
  return before ? ` [VISUAL:${before}->${sum(report.remaining)}]` : '';
}


// ---------------------------------------------------------------------------
// D2 (2026-10-19, Samuel): además de la página de inicio, se revisa que CADA
// página del sitio no esté caída. Rutas con parámetro (/producto/:slug) con un
// valor real del catálogo (una basta: si una cae, caen todas); las protegidas
// (panel, login) se saltan y se dice; tope de páginas (y de tiempo en VisualReview).
// ---------------------------------------------------------------------------

export const MAX_EXTRA_ROUTES = 5;
const PROTECTED_ELEMENT = /\b(Protected\w*|RequireAuth|PrivateRoute|AdminRoute|AuthGuard|RequireRole)\b/;
const PROTECTED_PATH = /(^|\/)(admin|panel|dashboard|login|signin|sign-in|signup|registro|cuenta|account|perfil|profile|mi-cuenta|mis-\w+)(\/|$)/i;
const PRODUCT_PATH = /(^|\/)(producto|productos|product|products|item|menu|catalogo|tienda|shop)(\/|$)/i;

/**
 * Las páginas (además de "/") que se revisan, con lo que se saltó y por qué.
 * @param {Map<string,string>} files
 * @returns {{ routes: string[], skipped: { path: string, reason: 'protegida' | 'sin valor real' | 'tope' }[] }}
 */
export function measureRoutes(files) {
  const app = String(files?.get('src/App.tsx') ?? '');
  let productId = null;
  try { productId = JSON.parse(files?.get('src/data/site.json') ?? '{}')?.products?.[0]?.id ?? null; } catch { /* sin site.json */ }
  const routes = [];
  const skipped = [];
  const seen = new Set(['/']);
  // shortcut: lee <Route path=… element=…> de App.tsx con una expresión; un path escrito después de un element con
  // JSX anidado puede no verse (no se mide, nunca un falso page-crash). Con App.tsx determinista (B), leer su lista.
  for (const m of app.matchAll(/<Route\b([^>]*?)\/?>/g)) {
    const attrs = m[1];
    const raw = /\bpath=["'`]([^"'`]+)["'`]/.exec(attrs)?.[1];
    if (!raw || raw === '*') continue;
    let path = raw.startsWith('/') ? raw : `/${raw}`;
    if (path === '/' || path.includes('*') || seen.has(path)) continue;
    seen.add(path);
    if (PROTECTED_ELEMENT.test(attrs) || PROTECTED_PATH.test(path)) { skipped.push({ path, reason: 'protegida' }); continue; }
    if (path.includes(':')) {
      if (!productId || !PRODUCT_PATH.test(path)) { skipped.push({ path, reason: 'sin valor real' }); continue; }
      path = path.replace(/:[A-Za-z_]\w*\??/g, productId);
    }
    if (routes.length >= MAX_EXTRA_ROUTES) { skipped.push({ path, reason: 'tope' }); continue; }
    routes.push(path);
  }
  return { routes, skipped };
}
