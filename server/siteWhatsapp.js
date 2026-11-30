// WN4 (2026-11-30): WhatsApp del negocio. El sitio arma un enlace wa.me con el mensaje ya escrito y la PERSONA lo envía desde su teléfono.
// Wyrd nunca manda mensajes de WhatsApp. El número vive en forge_projects.whatsapp (migración 20240167), formato +<dígitos>.

export const WA_MSG = {
  missing: 'Pon el WhatsApp del negocio en Ajustes → Correo y vuelve a pedírmelo.',
};
export const WA_MAX_TEXT = 1500;

/** '+52 55 1234-5678' → '+525512345678'. México: +52 y 10 dígitos. Otros países: + y de 8 a 15 dígitos. null si no vale. */
export function normalizeWhatsapp(raw) {
  if (typeof raw !== 'string') return null;
  const s = raw.replace(/[\s().-]/g, '');
  if (!/^\+[1-9]\d{7,14}$/.test(s)) return null;
  if (s.startsWith('+52') && s.length !== 13) return null;
  return s;
}

/** Bloque de sistema «WhatsApp». `number` = lo guardado (o null). */
export function whatsappSystemText(number, { dbReady = false } = {}) {
  const state = number
    ? `The business WhatsApp is SET: ${number} (in links use ${number.slice(1)}).`
    : 'The business WhatsApp is NOT set.';
  const lines = [
    `WHATSAPP (prefilled messages: the VISITOR sends them from their own phone; Wyrd never sends WhatsApp messages by itself). ${state}`,
    '- Only when the owner asks for it in this chat (an order button that sends the cart, a "write us" / contact button, asking about a product, a booking by WhatsApp…). Never add WhatsApp on your own. A site may offer WhatsApp, a contact form, card payments, or just one or two of them: add WhatsApp NEXT TO what exists and never remove or replace another way to contact or buy unless the owner asks.',
    number
      ? `- Link: "https://wa.me/${number.slice(1)}?text=" + encodeURIComponent(message). Never write another number.`
      : `- The number is missing: for any WhatsApp request call cannot with exactly this message: ${WA_MSG.missing} Never invent or guess a number.`,
    `- The message is written in the site's language and tone (use the owner's words if they gave them), plain text, at most ${WA_MAX_TEXT} characters BEFORE encoding: if it is longer, list fewer products and add a line like "…y N productos más", always keeping the total.`,
    '- Open it in a new tab with window.open(url, "_blank") inside the click handler. If you must wait for something first (saving the order), call const w = window.open("", "_blank") at the start of the click, and when ready set w.location.href = url (if w is null, use location.href = url).',
    '- Order from the cart: the message lists each product with quantity and line price, the total (from the prices the cart already shows), delivery or pickup (the buyer must choose; with delivery ask for the address) and the buyer\'s name (required).',
  ];
  lines.push('- A contact, question or booking button (anything that is not an order from a cart) only opens WhatsApp with its message: it never saves anything and never creates tables.');
  if (dbReady) lines.push('- Only for an ORDER from the cart, and the site has a database: BEFORE opening WhatsApp save the order in the inbox table pedidos_whatsapp (if it does not exist create it in the same task with db_change: access "inbox", columns codigo text required, nombre text required, entrega text required, productos text required, total numeric). The order code is made in the browser: "P-" + 6 random uppercase letters/digits (crypto.getRandomValues). Insert with wyrdDb.from("pedidos_whatsapp").insert({...}) WITHOUT .select() (inbox tables cannot be read back) and put "Pedido P-XXXXXX" as the first line of the message. If saving fails, still open WhatsApp without the code (the order is not lost).');
  lines.push('- A comment "// WYRD: conectar pedido" in the code marks where the order button must be connected: connect it there and remove the comment.');
  lines.push('- When you add or change a WhatsApp ORDER button, say in the summary, in one sentence in the user\'s language: the message is sent by the customer from their phone, and an order by WhatsApp does not confirm the payment.');
  return lines.join('\n');
}
