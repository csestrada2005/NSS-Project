import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connectionsText, todayMx } from './staticConnections.js';

// C1 (2026-12-15): la plática de NebuStudio pidió dar de alta Search Console (ya estaba) y fechó el sitemap con un «hoy» inventado.

test('hoy en Ciudad de México, no en UTC', () => {
  assert.equal(todayMx(Date.parse('2026-12-15T05:30:00Z')), '2026-12-14');   // 23:30 del 14 en CDMX
  assert.equal(todayMx(Date.parse('2026-12-15T18:00:00Z')), '2026-12-15');
});

const NEBU = {
  site: { url: 'https://nebustudio.com', lastDeployedAt: '2026-12-15T10:48:09Z', domains: [{ domain: 'nebustudio.com', status: 'active' }], searchConsole: { status: 'connected', sitemap: 'sent' } },
  googleOn: false, hasDest: true, whatsapp: false, dbReady: false, accounts: false, pay: null, buyerMails: ['form_ack'], aiCount: 0,
};

test('NebuStudio: fecha, publicado con dominio, Search Console conectado; cobro pide base', () => {
  const t = connectionsText('2026-12-15', NEBU);
  assert.match(t, /^TODAY: 2026-12-15 \(Mexico City\)/);
  assert.match(t, /Published: yes, at https:\/\/nebustudio\.com \(last published 2026-12-15\)/);
  assert.match(t, /Domains: nebustudio\.com \(active\)/);
  assert.match(t, /Google Search Console: connected and verified, sitemap already sent/);
  assert.match(t, /Card payments: not set up \(needs the site database first\)/);
  assert.doesNotMatch(t, /User accounts/);   // sin base no se habla de cuentas
  assert.doesNotMatch(t, /github/i);         // Samuel: GitHub no se menciona hasta que exista el puente
  assert.match(t, /Never point the owner to a screen, panel or file manager that is not in this list/);
});

test('sin publicar ni Search Console: dice dónde se activa cada cosa', () => {
  const t = connectionsText('2026-12-15', { ...NEBU, site: { url: null, domains: [{ domain: 'x.com', status: 'pending' }], searchConsole: null }, dbReady: true, accounts: true, pay: { provider: 'stripe' } });
  assert.match(t, /Published: no\. Publishing needs an active domain \(Ajustes → Dominios\)/);
  assert.match(t, /Domains: none active; not ready: x\.com \(pending\)/);
  assert.match(t, /Google Search Console: not connected \(Ajustes → Analíticas → Search Console/);
  assert.match(t, /User accounts \(sign up \/ log in\): on/);
  assert.match(t, /Card payments: set up with Stripe/);
});

test('si no se pudo leer el sitio, no afirma nada', () => {
  const t = connectionsText('2026-12-15', { ...NEBU, site: null });
  assert.match(t, /unknown right now \(could not be read\)\. Do not claim either way/);
  assert.doesNotMatch(t, /Published: (yes|no)/);
});
