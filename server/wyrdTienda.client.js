// Wyrd · tienda (BX5): muestra en cualquier sitio el inventario de su almacén (BiuBox). Lo sirve Wyrd en
//   <script src="https://nebustudio.app/api/public/shop/tienda.js" data-tienda="ID-DEL-PROYECTO" defer></script>
// Marcas en el HTML del sitio (pueden aparecer después: se vigila la página):
//   data-wyrd-producto="id"  → la tarjeta/ficha del producto (el id es el de Ajustes → Cobro). Recibe data-wyrd-estado="agotado" | "pocas"
//                              y un letrero <span class="wyrd-letrero"> al inicio («Agotado» / «Quedan pocas (N)»).
//   data-wyrd-comprar        → botón de comprar dentro de la tarjeta: se desactiva si está agotado.
// Para el carrito del sitio: window.WyrdTienda.disponible(id) (Infinity si la tienda no usa almacén) y WyrdTienda.listo (promesa).
// TG3 (receta wyrd-shop): WyrdTienda.entrega ("biubox" pide dirección / "ninguno" no), WyrdTienda.pagar(carrito, comprador, { ok, cancel })
// lleva a la página de pago (o lanza un Error con el mensaje para el comprador) y WyrdTienda.regreso() en gracias.html → { paid, number } o null.
(function () {
  var me = document.currentScript;
  var tienda = me && me.getAttribute('data-tienda');
  if (!tienda || !/^[0-9a-f-]{36}$/i.test(tienda)) return;
  var api = new URL(me.src).origin + '/api/public/shop/' + tienda;
  var datos = { tracked: false, stock: {}, low: 10, delivery: 'biubox' };
  function disponible(id) { return datos.tracked ? Math.max(0, Number(datos.stock[id]) || 0) : Infinity; }

  var css = document.createElement('style');
  css.textContent = '.wyrd-letrero{display:inline-block;padding:3px 10px;border-radius:999px;font:700 12px/1.4 system-ui,sans-serif;'
    + 'background:#141010;color:#fff;letter-spacing:.02em}[data-wyrd-estado="agotado"] [data-wyrd-comprar]{opacity:.45;cursor:not-allowed}';
  document.head.appendChild(css);

  function marcar() {
    if (!datos.tracked) return;
    var tarjetas = document.querySelectorAll('[data-wyrd-producto]');
    for (var i = 0; i < tarjetas.length; i++) {
      var el = tarjetas[i];
      var n = disponible(el.getAttribute('data-wyrd-producto'));
      var estado = n <= 0 ? 'agotado' : n <= datos.low ? 'pocas' : '';
      var botones = el.querySelectorAll('[data-wyrd-comprar]');
      for (var j = 0; j < botones.length; j++) {
        if (botones[j].disabled !== (n <= 0)) botones[j].disabled = n <= 0;
      }
      var texto = estado === 'agotado' ? 'Agotado' : estado === 'pocas' ? 'Quedan pocas (' + n + ')' : '';
      var letrero = el.querySelector(':scope > .wyrd-letrero');
      if ((el.getAttribute('data-wyrd-estado') || '') === estado && (letrero ? letrero.textContent : '') === texto) continue;
      if (estado) el.setAttribute('data-wyrd-estado', estado); else el.removeAttribute('data-wyrd-estado');
      if (!texto) { if (letrero) letrero.remove(); continue; }
      if (!letrero) { letrero = document.createElement('span'); letrero.className = 'wyrd-letrero'; el.insertBefore(letrero, el.firstChild); }
      letrero.textContent = texto;
    }
  }

  var pendiente = false;
  new MutationObserver(function () {
    if (pendiente) return;
    pendiente = true;
    requestAnimationFrame(function () { pendiente = false; marcar(); });
  }).observe(document.documentElement, { childList: true, subtree: true });

  var listo = fetch(api + '/stock').then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
    if (j && j.delivery) datos.delivery = j.delivery;
    if (j && j.tracked) datos = j;
    marcar();
    return datos;
  }).catch(function () { return datos; });

  // Dentro del recuadro de vista previa de Wyrd el pago no abre: se avisa antes de crear el pedido.
  function enRecuadro() { try { return window.top !== window.self; } catch (e) { return true; } }
  function post(accion, cuerpo) {
    return fetch(api + '/' + accion, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, j: j }; }); });
  }
  function pagar(carrito, comprador, rutas) {
    if (enRecuadro()) return Promise.reject(new Error('Ábrelo en su pestaña para pagar (botón de abrir en una pestaña nueva).'));
    var items = (carrito || []).map(function (x) { return { id: x.id, qty: Number(x.qty) }; });
    var r = rutas || {};
    return post('checkout', { items: items, buyer: comprador || {}, ok: r.ok, cancel: r.cancel }).catch(function () {
      throw new Error('No se pudo abrir el pago. Revisa tu conexión e inténtalo otra vez.');
    }).then(function (res) {
      if (res.ok && res.j.url) { location.href = res.j.url; return res.j; }
      throw new Error(res.j.error === 'Revisa tus datos de envío'
        ? 'Revisa tus datos: el teléfono lleva 10 números, el correo debe ser válido' + (datos.delivery === 'biubox' ? ' y el código postal 5 números.' : '.')
        : (res.j.error || 'No se pudo abrir el pago. Inténtalo otra vez.'));
    });
  }
  // El aviso del pago puede tardar unos segundos: hasta 4 preguntas.
  function regreso() {
    var pedido = new URLSearchParams(location.search).get('wyrd_pedido');
    if (!pedido) return Promise.resolve(null);
    var intento = 0;
    function preguntar() {
      return post('confirm', { order_id: pedido }).then(function (res) { return res.j; }, function () { return {}; }).then(function (j) {
        if (j.paid || ++intento >= 4) return { paid: Boolean(j.paid), number: j.number || null };
        return new Promise(function (ok) { setTimeout(ok, 2500); }).then(preguntar);
      });
    }
    return preguntar();
  }

  window.WyrdTienda = { listo: listo, disponible: disponible, marcar: marcar, pagar: pagar, regreso: regreso, enRecuadro: enRecuadro,
    get entrega() { return datos.delivery; } };
})();
