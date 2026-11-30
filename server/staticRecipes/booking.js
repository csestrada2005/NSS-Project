// WN5: citas. La agenda es el servicio de Google que ya existe (bloque SITE SERVICES); la tabla solo guarda el menú de servicios.
import { DURATIONS } from '../googleSite.js';
import { SERVICES_MSG } from '../staticServices.js';

export const base = {
  create_tables: [
    { name: 'servicios', access: 'catalog', columns: [
      { name: 'nombre', type: 'text', required: true, max_length: 120 },
      { name: 'duracion_min', type: 'integer', required: true },
      { name: 'precio', type: 'numeric' },
      { name: 'descripcion', type: 'text', max_length: 1000 },
      { name: 'activo', type: 'boolean' },
      { name: 'orden', type: 'integer' },
    ] },
  ],
};

export default {
  name: 'booking',
  line: 'appointments: pick a service, see free times and book in the owner\'s Google Calendar.',
  changes: [base],
  text: `RECIPE booking (appointments / reservations / citas).
WHEN: the owner asks for bookings, appointments, reservations or a scheduling page.
Google NOT connected (no booking service in SITE SERVICES): call cannot with exactly: ${SERVICES_MSG.noGoogle}

1) TABLES: the calendar and the bookings sheet are the owner's Google (nothing to create). Only if the site lists several services AND has a database, keep that list in a catalog (reuse it if it exists):
${JSON.stringify(base)}
   duracion_min must be one of ${DURATIONS.join(', ')} (the booking service only accepts those). No database: keep the services in the HTML.
2) PAGES: reuse an existing "book" / "reservar" section or button. If there is none, add a section (or reservar.html) built from the site's existing cards, buttons and form styles.
3) CONNECT (contracts in SITE SERVICES, use its absolute addresses):
   choose service → choose a day → POST availability for that day → show the free times as buttons → name + e-mail (+ topic = service name) → POST booking with durationMin = the service duration and the empty trap field "website".
   Show loading, "no free times that day", success (date and time in the visitor's language) and the service's error text.
4) CHECKS: the booking button opens the form; choosing a day shows times or the empty message.
5) SUMMARY: bookings go to the owner's Google Calendar (with a Meet link) and the bookings sheet; testing it creates real events.`,
};
