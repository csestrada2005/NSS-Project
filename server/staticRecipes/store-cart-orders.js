// WN5: tienda con carrito y pedidos. Los nombres y columnas son FIJOS para que todos los sitios queden iguales.
export const base = {
  create_tables: [
    { name: 'productos', access: 'catalog', columns: [
      { name: 'nombre', type: 'text', required: true, max_length: 120 },
      { name: 'precio', type: 'numeric', required: true },
      { name: 'descripcion', type: 'text', max_length: 1000 },
      { name: 'foto', type: 'text', max_length: 500 },
      { name: 'categoria', type: 'text', max_length: 60 },
      { name: 'activo', type: 'boolean' },
      { name: 'orden', type: 'integer' },
    ] },
    { name: 'pedidos', access: 'inbox', columns: [
      { name: 'codigo', type: 'text', required: true, max_length: 12 },
      { name: 'nombre', type: 'text', required: true, max_length: 120 },
      { name: 'contacto', type: 'text', required: true, max_length: 160 },
      { name: 'entrega', type: 'text', required: true, max_length: 20 },
      { name: 'direccion', type: 'text', max_length: 400 },
      { name: 'productos', type: 'jsonb', required: true },
      { name: 'total', type: 'numeric', required: true },
      { name: 'notas', type: 'text', max_length: 500 },
    ] },
  ],
};
// Panel del negocio (solo si el dueño lo pide): mismas tablas con acceso de administrador.
export const admin = {
  accounts: true,
  roles: true,
  create_tables: base.create_tables.map((t) => ({ ...t, admin_access: t.name === 'productos' ? 'manage' : 'read' })),
};

export default {
  name: 'store-cart-orders',
  line: 'online store: product list from the database, cart, checkout by card (if payments are available) or an order inbox.',
  changes: [base, admin],
  text: `RECIPE store-cart-orders (a shop: products, cart, orders).
WHEN: the owner asks for a cart, an online store, selling products, taking orders or "add to cart". Not for a single "buy" link.
NO DATABASE (the site has no database of its own): do not use this recipe; call recipe { name: "wyrd-shop" } (Wyrd keeps the orders).

1) TABLES (exact names and columns; reuse what exists):
- If a products table already exists (any name with a text name column and a numeric/integer price column) REUSE it: do not create "productos"; add only the missing columns with add_columns (never required).
- Otherwise create it. Fresh site, db_change:
${JSON.stringify(base)}
- "pedidos" is ONLY for orders that are not paid by card here (cash on delivery, pickup, transfer). If card payments are set up and the owner only wants card, do not create it (paid orders live in wyrd_pedidos, which Wyrd manages; never create or touch wyrd_ tables).
- Load today's products from the HTML with insert_rows in the same db_change (nombre, precio, descripcion, foto = the image path already used, categoria, activo true, orden 1..n).
- Business panel ONLY if the owner asks for one: same tables with admin_access, roles and accounts in the same change:
${JSON.stringify({ accounts: true, roles: true, set_admin_access: [{ table: 'productos', level: 'manage' }, { table: 'pedidos', level: 'read' }] })}
  (use set_admin_access for tables that already exist; for new ones put admin_access inside create_tables).

2) PAGES: reuse the existing product grid/cards; draw them from "productos" (where activo is not false, ordered by orden) with the SAME markup and classes. If the site has no cart, add a cart drawer or a carrito.html that copies the look of the existing buttons, cards and headings. Do not add a new header, colors or fonts.

3) CONNECT:
- Cart state: [{ id, nombre, precio, qty }] in localStorage key "wyrd_cart" inside try/catch (in the preview storage may be blocked: then keep it in memory). A counter badge on the cart link; + / - / remove; subtotal per line and total in the site's currency.
- Buttons: "Add to cart" on each product card (data-id = product id).
- Checkout, in this order of preference:
  a) Card payments AVAILABLE (pay_setup tool exists): call pay_setup with the products table (id_column id, name_column nombre, price_column precio) and in the cart call window.wyrdPay.checkout(cart.map(x => ({ id: x.id, qty: x.qty })), { ok: "/gracias.html", cancel: <cart page> }). Never send prices from the browser. Create gracias.html with the site look if it does not exist; on load call window.wyrdPay.returned() and empty the cart when it says paid.
  b) The owner asked for orders by WhatsApp: follow WHATSAPP (recipe whatsapp-order).
  c) Otherwise: an order form in the cart (nombre, contacto = phone or e-mail, entrega = "domicilio" or "recoger", direccion only for domicilio, notas) that inserts into "pedidos" without .select(); productos = the cart as JSON [{ id, nombre, qty, precio }]; codigo = "P-" + 6 random uppercase letters/digits (crypto.getRandomValues); show the code and empty the cart.
- Loading, empty ("Tu carrito está vacío") and error states, in the site's language.

4) CHECKS (set_checks): click "add to cart" → the counter changes; open the cart → the product is listed; the checkout button exists.

5) SUMMARY (owner's language): which tables were created or reused, how a customer pays or orders, and where orders are seen (card: the payment provider's dashboard; "pedidos": Ajustes → Base de datos → Tablas; panel: the panel page).`,
};
