// WN5: tarjeta de sellos. Los sellos los pone SOLO un administrador: la tabla es «members» (el cliente lee, nadie escribe desde el sitio)
// y no guarda nombres ni correos, solo el código del cliente (así leer las filas de otros no expone datos personales).
export const base = {
  accounts: true,
  roles: true,
  create_tables: [
    { name: 'sellos', access: 'members', admin_access: 'manage', columns: [
      { name: 'codigo', type: 'text', required: true, max_length: 12 },
      { name: 'sellos', type: 'integer', required: true },
      { name: 'canjes', type: 'integer' },
    ] },
  ],
};

export default {
  name: 'loyalty-stamps',
  line: 'loyalty card: customers with an account see their stamps; only an administrator adds stamps or redeems the reward.',
  changes: [base],
  text: `RECIPE loyalty-stamps (stamp card / tarjeta de lealtad / puntos).
WHEN: the owner asks for stamps, points, a loyalty card or "the 10th is free".
NO DATABASE: call cannot with the fixed database message (see DATABASE).
Ask the owner nothing more if they said how many stamps earn the reward; otherwise use 10 and say it in the summary.

1) TABLES (exactly; it needs accounts and administrator roles):
${JSON.stringify(base)}
   Never store names, e-mails or phones in sellos. Never use a "user" table for stamps: customers could give themselves stamps.
2) PAGES: a "Mi tarjeta" section or page (with the site's cards and buttons) and a "Panel" page for administrators (ADMINISTRATORS rules). Sign-in and sign-up as in ACCOUNTS; if accounts already have a page, link to it.
3) CONNECT:
   - Customer code = the first 8 characters of session.user.id in uppercase (no dashes). "Mi tarjeta" shows "Tu código: XXXXXXXX", reads sellos where codigo = that code, draws N stamp circles with the site's colors (filled = sellos), and the canjes count. No row yet → 0 stamps.
   - Panel (only when await window.wyrdAuth.isAdmin()): type a code → show its stamps → "+1 sello" (insert the row with sellos 1 if it does not exist, else update sellos + 1) and, when sellos reaches the reward, "Canjear" (sellos 0, canjes + 1) after a confirmation.
4) CHECKS: the "Mi tarjeta" link exists; without a session it asks to sign in.
5) SUMMARY: how a customer sees their card, that only administrators add stamps from the panel, how many stamps earn the reward, and end with the ADMINISTRATORS sentence about marking administrators.`,
};
