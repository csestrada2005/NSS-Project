// Wyrd · tienda (BX5): muestra en cualquier sitio el inventario de su almacén (BiuBox). Lo sirve Wyrd en
//   <script src="https://nebustudio.app/api/public/shop/tienda.js" data-tienda="ID-DEL-PROYECTO" defer></script>
// Marcas en el HTML del sitio (pueden aparecer después: se vigila la página):
//   data-wyrd-producto="id"  → la tarjeta/ficha del producto (el id es el de Ajustes → Cobro). Recibe data-wyrd-estado="agotado" | "pocas"
//                              y un letrero <span class="wyrd-letrero"> al inicio («Agotado» / «Quedan pocas (N)»).
//   data-wyrd-comprar        → botón de comprar dentro de la tarjeta: se desactiva si está agotado.
// Para el carrito del sitio: window.WyrdTienda.disponible(id) (Infinity si la tienda no usa almacén) y WyrdTienda.listo (promesa).
(function () {
  var me = document.currentScript;
  var tienda = me && me.getAttribute('data-tienda');
  if (!tienda || !/^[0-9a-f-]{36}$/i.test(tienda)) return;
  var api = new URL(me.src).origin + '/api/public/shop/' + tienda;
  var datos = { tracked: false, stock: {}, low: 10 };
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
    if (j && j.tracked) datos = j;
    marcar();
    return datos;
  }).catch(function () { return datos; });

  window.WyrdTienda = { listo: listo, disponible: disponible, marcar: marcar };
})();
