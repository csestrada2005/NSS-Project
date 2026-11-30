// WN5: pedido por WhatsApp. Las reglas viven en siteWhatsapp.js (bloque WHATSAPP); aquí solo el orden de los pasos y la tabla fija.
export const base = {
  create_tables: [
    { name: 'pedidos_whatsapp', access: 'inbox', columns: [
      { name: 'codigo', type: 'text', required: true },
      { name: 'nombre', type: 'text', required: true },
      { name: 'entrega', type: 'text', required: true },
      { name: 'productos', type: 'text', required: true },
      { name: 'total', type: 'numeric' },
    ] },
  ],
};

export default {
  name: 'whatsapp-order',
  line: 'the cart (or a product) sends the order to the business WhatsApp with a prefilled message.',
  changes: [base],
  text: `RECIPE whatsapp-order (send the cart as an order to the business WhatsApp).
WHEN: the owner asks to order / buy / send the cart by WhatsApp. A plain "write us on WhatsApp" button is NOT this recipe: it is only a link (WHATSAPP rules).
The rules are in the WHATSAPP block of these instructions (number, message, window.open, what to say): follow them; this recipe only fixes the order of the steps.

1) TABLES: only when the site has a database. Exactly (skip it if pedidos_whatsapp already exists):
${JSON.stringify(base)}
2) PAGES: no cart yet → build it first with recipe store-cart-orders (steps 2 and 3, without its checkout). Put the WhatsApp button inside the cart, next to any card checkout (both stay), with the look of the existing buttons.
3) CONNECT: on click validate name and delivery (address if delivery) → open the tab at once → insert the order in pedidos_whatsapp → point the tab to the wa.me link. If a "// WYRD: conectar pedido" comment exists, connect there and remove the comment.
4) CHECKS: the WhatsApp button exists in the cart; with an empty cart it does not send.
5) SUMMARY: the WHATSAPP sentence about who sends the message, plus where saved orders are seen (Ajustes → Base de datos → Tablas → pedidos_whatsapp).`,
};
