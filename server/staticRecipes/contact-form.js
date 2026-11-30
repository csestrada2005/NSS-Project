// WN5: formulario de contacto. Primero el servicio de correo (bloque SITE SERVICES); sin él, una tabla buzón.
import { SERVICES_MSG } from '../staticServices.js';

export const base = {
  create_tables: [
    { name: 'mensajes', access: 'inbox', columns: [
      { name: 'nombre', type: 'text', required: true, max_length: 120 },
      { name: 'correo', type: 'text', max_length: 160 },
      { name: 'telefono', type: 'text', max_length: 30 },
      { name: 'mensaje', type: 'text', required: true, max_length: 2000 },
    ] },
  ],
};

export default {
  name: 'contact-form',
  line: 'contact form that e-mails the owner (or saves to an inbox table when e-mail is not set up).',
  changes: [base],
  text: `RECIPE contact-form (contact / quote / "escríbenos" form).
WHEN: the owner asks for a contact form, a quote request or a message form. A WhatsApp button is NOT this recipe (WHATSAPP).

1) WHERE MESSAGES GO, in this order:
   a) The CONTACT FORM service is listed in SITE SERVICES: use it (messages arrive by e-mail). No table.
   b) No form service but the site has a database: save to this inbox (reuse it if it exists):
${JSON.stringify(base)}
   c) Neither: call cannot with exactly: ${SERVICES_MSG.noDest}
2) PAGES: reuse the existing form or contact section if there is one (connect it, keep its fields and look). Otherwise add a section with the site's inputs and buttons: Nombre, Correo, Teléfono (optional), Mensaje.
3) CONNECT: validate in the browser (name and message required, e-mail format if given) → send (service: the exact body of SITE SERVICES with the trap field; inbox: insert without .select()) → disable the button while sending → success message and clear the form → the error text if it fails.
4) CHECKS: submit empty → a visible validation message; the send button exists.
5) SUMMARY: where messages arrive (the e-mail SITE SERVICES names, or Ajustes → Base de datos → Tablas → mensajes) and that testing it sends real messages.`,
};
