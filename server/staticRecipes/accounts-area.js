// WN5: área de clientes con cuenta. Las reglas de sesión viven en el bloque ACCOUNTS (staticDbChange.js).
export const base = {
  accounts: true,
  create_tables: [
    { name: 'perfiles', access: 'user', columns: [
      { name: 'nombre', type: 'text', max_length: 120 },
      { name: 'telefono', type: 'text', max_length: 30 },
      { name: 'direccion', type: 'text', max_length: 400 },
    ] },
  ],
};

export default {
  name: 'accounts-area',
  line: 'customer accounts: sign up, sign in, "my account" with the customer\'s own profile.',
  changes: [base],
  text: `RECIPE accounts-area (sign-up, sign-in, "Mi cuenta").
WHEN: the owner asks for accounts, login, registration, a customer area or "my account". Admin panels are NOT this recipe (ADMINISTRATORS).
NO DATABASE: call cannot with the fixed database message (see DATABASE).

1) TABLES: accounts on, plus a profile only if the owner wants customers to save their data (skip "perfiles" if it exists):
${JSON.stringify(base)}
   Never add e-mail or password columns: the e-mail is in the session.
2) PAGES: one cuenta.html (or a window, if the owner asks) with three states: sign in, sign up, and signed in ("Mi cuenta": e-mail, profile form, sign out). Build it from the site's existing forms, inputs and buttons. In the header add one link that says "Entrar" without a session and "Mi cuenta" with one, styled like the other links.
3) CONNECT: follow ACCOUNTS (signUp, signInWithPassword, signOut, getSession, onAuthStateChange, the clear error messages, password recovery and Google only if asked). Profile: select the visitor's row; save with insert the first time and update after (never send user_id).
4) CHECKS: the "Entrar" link opens the sign-in form; the sign-up form shows an error for a password under 8 characters.
5) SUMMARY: what ACCOUNTS asks for (what was turned on, where sign-up and sign-in are, the preview session sentence).`,
};
