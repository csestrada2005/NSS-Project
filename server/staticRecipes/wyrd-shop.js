// TG3 (2026-12-24, Samuel: A = actualizar el patrón de tienda, sin probar hasta el próximo cliente con tienda).
// Tienda SIN base del sitio: Wyrd cobra (Mercado Pago o Stripe, Ajustes → Tienda), guarda los pedidos, avisa, manda al almacén
// y revisa el inventario. El sitio solo arma su carrito con su propio estilo y llama WyrdTienda.pagar (server/wyrdTienda.client.js).
export default {
  name: 'wyrd-shop',
  line: 'online store on a site WITHOUT its own database: cart in the site\'s look, card payment and orders handled by Wyrd (shop_catalog + tienda.js).',
  changes: [],
  text: `RECIPE wyrd-shop (cart and card payment on a site with NO database; Wyrd keeps the orders).
WHEN: the owner asks for a cart, an online store or "add to cart" and the site has no database. Not for a single "buy" link.

1) PRODUCTS: call shop_catalog with the products the site sells today, read from the HTML/JS (id = short slug of letters, digits, - or _; name; price in pesos as shown). Keep the ids the site already uses for its products if it has them. Prices of shop_catalog are the ones charged; the page only shows them, so they must match. If SHOP says the shop is not charging yet, say in the summary that the owner must connect Mercado Pago or Stripe in Ajustes → Tienda → Cobro.

2) SCRIPT: on every page with products or the cart, before the site's own script:
<script src="{SCRIPT}" data-tienda="{PROJECT}"></script>
(exact values in SHOP). It shows «Agotado» / «Quedan pocas» from the warehouse by itself.

3) MARKS: the element of each product (card or product page block) gets data-wyrd-producto="<id>"; its buy button gets data-wyrd-comprar (Wyrd disables it when sold out). If the cards are built by JavaScript, set the attributes there.

4) CART: if the site has no cart, add a cart drawer (or carrito.html) that copies the look of the existing buttons, cards and headings. State [{ id, qty }] in localStorage key "wyrd_cart" inside try/catch (memory if blocked). Badge with the count, + / - / remove, line subtotals and total from the shop_catalog prices. Never more than window.WyrdTienda.disponible(id) of a product.

5) CHECKOUT FORM in the cart, after await window.WyrdTienda.listo:
- Always: name, phone (10 digits), email.
- Only when window.WyrdTienda.entrega === "biubox": street, neighborhood (optional), city, state, postal_code (5 digits). Shipping (SHOP) is added by Wyrd and seen on the payment page; say so near the total.
- Submit: await window.WyrdTienda.pagar(cart, { name, phone, email, street, neighborhood, city, state, postal_code }, { ok: "/gracias.html", cancel: <cart page> }). It sends the buyer to the payment page itself. If it throws, show error.message in the form (it is already in Spanish, e.g. "Solo quedan 3 de X" or, inside the Wyrd preview, "Ábrelo en su pestaña para pagar") and keep what the buyer typed. Disable the button while waiting.

6) GRACIAS: gracias.html with the site look (create it if missing). On load: const r = await window.WyrdTienda.regreso(); r === null → not coming from a payment (generic thanks); r.paid → "pago recibido" with r.number and empty the cart; otherwise → "no se completó el pago" with a link back to the cart.

7) NEVER: payment code, keys, prices or totals sent from the browser, the old wyrdPay, or new tables.

8) CHECKS (set_checks): click a buy button → the badge changes; open the cart → the product is listed; the pay button exists.

9) SUMMARY (owner's language): products saved in Ajustes → Tienda (they can edit prices there), how a customer pays, and that sales are seen in the client panel (Ventas).`,
};
