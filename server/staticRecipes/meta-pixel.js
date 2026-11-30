// WN5: Meta Pixel. El ID lo da el dueño en el chat (decisión A de Samuel, 2026-11-30): queda escrito en el código, sin campo en Ajustes.
export const PIXEL_ID = /^\d{15,16}$/;
export const PIXEL_MSG = 'Pásame el ID de tu pixel de Meta (15 o 16 números; está en el Administrador de eventos de Meta) y vuelve a pedírmelo.';

export default {
  name: 'meta-pixel',
  line: 'Meta (Facebook/Instagram) Pixel on every page plus events for cart, purchase, form and WhatsApp.',
  changes: [],
  text: `RECIPE meta-pixel (Meta / Facebook / Instagram Pixel, ads tracking).
WHEN: the owner asks for the Meta, Facebook or Instagram pixel, or "measure my ads".
PIXEL ID: the owner must give it in this chat: ${PIXEL_ID.source} (only digits). Missing or not matching: call cannot with exactly: ${PIXEL_MSG} Never invent one. If the site already has an fbq('init', …) with another ID, replace that ID (never two pixels).

1) TABLES: none.
2) PAGES: EVERY .html page of the site (list them; do not skip any), just before </head>, this exact block with the ID:
<!-- Meta Pixel -->
<script>!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','PIXEL_ID');fbq('track','PageView');</script>
<!-- End Meta Pixel -->
   Nothing visible changes. Do not add the <noscript> image.
3) EVENTS: only where the site already has that action, one line each, always guarded: window.fbq && fbq('track', '<Event>', {...})
   - Product detail opened: ViewContent { content_ids: [id], content_type: 'product' }
   - Add to cart: AddToCart { content_ids: [id], value: price*qty, currency }
   - Checkout started (card or order button): InitiateCheckout { value: total, currency }
   - Purchase: ONLY on the thank-you page when window.wyrdPay.returned() says paid (never on click): Purchase { value, currency }
   - Contact form sent OK: Lead.  WhatsApp button clicked: Contact.  Booking confirmed: Schedule.
   currency = the site's currency code (MXN if it shows $ and is Mexican).
4) CHECKS: none needed (nothing visible). In the preview the pixel cannot be verified; the owner checks it on the PUBLISHED site with "Meta Pixel Helper" or in Events Manager → Test events.
5) SUMMARY (owner's language): the pixel is on all N pages and which events were added; it starts counting when the site is published; and: "Tu aviso de privacidad debe decir que usas el pixel de Meta."`,
};
